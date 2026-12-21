"""Local Kokoro ONNX speech service used by Lilith."""

from __future__ import annotations

import asyncio
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from kokoro_onnx import Kokoro
from pydantic import BaseModel, Field

MODEL_DIR = Path(os.environ.get("KOKORO_MODEL_DIR", "/models"))
MODEL_PATH = MODEL_DIR / "kokoro-v1.0.fp16.onnx"
VOICES_PATH = MODEL_DIR / "voices-v1.0.bin"
MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.fp16.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin"
VOICE = "af_bella"
engine: Kokoro | None = None
synthesis_lock = asyncio.Lock()
SAMPLE_RATE = 24000


def ensure_file(path: Path, url: str) -> None:
    if path.is_file() and path.stat().st_size > 0:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = path.with_suffix(path.suffix + ".download")
    try:
        with urlopen(url, timeout=60) as response, temporary_path.open("wb") as output:
            while chunk := response.read(1024 * 1024):
                output.write(chunk)
        if temporary_path.stat().st_size == 0:
            raise RuntimeError(f"The download for {path.name} was empty.")
        temporary_path.replace(path)
    finally:
        temporary_path.unlink(missing_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global engine
    ensure_file(MODEL_PATH, MODEL_URL)
    ensure_file(VOICES_PATH, VOICES_URL)
    engine = Kokoro(str(MODEL_PATH), str(VOICES_PATH))
    yield
    engine = None


app = FastAPI(title="Lilith Kokoro TTS", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice: str = VOICE
    speed: float = Field(default=1.0, ge=0.7, le=1.3)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ready" if engine is not None else "loading", "voice": VOICE}


def split_sentences(text: str) -> list[str]:
    return [part.strip() for part in re.split(r"(?<=[.!?])\s+", text.strip()) if part.strip()]


@app.post("/speak/stream")
async def speak_stream(request: SpeechRequest) -> StreamingResponse:
    if engine is None:
        raise HTTPException(status_code=503, detail="Kokoro is still loading its local voice model.")
    if request.voice != VOICE:
        raise HTTPException(status_code=400, detail=f"This Lilith setup uses {VOICE}.")
    sentences = split_sentences(request.text)
    if not sentences:
        raise HTTPException(status_code=400, detail="No speakable text was provided.")

    async def audio_chunks():
        async with synthesis_lock:
            for index, sentence in enumerate(sentences):
                async for samples, sample_rate in engine.create_stream(
                    sentence,
                    voice=VOICE,
                    speed=request.speed,
                    lang="en-us",
                    sentence_pause=0.06,
                    clause_pause=0.04,
                ):
                    yield np.asarray(samples, dtype="<f4").tobytes()
                if index < len(sentences) - 1:
                    yield np.zeros(int(SAMPLE_RATE * 0.06), dtype="<f4").tobytes()

    return StreamingResponse(
        audio_chunks(),
        media_type="application/octet-stream",
        headers={
            "X-Sample-Rate": str(SAMPLE_RATE),
            "Cache-Control": "no-store",
            "X-Audio-Format": "f32le-mono",
        },
    )
