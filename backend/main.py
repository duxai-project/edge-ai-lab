import asyncio
import json
import os
import time
from pathlib import Path
from typing import AsyncGenerator, List, Literal, Optional

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
LLAMA_SERVER_URL = os.getenv("LLAMA_SERVER_URL", "http://127.0.0.1:8080").rstrip("/")

app = FastAPI(
    title="Edge AI Lab — Local Inference Lab",
    description="Local LLM inference workbench to explore decoding parameters and live latency metrics.",
    version="0.2.0",
)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    system_prompt: Optional[str] = (
        "You are a concise, helpful AI assistant. Keep answers clear and punchy."
    )
    temperature: float = Field(0.7, ge=0.0, le=2.5)
    top_p: float = Field(0.9, ge=0.05, le=1.0)
    top_k: int = Field(40, ge=1, le=200)
    min_p: float = Field(0.05, ge=0.0, le=1.0)
    repeat_penalty: float = Field(1.1, ge=1.0, le=2.2)
    max_tokens: int = Field(256, ge=16, le=2048)
    demo_mode: bool = False


def sse_event(event_type: str, data: dict) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.get("/")
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health() -> JSONResponse:
    """Checks llama-server availability and retrieves the loaded GGUF model name."""
    async with httpx.AsyncClient(timeout=2.5) as client:
        try:
            health_resp = await client.get(f"{LLAMA_SERVER_URL}/health")
            is_ok = health_resp.status_code == 200
            model_name = "Local GGUF Model"
            try:
                models_resp = await client.get(f"{LLAMA_SERVER_URL}/v1/models")
                if models_resp.status_code == 200:
                    models_data = models_resp.json().get("data", [])
                    if models_data:
                        raw_id = models_data[0].get("id", model_name)
                        model_name = Path(raw_id).name
            except Exception:
                pass

            if is_ok:
                return JSONResponse(
                    {
                        "connected": True,
                        "llama_url": LLAMA_SERVER_URL,
                        "model_name": model_name,
                        "detail": "Connected to llama-server",
                    }
                )
            return JSONResponse(
                {
                    "connected": False,
                    "llama_url": LLAMA_SERVER_URL,
                    "model_name": None,
                    "detail": f"llama-server returned HTTP {health_resp.status_code}",
                }
            )
        except Exception:
            return JSONResponse(
                {
                    "connected": False,
                    "llama_url": LLAMA_SERVER_URL,
                    "model_name": None,
                    "detail": "llama-server not detected",
                }
            )


async def demo_stream(req: ChatRequest) -> AsyncGenerator[str, None]:
    """Educational simulator to preview the UI before starting llama-server."""
    start = time.perf_counter()
    await asyncio.sleep(0.16)

    if req.temperature >= 1.5 and req.min_p <= 0.01:
        sample = (
            "[Simulated · Unfiltered Chaos] Sorry I'm late! My alarm clock overfit to a skateboarding "
            "penguin, my espresso gradient exploded into Jupiter's orbit, and the crosswalk "
            "randomly applied 90% dropout right as I stepped onto the hyper-dimensional curb."
        )
    elif req.repeat_penalty >= 1.6:
        sample = (
            "[Simulated · Extreme Penalty] Avoiding previously emitted words forces bizarre "
            "synonyms rapidly: standard articles vanish, peculiar vocabulary surfaces, syntax "
            "twists dramatically—resembling eccentric telegraph prose drafted via rogue thesaurus."
        )
    elif req.temperature <= 0.3:
        sample = (
            "[Simulated · Precise] A Transformer processes tokens in parallel using self-attention "
            "to weigh relationships across the entire sequence. At low `temperature`, sampling "
            "consistently picks the highest-probability next token."
        )
    else:
        sample = (
            "[Simulated · Balanced] With moderate `temperature` and `min_p=0.05`, the model "
            "balances coherence and variety. Once `llama-server` is running on your Tab S11, "
            "this interface streams directly from your local GGUF model."
        )

    words = sample.split(" ")
    first_token_ms: Optional[float] = None
    token_count = 0

    for i, word in enumerate(words):
        chunk = word if i == 0 else " " + word
        now = time.perf_counter()
        if first_token_ms is None:
            first_token_ms = (now - start) * 1000
        token_count += 1
        yield sse_event("token", {"content": chunk})
        await asyncio.sleep(0.03)

    elapsed = max(time.perf_counter() - start, 1e-6)
    gen_time = max(elapsed - (first_token_ms or 0) / 1000.0, 1e-6)
    yield sse_event(
        "metrics",
        {
            "ttft_ms": round(first_token_ms or 0, 1),
            "tokens": token_count,
            "tokens_per_sec": round(token_count / gen_time, 1),
            "total_ms": round(elapsed * 1000, 1),
            "simulated": True,
        },
    )
    yield sse_event("done", {"ok": True})


async def llama_stream(req: ChatRequest, request: Request) -> AsyncGenerator[str, None]:
    """Forwards the request to llama-server via SSE streaming and measures live telemetry."""
    full_messages = []
    if req.system_prompt and req.system_prompt.strip():
        full_messages.append({"role": "system", "content": req.system_prompt.strip()})
    for m in req.messages:
        full_messages.append({"role": m.role, "content": m.content})

    payload = {
        "messages": full_messages,
        "temperature": req.temperature,
        "top_p": req.top_p,
        "top_k": req.top_k,
        "min_p": req.min_p,
        "repeat_penalty": req.repeat_penalty,
        "max_tokens": req.max_tokens,
        "stream": True,
    }

    start = time.perf_counter()
    first_token_ms: Optional[float] = None
    token_count = 0
    server_tps: Optional[float] = None

    timeout = httpx.Timeout(connect=5.0, read=120.0, write=10.0, pool=5.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST",
                f"{LLAMA_SERVER_URL}/v1/chat/completions",
                json=payload,
            ) as resp:
                if resp.status_code != 200:
                    body = (await resp.aread()).decode("utf-8", errors="ignore")
                    yield sse_event(
                        "error",
                        {
                            "message": f"llama-server returned HTTP {resp.status_code}: {body[:200]}"
                        },
                    )
                    return

                async for line in resp.aiter_lines():
                    if await request.is_disconnected():
                        return
                    if not line or not line.startswith("data:"):
                        continue

                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break

                    try:
                        chunk_json = json.loads(data_str)
                    except json.JSONDecodeError:
                        continue

                    timings = chunk_json.get("timings")
                    if isinstance(timings, dict) and timings.get("predicted_per_second"):
                        server_tps = float(timings["predicted_per_second"])

                    choices = chunk_json.get("choices") or []
                    if not choices:
                        continue

                    delta = choices[0].get("delta") or {}
                    content = delta.get("content")
                    if content:
                        if first_token_ms is None:
                            first_token_ms = (time.perf_counter() - start) * 1000
                        token_count += 1
                        yield sse_event("token", {"content": content})

        elapsed = max(time.perf_counter() - start, 1e-6)
        gen_time = max(elapsed - (first_token_ms or 0) / 1000.0, 1e-6)
        tps = (
            server_tps
            if server_tps is not None
            else (token_count / gen_time if token_count else 0.0)
        )

        yield sse_event(
            "metrics",
            {
                "ttft_ms": round(first_token_ms or 0, 1),
                "tokens": token_count,
                "tokens_per_sec": round(tps, 1),
                "total_ms": round(elapsed * 1000, 1),
                "simulated": False,
            },
        )
        yield sse_event("done", {"ok": True})

    except httpx.ConnectError:
        yield sse_event(
            "error",
            {
                "message": (
                    f"Could not connect to llama-server at {LLAMA_SERVER_URL}. "
                    "Start it in Termux or enable 'Simulated Mode' to preview the UI."
                )
            },
        )
    except Exception as exc:
        yield sse_event("error", {"message": f"Inference error: {exc}"})


@app.post("/api/chat")
async def chat(req: ChatRequest, request: Request) -> StreamingResponse:
    generator = demo_stream(req) if req.demo_mode else llama_stream(req, request)
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
