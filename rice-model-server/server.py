"""
Annapurna AI - model server

Endpoints
---------
GET  /health                    model info (used by the app "Test server connection")
POST /predict                   single grain / image  -> top-5 predictions (Scan tab)
POST /predict_mixed             full mixed-rice scan  -> returns {"job_id": ...} immediately
GET  /predict_mixed/{job_id}    progress, and the final result once state == "done" (Mixed tab)

Run:
    uvicorn server:app --host 0.0.0.0 --port 8000

Optional environment variables:
    CHECKPOINT_PATH   path to the .pth file (default: best_convnext_oriented.pth)
"""
import base64
import io
import math
import os
import threading
import time
import uuid
from collections import OrderedDict

import cv2
import numpy as np
import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from scipy import ndimage
from torch import nn
from torchvision import models, transforms

Image.MAX_IMAGE_PIXELS = None  # full-resolution scans are ~142 megapixels

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
CHECKPOINT_PATH = os.environ.get("CHECKPOINT_PATH", "best_convnext_oriented.pth")
IMAGE_SIZE = 256  # training resolution (convnextTrain.py)
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]

# Kernel segmentation constants (kernel_generation.ipynb), tuned on full-res
# scans of 10171 x 14000 pixels.
REF_LONG_SIDE = 14000
PIXEL_THRESHOLD = 40
MIN_AREA = 5000
MAX_AREA = 60000
CROP_PADDING = 20
STRAIGHT_PADDING = 12
ALPHA_THRESHOLD = 10
SIDE_BALANCE_TIE_THRESHOLD = 200

MAX_LONG_SIDE = 15000  # larger scans are shrunk to this before processing (saves RAM, same accuracy)
MIN_LONG_SIDE = 2500  # smaller than this the kernels are too small to classify
BATCH_SIZE = 32
PREVIEW_LONG_SIDE = 1400
MAX_JOBS_KEPT = 12

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# ---------------------------------------------------------------------------
# Model
# ---------------------------------------------------------------------------
try:
    checkpoint = torch.load(CHECKPOINT_PATH, map_location=device, weights_only=False)
except TypeError:  # older torch without weights_only
    checkpoint = torch.load(CHECKPOINT_PATH, map_location=device)

CLASS_NAMES = checkpoint["class_names"]
NUM_CLASSES = len(CLASS_NAMES)

model = models.convnext_tiny(weights=None)
_in_features = model.classifier[2].in_features
model.classifier[2] = nn.Sequential(nn.Dropout(0.2), nn.Linear(_in_features, NUM_CLASSES))
model.load_state_dict(checkpoint["model_state_dict"])
model.to(device).eval()

tf = transforms.Compose(
    [
        transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
        transforms.ToTensor(),
        transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
    ]
)


def pad_to_square(image):
    width, height = image.size
    if width == height:
        return image
    side = max(width, height)
    square = Image.new("RGB", (side, side), (0, 0, 0))
    square.paste(image, ((side - width) // 2, (side - height) // 2))
    return square


def rgba_to_rgb_on_black(rgba_image):
    black = Image.new("RGBA", rgba_image.size, (0, 0, 0, 255))
    return Image.alpha_composite(black, rgba_image.convert("RGBA")).convert("RGB")


def classify_images(images, progress=None):
    """images: list of RGB PIL images. Returns (class indices, confidences 0-100, top-3 per image)."""
    preds, confs = [], []
    with torch.inference_mode():
        for start in range(0, len(images), BATCH_SIZE):
            chunk = images[start: start + BATCH_SIZE]
            batch = torch.stack([tf(pad_to_square(im)) for im in chunk]).to(device)
            prob = torch.softmax(model(batch), dim=1)
            conf, idx = prob.max(dim=1)
            preds.extend(idx.cpu().tolist())
            confs.extend((conf * 100.0).cpu().tolist())
            if progress:
                progress(min(start + len(chunk), len(images)))
    return preds, confs


# ---------------------------------------------------------------------------
# Kernel pipeline (same as kernel_generation.ipynb / mixed_testing.py)
# ---------------------------------------------------------------------------
def has_multiple_kernels(mask):
    binary = mask.astype(np.uint8) * 255
    dist = cv2.distanceTransform(binary, cv2.DIST_L2, 5)
    dist_norm = cv2.normalize(dist, None, 0, 1.0, cv2.NORM_MINMAX)
    _, peaks = cv2.threshold(dist_norm, 0.6, 1.0, cv2.THRESH_BINARY)
    num_labels, _ = cv2.connectedComponents(peaks.astype(np.uint8))
    return num_labels > 2


def expand_bbox(y_slice, x_slice, padding, image_height, image_width):
    return (
        max(0, y_slice.start - padding),
        min(image_height, y_slice.stop + padding),
        max(0, x_slice.start - padding),
        min(image_width, x_slice.stop + padding),
    )


def make_rgba_crop(rgb_crop, kernel_mask):
    rgba = np.zeros((*rgb_crop.shape[:2], 4), dtype=np.uint8)
    rgba[..., :3] = rgb_crop
    rgba[..., 3] = kernel_mask.astype(np.uint8) * 255
    rgba[~kernel_mask, :3] = 0
    return Image.fromarray(rgba, mode="RGBA")


def segment_kernels(rgb_array, area_scale, on_progress=None):
    """Returns (list of dicts {crop, box}, stats). box = unpadded [x0, y0, x1, y1] in image pixels."""
    mask = ndimage.binary_fill_holes(rgb_array.max(axis=2) >= PIXEL_THRESHOLD)
    labels, _ = ndimage.label(mask)
    components = ndimage.find_objects(labels)
    h, w = rgb_array.shape[:2]
    min_area = MIN_AREA * area_scale ** 2
    max_area = MAX_AREA * area_scale ** 2
    pad = max(1, int(round(CROP_PADDING * area_scale)))
    kernels = []
    stats = {"components": 0, "rejected_area": 0, "touching_skipped": 0}
    for label_id, comp in enumerate(components, start=1):
        if comp is None:
            continue
        stats["components"] += 1
        comp_mask = labels[comp] == label_id
        area = int(comp_mask.sum())
        if not (min_area <= area <= max_area):
            stats["rejected_area"] += 1
            continue
        if has_multiple_kernels(comp_mask):
            stats["touching_skipped"] += 1
            continue
        y0, y1, x0, x1 = expand_bbox(comp[0], comp[1], pad, h, w)
        padded_rgb = rgb_array[y0:y1, x0:x1]
        padded_mask = labels[y0:y1, x0:x1] == label_id
        kernels.append(
            {
                "crop": make_rgba_crop(padded_rgb, padded_mask),
                "box": [comp[1].start, comp[0].start, comp[1].stop, comp[0].stop],
            }
        )
    return kernels, stats


def alpha_mask_from_rgba(rgba_image, alpha_threshold):
    return np.asarray(rgba_image.getchannel("A")) >= alpha_threshold


def principal_axis_rotation(mask):
    ys, xs = np.nonzero(mask)
    if len(xs) < 2:
        return 0.0
    coords = np.column_stack((xs, -ys)).astype(np.float64)
    coords -= coords.mean(axis=0, keepdims=True)
    covariance = np.cov(coords, rowvar=False)
    eigenvalues, eigenvectors = np.linalg.eigh(covariance)
    vx, vy = eigenvectors[:, np.argmax(eigenvalues)]
    angle_from_x = math.degrees(math.atan2(vy, vx))
    rotation = 90.0 - angle_from_x
    return ((rotation + 90.0) % 180.0) - 90.0


def tight_crop_rgba(rgba_image, padding):
    alpha = np.asarray(rgba_image.getchannel("A")) > 0
    ys, xs = np.nonzero(alpha)
    if len(xs) == 0:
        return rgba_image
    x0 = max(0, int(xs.min()) - padding)
    x1 = min(rgba_image.width, int(xs.max()) + 1 + padding)
    y0 = max(0, int(ys.min()) - padding)
    y1 = min(rgba_image.height, int(ys.max()) + 1 + padding)
    return rgba_image.crop((x0, y0, x1, y1))


def canonicalize_top_bottom(rgba_image):
    mask = alpha_mask_from_rgba(rgba_image, ALPHA_THRESHOLD)
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return rgba_image
    mask = mask[ys.min(): ys.max() + 1]
    widths = mask.sum(axis=1).astype(np.float64)
    band = max(4, int(len(widths) * 0.10))
    if float(widths[:band].mean()) > float(widths[-band:].mean()):
        rgba_image = rgba_image.rotate(
            180, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(0, 0, 0, 0)
        )
        rgba_image = tight_crop_rgba(rgba_image, STRAIGHT_PADDING)
    return rgba_image


def side_balance_signature(mask):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return 0, 0.0
    mask = mask[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
    height, width = mask.shape
    left_area = int(mask[:, : width // 2].sum())
    right_area = int(mask[:, width // 2:].sum())
    balance = right_area - left_area
    row_centers = []
    for row in mask:
        columns = np.flatnonzero(row)
        row_centers.append(columns.mean() if len(columns) else np.nan)
    row_centers = np.asarray(row_centers, dtype=np.float64)
    band = max(4, int(height * 0.18))
    top_center = float(np.nanmean(row_centers[:band]))
    bottom_center = float(np.nanmean(row_centers[-band:]))
    return balance, top_center - bottom_center


def canonicalize_left_right(rgba_image, scale):
    mask = alpha_mask_from_rgba(rgba_image, ALPHA_THRESHOLD)
    balance, center_shift = side_balance_signature(mask)
    should_mirror = balance < 0
    if abs(balance) < SIDE_BALANCE_TIE_THRESHOLD * scale ** 2:
        should_mirror = center_shift < 0
    if should_mirror:
        rgba_image = ImageOps.mirror(rgba_image)
        rgba_image = tight_crop_rgba(rgba_image, STRAIGHT_PADDING)
    return rgba_image


def orient_kernel(rgba_image, scale):
    kernel_mask = alpha_mask_from_rgba(rgba_image, ALPHA_THRESHOLD)
    rotation = principal_axis_rotation(kernel_mask)
    rotated = rgba_image.rotate(
        rotation, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(0, 0, 0, 0)
    )
    rotated = tight_crop_rgba(rotated, STRAIGHT_PADDING)
    if rotated.width > rotated.height:
        rotated = rotated.rotate(
            90, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(0, 0, 0, 0)
        )
        rotated = tight_crop_rgba(rotated, STRAIGHT_PADDING)
    rotated = canonicalize_top_bottom(rotated)
    rotated = canonicalize_left_right(rotated, scale)
    return rotated


# ---------------------------------------------------------------------------
# Background jobs for /predict_mixed
# ---------------------------------------------------------------------------
JOBS = OrderedDict()
JOBS_LOCK = threading.Lock()
INFER_LOCK = threading.Lock()  # one scan at a time, keeps RAM / CPU predictable


def _set(job_id, **fields):
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(fields)


def _new_job():
    job_id = uuid.uuid4().hex[:12]
    with JOBS_LOCK:
        JOBS[job_id] = {
            "state": "queued", "stage": "Queued", "done": 0, "total": 0,
            "result": None, "error": None, "created": time.time(),
        }
        while len(JOBS) > MAX_JOBS_KEPT:
            JOBS.popitem(last=False)
    return job_id


def _decode_scan(data):
    image = Image.open(io.BytesIO(data))
    image = ImageOps.exif_transpose(image).convert("RGB")
    arr = np.asarray(image)
    h, w = arr.shape[:2]
    long_side = max(h, w)
    if long_side > MAX_LONG_SIDE:
        f = MAX_LONG_SIDE / long_side
        arr = cv2.resize(arr, (int(round(w * f)), int(round(h * f))), interpolation=cv2.INTER_AREA)
    return arr


def _preview_data_uri(arr):
    h, w = arr.shape[:2]
    f = PREVIEW_LONG_SIDE / max(h, w)
    small = cv2.resize(arr, (max(1, int(w * f)), max(1, int(h * f))), interpolation=cv2.INTER_AREA)
    buf = io.BytesIO()
    Image.fromarray(small).save(buf, format="JPEG", quality=82)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def run_mixed_job(job_id, data):
    t0 = time.time()
    try:
        with INFER_LOCK:
            _set(job_id, state="running", stage="Reading scan")
            arr = _decode_scan(data)
            h, w = arr.shape[:2]
            long_side = max(h, w)
            if long_side < MIN_LONG_SIDE:
                raise ValueError(
                    f"Image is only {w}x{h}px. Use the original flatbed scan "
                    f"(at least {MIN_LONG_SIDE}px on the long side), not a photo or a thumbnail."
                )
            area_scale = long_side / REF_LONG_SIDE

            _set(job_id, stage="Segmenting kernels")
            kernels, seg_stats = segment_kernels(arr, area_scale)
            total = len(kernels)
            if total == 0:
                raise ValueError("No kernels found. Check that the scan has grains on a dark background.")

            _set(job_id, stage="Orienting kernels", done=0, total=total)
            rgb_crops = []
            for i, k in enumerate(kernels):
                rgb_crops.append(rgba_to_rgb_on_black(orient_kernel(k["crop"], area_scale)))
                k["crop"] = None
                if i % 10 == 0:
                    _set(job_id, done=i + 1)

            _set(job_id, stage="Classifying kernels", done=0, total=total)
            preds, confs = classify_images(rgb_crops, progress=lambda n: _set(job_id, done=n))

            _set(job_id, stage="Building report")
            counts = {}
            conf_sum = {}
            for p, c in zip(preds, confs):
                counts[p] = counts.get(p, 0) + 1
                conf_sum[p] = conf_sum.get(p, 0.0) + c
            varieties = [
                {
                    "name": CLASS_NAMES[i],
                    "count": n,
                    "pct": round(100.0 * n / total, 2),
                    "avg_conf": round(conf_sum[i] / n, 2),
                }
                for i, n in sorted(counts.items(), key=lambda kv: -kv[1])
            ]
            out_kernels = [
                {
                    "b": [round(k["box"][0] / w, 4), round(k["box"][1] / h, 4),
                          round(k["box"][2] / w, 4), round(k["box"][3] / h, 4)],
                    "c": int(p),
                    "p": round(float(c), 1),
                }
                for k, p, c in zip(kernels, preds, confs)
            ]
            result = {
                "total": total,
                "classes": CLASS_NAMES,
                "varieties": varieties,
                "kernels": out_kernels,
                "preview": _preview_data_uri(arr),
                "aspect": round(w / h, 4),
                "image": {"width": w, "height": h, "area_scale": round(area_scale, 4)},
                "stats": seg_stats,
                "mean_conf": round(float(np.mean(confs)), 2),
                "device": str(device),
                "elapsed_s": round(time.time() - t0, 1),
            }
        _set(job_id, state="done", stage="Done", done=total, total=total, result=result)
    except Exception as exc:  # noqa: BLE001 - report any failure to the app
        _set(job_id, state="error", stage="Failed", error=str(exc))


# ---------------------------------------------------------------------------
# FastAPI
# ---------------------------------------------------------------------------
app = FastAPI(title="Annapurna AI model server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "classes": NUM_CLASSES,
        "class_names": CLASS_NAMES,
        "val_accuracy": float(checkpoint.get("val_accuracy", 0.0)),
        "device": str(device),
        "features": ["predict", "predict_mixed"],
    }


@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    try:
        image = Image.open(io.BytesIO(await file.read()))
        image = ImageOps.exif_transpose(image)
        image = rgba_to_rgb_on_black(image) if image.mode in ("RGBA", "LA", "P") else image.convert("RGB")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"Could not read image: {exc}")

    with INFER_LOCK, torch.inference_mode():
        x = tf(pad_to_square(image)).unsqueeze(0).to(device)
        probs = torch.softmax(model(x), dim=1)[0]
        k = min(5, NUM_CLASSES)
        top_p, top_i = probs.topk(k)

    return {
        "predictions": [
            {"name": CLASS_NAMES[i], "pct": float(p) * 100.0}
            for p, i in zip(top_p.cpu().tolist(), top_i.cpu().tolist())
        ]
    }


@app.post("/predict_mixed")
async def predict_mixed(file: UploadFile = File(...)):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    job_id = _new_job()
    threading.Thread(target=run_mixed_job, args=(job_id, data), daemon=True).start()
    return {"job_id": job_id}


@app.get("/predict_mixed/{job_id}")
def predict_mixed_status(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Unknown job (server restarted?)")
        snapshot = dict(job)
    if snapshot["state"] != "done":
        snapshot["result"] = None
    return snapshot
