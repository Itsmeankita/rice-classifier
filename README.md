# 🌾 Annapurna AI — Rice Grain Classification System

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.10-blue?logo=python" />
  <img src="https://img.shields.io/badge/PyTorch-ConvNeXt--Tiny-orange?logo=pytorch" />
  <img src="https://img.shields.io/badge/FastAPI-REST%20API-009688?logo=fastapi" />
  <img src="https://img.shields.io/badge/React%20Native-Expo-61DAFB?logo=react" />
  <img src="https://img.shields.io/badge/Platforms-Android%20%7C%20iOS%20%7C%20Web-lightgrey" />
  <img src="https://img.shields.io/badge/License-MIT-green" />
</p>

> An AI-powered Rice Grain Classification System built using Deep Learning and Computer Vision, developed during a Research Internship at the **Indian Institute of Technology (BHU), Varanasi**.

---

## 📌 Overview

**Annapurna AI** identifies **19 rice grain varieties** from a single photograph using a fine-tuned **ConvNeXt-Tiny** deep learning model. The project combines:

- a **PyTorch** image classifier (~95.75% validation accuracy),
- a **FastAPI** REST backend that serves predictions in real time, and
- a single **React Native (Expo)** codebase that runs identically on **Android, iOS, and the web**.

This project was built during a Research Internship at the **Visual Computing and Analytics (VCA) Lab, IIT (BHU) Varanasi**, under the guidance of **Dr. Indra Deep Mastan**, with support from PhD scholar **Avanish Pratap Singh**.

---

## 🎥 Live Demo

A recorded walkthrough will be linked here shortly. In the meantime, the app can be demonstrated live on request, or you can run it yourself in under 2 minutes — see [Getting Started](#-getting-started) below.

<!-- Once recorded, replace this line with: [▶ Watch the demo](YOUR_VIDEO_LINK_HERE) -->

---

## ✨ Features

- 🌾 **19-class rice varietal classification** from a single grain image
- 📷 **Gallery, Camera, and Batch upload** — classify multiple samples in one go
- ⚡ **Real-time inference** with a visual Scan → Upload → Blob → Inference → Result pipeline
- 🎯 **Confidence-threshold flagging** — low-confidence predictions are marked for manual review instead of being silently accepted
- 📖 **Class Registry** — a searchable, filterable catalogue of all 19 varietals with details and live sample counts
- 📊 **Insights dashboard** — 7-day activity chart, confidence-score histogram, and variety-distribution breakdown, computed entirely on-device
- 🕘 **History** — a date-grouped, collapsible log of every scan, with a shareable text report export
- 🌗 **Dark mode** and a **Hindi / English** label toggle
- 📱 **One codebase, three platforms** — Android, iOS, and Web, including in-browser image classification

---

## 🛠 Tech Stack

| Layer         | Technology                                             |
|---------------|---------------------------------------------------------|
| Model         | Python, PyTorch, ConvNeXt-Tiny (transfer learning)      |
| Backend       | FastAPI, Uvicorn, REST API                               |
| Frontend      | React Native, Expo Router, TypeScript                    |
| Persistence   | AsyncStorage (on-device history, settings, registry)     |
| Tooling       | Git, GitHub, VS Code                                     |

---

## 📂 Project Structure

```
rice-classifier/
├── src/
│   └── app/
│       ├── index.tsx          # Main screen — Scan, Registry, Insights, History, About, Settings
│       ├── explore.tsx
│       └── _layout.tsx
├── assets/                    # Images and static assets
├── scripts/                   # Utility / setup scripts
├── rice-model-server/         # FastAPI inference backend
│   ├── server.py              # /health and /predict endpoints
│   └── requirements.txt       # Python dependencies (PyTorch, FastAPI, etc.)
├── app.json
├── package.json
├── tsconfig.json
├── LICENSE
└── README.md
```

> **Note:** The trained model checkpoint (`.pth`, ~106 MB) is not committed to this repository due to GitHub's 100 MB file-size limit. It is available on request / via the linked Drive folder (to be added).

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+) and npm
- Python 3.10+ (for the inference backend)
- Expo Go app (for testing on a physical phone)

### 1. Clone the repository
```bash
git clone https://github.com/Itsmeankita/rice-classifier.git
cd rice-classifier
```

### 2. Run the backend
```bash
cd rice-model-server
python -m venv venv
venv\Scripts\activate        # on Windows
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000
```

### 3. Run the app (in a new terminal)
```bash
cd rice-classifier
npm install
npx expo start
```
Press `w` to open it in a browser, or scan the QR code with the **Expo Go** app on your phone (make sure your phone and computer are on the same Wi-Fi network).

### 4. Point the app at your backend
Open the **Settings** tab in the app and set the **Server URL**:
- On the web build: `http://localhost:8000/predict`
- On a phone: `http://<your-computer's-LAN-IP>:8000/predict` (find it with `ipconfig` on Windows)

---

## 🧠 Model Details

| | |
|---|---|
| **Architecture** | ConvNeXt-Tiny, fine-tuned via transfer learning |
| **Classes** | 19 rice varietals (Basmati, Aromatic, Hybrid, Non-basmati, and Traditional categories) |
| **Input** | 224×224, ImageNet-standard normalization |
| **Validation accuracy** | ~95.75% |
| **Serving** | FastAPI `/predict` endpoint, ranked top-5 predictions with confidence scores |

Misclassifications concentrate almost entirely between visually similar varietals (e.g. PUSA 1121 and Sugandha), which is expected in fine-grained visual classification — the app's confidence-threshold feature is the deliberate safeguard for exactly this case.

---

## 🔧 Engineering Highlights

- **Cross-platform image upload** — Expo's web and native runtimes need different `FormData` shapes; the app detects the platform and constructs the correct payload for each, without duplicating the codebase.
- **Network-aware connection handling** — one-tap presets for "Laptop (localhost)" vs. "Phone (Wi-Fi)", plus an automatic fallback to `localhost` on web if the configured address is unreachable.
- **On-device analytics** — all history, registry, and insight charts are computed from `AsyncStorage` data with no separate analytics backend required.

---

## 🎯 Research Internship Context

| | |
|---|---|
| 📍 **Institution** | Indian Institute of Technology (BHU), Varanasi |
| 🏢 **Lab** | Visual Computing and Analytics (VCA) Lab |
| 👨‍🏫 **Supervisor** | Dr. Indra Deep Mastan |
| 🧪 **Research Scholar** | Avanish Pratap Singh (PhD) |
| 📅 **Duration** | May 2026 – July 2026 |

---

## 📈 Key Contributions

- Fine-tuned a ConvNeXt-Tiny model for 19-class rice varietal classification (~95.75% validation accuracy)
- Designed and served a FastAPI inference backend with health-check and prediction endpoints
- Built a single React Native / Expo codebase running on Android, iOS, and Web
- Implemented confidence-threshold review flagging, batch classification, and on-device analytics
- Resolved cross-platform FormData and network-configuration issues to make the same build work reliably on both mobile and web

---

## 🗺 Roadmap

- [ ] Host the trained model checkpoint on Google Drive and link it here
- [ ] Record and link a demo video
- [ ] Explore multi-angle capture (inspired by MANTA, CVPR 2025) to improve accuracy on visually similar varietals
- [ ] Add automated tests for the inference API

---

## 🎓 Author

**Ankita Kumari**
Final Year B.Tech, Computer Science & Engineering

- 📧 Email: ankita879731@gmail.com
- 🔗 LinkedIn: [ankita-kumari-9540b5322](https://www.linkedin.com/in/ankita-kumari-9540b5322)
- 🐙 GitHub: [@Itsmeankita](https://github.com/Itsmeankita)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

---

⭐ If you find this project useful, consider giving it a star!