# Annapurna AI

AI-powered rice grain classification built at the Coforge Data & AI Lab, Dept. of CSE, IIT (BHU) Varanasi.

A ConvNeXt-Tiny model classifies 19 rice varieties. A FastAPI server runs the model, and a React Native (Expo) app talks to it.

## Features

- **Scan tab**: upload one image (single variety) and get the variety name with top-5 confidences.
- **Mixed tab**: upload a full flatbed scan of mixed rice. The server segments every kernel, orients it, classifies it, and the app shows:
  - the dominant variety and the number of varieties found
  - variety-wise kernel count, percentage and average confidence
  - detected kernels drawn on the scan (tap a variety to see only its kernels, 1x/2x/3x zoom)
  - minimum-confidence filter, optional expected-varieties list with purity
  - shareable text report and saved history
- **Registry, Insights, History, About, Settings** tabs, English and Hindi UI.

## Project layout

```
rice-classifier/
  src/app/index.tsx              main app screen (all tabs)
  src/components/mixed-tab.tsx   Mixed tab
  rice-model-server/
    server.py                    FastAPI server (/predict, /predict_mixed)
    requirements.txt
```

The trained checkpoint (`best_convnext_oriented.pth`) is not stored in git because of its size. Place it inside `rice-model-server/`.

## Run the server

```
cd rice-model-server
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000
```

Open `http://localhost:8000/health`. It should show `"status":"ok"` and `"features":["predict","predict_mixed"]`.

Optional: set `CHECKPOINT_PATH` to use a different checkpoint file.

## Run the app

```
npm install
npx expo start
```

- Web: press `w`. The app finds the server on `localhost:8000` automatically.
- Phone: install Expo Go, scan the QR code, then open Settings and set the server URL to `http://<laptop-ip>:8000/predict`. The phone and laptop must be on the same WiFi, and port 8000 must be allowed in the Windows firewall.

## Mixed scan notes

- Use the original flatbed scan (long side of at least 2500 px). Phone photos do not work because kernel size differs from the training data.
- A full-resolution scan (about 10000 x 14000 px) takes a few minutes on CPU.
- Touching or overlapping kernels are skipped by the segmentation step and reported in the processing notes.

## Results

Mixed-rice evaluation over 47 groups (kernel matched to annotation box with IoU 0.5): 7873 of 8466 kernels correct, 93.00 percent overall.

## Team and roles

- **Ankita Kumari** (research intern): software side of the project. Built the React Native (Expo) app, including the Mixed tab; the FastAPI model server with the `/predict` and `/predict_mixed` endpoints (kernel segmentation, orientation and classification pipeline); and the evaluation tooling that produces the Result Table for the 47 mixed-rice groups.
- **Avanish Pratap Singh** (PhD scholar): model training and the mixed-rice dataset and test protocol.
- **Dr. Indra Deep Mastan**: supervision.

Coforge Data & AI Lab, Dept. of Computer Science and Engineering, IIT (BHU) Varanasi.
