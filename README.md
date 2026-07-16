# 🌾 Annapurna AI — Rice Grain Classification System

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.10-blue?logo=python" />
  <img src="https://img.shields.io/badge/PyTorch-DeepLearning-orange?logo=pytorch" />
  <img src="https://img.shields.io/badge/Flask-REST%20API-black?logo=flask" />
  <img src="https://img.shields.io/badge/React%20Native-Expo-61DAFB?logo=react" />
  <img src="https://img.shields.io/badge/License-MIT-green" />
</p>

> An AI-powered Rice Grain Classification System built using Deep Learning and Computer Vision, developed during a Research Internship at the **Indian Institute of Technology (BHU), Varanasi**.

---

## 📌 Overview

**Annapurna AI** identifies rice grain varieties from images using a trained deep learning model. The project combines a **PyTorch-based image classifier**, a **Flask REST API** backend for inference, and a **React Native (Expo)** mobile app for real-time, on-device predictions.

This project was built during a Research Internship at the **Visual Computing and Analytics (VCA) Lab, IIT (BHU) Varanasi**, under the guidance of **Dr. Indra Deep Mastan**.

---

## ✨ Features

- 🌾 Classifies multiple rice varieties from grain images
- 🧠 Deep learning model built with PyTorch
- 📷 Image preprocessing & data augmentation pipeline
- ⚡ Flask REST API for serving model predictions
- 📱 Cross-platform mobile app (iOS/Android/Web) built with React Native + Expo
- 📊 Real-time inference with confidence scores

---

## 🖼️ Demo

<!--
  Add screenshots or a screen-recording GIF here once available, e.g.:
  ![App Demo](assets/demo.gif)
  ![Screenshot 1](assets/screenshot-home.png)
-->
*Screenshots and a demo GIF coming soon — see [Roadmap](#-roadmap).*

---

## 🛠 Tech Stack

| Layer        | Technology                          |
|--------------|--------------------------------------|
| AI / ML      | Python, PyTorch, NumPy, OpenCV       |
| Backend      | Flask, REST API                      |
| Mobile App   | React Native, Expo, TypeScript       |
| Tooling      | Git, GitHub, VS Code                 |

---

## 📂 Project Structure

```
rice-classifier/
├── assets/            # Images, icons, and static assets
├── scripts/           # Utility / setup scripts
├── src/                # React Native app source code
│   └── app/            # Screens and app entry points
├── model/              # (Add) PyTorch model + training code
├── server/             # (Add) Flask REST API backend
├── app.json
├── package.json
├── tsconfig.json
├── LICENSE
└── README.md
```

> **Note:** The model training code and Flask API are being organized into this repository — see [Roadmap](#-roadmap).

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+) and npm
- Python 3.10+ (for the ML backend)
- Expo CLI (`npm install -g expo-cli`)

### Clone the repository
```bash
git clone https://github.com/Itsmeankita/rice-classifier.git
cd rice-classifier
```

### Run the mobile app
```bash
npm install
npx expo start
```

### Run the backend (once added)
```bash
cd server
pip install -r requirements.txt
python app.py
```

---

## 🎯 Research Internship Context

| | |
|---|---|
| 📍 **Institution** | Indian Institute of Technology (BHU), Varanasi |
| 🏢 **Lab** | Visual Computing and Analytics (VCA) Lab |
| 👨‍🏫 **Supervisor** | Dr. Indra Deep Mastan |
| 📅 **Duration** | May 2026 – July 2026 |

---

## 📈 Key Contributions

- Designed and trained a deep learning model for rice grain classification
- Built an image preprocessing and augmentation pipeline
- Developed a Flask REST API to serve model predictions
- Built a cross-platform React Native mobile app for real-time use
- Integrated the trained AI model into a working, end-to-end application

---

## 🗺 Roadmap

- [ ] Add PyTorch model training code (`model/`)
- [ ] Add Flask backend API code (`server/`)
- [ ] Add `requirements.txt` for Python dependencies
- [ ] Add dataset details / sample images
- [ ] Add demo GIF and screenshots
- [ ] Add unit tests for API and model inference
- [ ] Deploy backend (e.g., Render/Railway) and link a live demo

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
