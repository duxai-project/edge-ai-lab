# Edge AI Lab — Phase 1: Local Inference Lab

[![Edge AI Lab Architecture — Watch Demo on YouTube](assets/architecture-intro.jpg)](https://youtu.be/rrD0s5CGvIE)

> **Watch the full 100% offline Airplane Mode demo on YouTube:** https://youtu.be/rrD0s5CGvIE

A lightweight, **100% offline LLM workbench** running on a **Samsung Galaxy Tab S11** (Android + Termux) to explore how decoding parameters shape language model outputs in real time.

## Experiment Goal

Understand LLM inference mechanics hands-on—without cloud APIs—by controlling:

- **`temperature`** (`0.0 – 2.0`): from deterministic answers to creative chaos.
- **`top_p`** *(Nucleus Sampling)* & **`top_k`**: controlling the candidate token pool at every decoding step.
- **`repeat_penalty`** (`1.0 – 2.0`): from mild loop prevention to extreme synonym-forcing absurdity.
- **Live Telemetry**: real-time **TTFT** (Time to First Token), **speed (tok/s)**, token count, and exact parameter stamps on every response.

---

## Component Architecture

```text
Browser UI (Tab S11 Chrome / Desktop)
   │  HTTP + Server-Sent Events (SSE)
   ▼
FastAPI Backend (backend/main.py · port 8000)
   │  OpenAI-compatible /v1/chat/completions (stream=true)
   ▼
llama-server (llama.cpp · port 8080 · 100% Offline)
   │
   ▼
Qwen2.5-1.5B-Instruct (Q4_K_M GGUF · 1.12 GB)
```

---

## Quick Start on Android (Termux)

> Install **Termux** from **F-Droid** or GitHub (avoid the outdated Play Store version).

### 1. Build `llama-server`

```bash
pkg update && pkg upgrade -y
pkg install -y git cmake clang curl python
git clone --depth 1 https://github.com/ggml-org/llama.cpp
cd llama.cpp
cmake -B build -DLLAMA_CURL=OFF
cmake --build build --target llama-server -j$(nproc)
```

### 2. Download a 1.1 GB Quantized LLM & Start `llama-server` (Terminal 1)

```bash
mkdir -p ~/models
curl -L -o ~/models/qwen2.5-1.5b-q4.gguf \
  https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf

~/llama.cpp/build/bin/llama-server \
  -m ~/models/qwen2.5-1.5b-q4.gguf \
  --port 8080 \
  --ctx-size 4096
```

### 3. Clone & Start Edge AI Lab (Terminal 2)

```bash
git clone https://github.com/duxai-project/edge-ai-lab.git
cd edge-ai-lab
pip install -r backend/requirements.txt
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

*(Dependencies are pinned to pure-Python wheels so Termux installs in seconds—no Rust compilation needed.)*

### 4. Open in Browser & Enable Airplane Mode

Navigate to `http://127.0.0.1:8000` in your tablet's browser. Turn on **Airplane Mode** and test the same prompt across **Precise**, **Creative Chaos**, and **Anti-Repetition** presets.

---

## Series Roadmap

- [x] **Phase 1 — Inference Lab:** SSE streaming, `temperature`, `top_p`, `top_k`, `repeat_penalty`, TTFT & tok/s metrics.
- [ ] **Phase 2 — Study RAG:** 100% offline document chunking, local embeddings, similarity scores & source citations.
- [ ] **Phase 3 — Local Agent:** Tool calling, Pydantic JSON validation & local SQLite execution trace.
