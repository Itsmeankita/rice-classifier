"""
Rice varietal classifier — inference server.
Loads best_convnext_oriented.pth and exposes POST /predict for the app to call.

Run with:
    uvicorn server:app --host 0.0.0.0 --port 8000
"""

import io
import torch
import torch.nn as nn
from torchvision import models, transforms
from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

CHECKPOINT_PATH = "best_convnext_oriented.pth"
IMAGE_SIZE = 224  # standard convnext_tiny input size

# ---- Load checkpoint ----
checkpoint = torch.load(CHECKPOINT_PATH, map_location="cpu")
CLASS_NAMES = checkpoint["class_names"]          # exact order the model was trained with
NUM_CLASSES = len(CLASS_NAMES)
print(f"Loaded checkpoint — epoch {checkpoint.get('epoch')}, "
      f"val_accuracy {checkpoint.get('val_accuracy'):.4f}, classes: {NUM_CLASSES}")  

# ---- Rebuild the exact architecture used during training ----
model = models.convnext_tiny(weights=None)
# The checkpoint's head is classifier.2.1 -> a Linear wrapped one level deeper
# (i.e. classifier[2] is itself a Sequential containing Dropout + Linear).
in_features = model.classifier[2].in_features
model.classifier[2] = nn.Sequential(
    nn.Dropout(p=0.2),
    nn.Linear(in_features, NUM_CLASSES),
)
model.load_state_dict(checkpoint["model_state_dict"])
model.eval()

# ---- Preprocessing (standard ImageNet normalization) ----
preprocess = transforms.Compose([
    transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])

# ---- API ----
app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health():
    return {"status": "ok", "classes": NUM_CLASSES, "val_accuracy": checkpoint.get("val_accuracy")}

@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    image_bytes = await file.read()
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    tensor = preprocess(image).unsqueeze(0)

    with torch.no_grad():
        logits = model(tensor)
        probs = torch.softmax(logits, dim=1)[0]

    ranked = sorted(
        [{"name": CLASS_NAMES[i], "pct": float(probs[i]) * 100} for i in range(NUM_CLASSES)],
        key=lambda x: x["pct"],
        reverse=True,
    )
    return {"predictions": ranked[:5]}