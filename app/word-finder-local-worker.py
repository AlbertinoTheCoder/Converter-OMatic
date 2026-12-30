"""Faster-Whisper worker, with real segment progress and no model downloads."""
import argparse
import gc
import json
import os
from pathlib import Path
import sys
import unicodedata
import wave

sys.stdout.reconfigure(encoding="utf-8")
dll_paths = []
project_cuda = Path(__file__).with_name(".word-finder-cuda")
data_cuda = Path(os.environ["CONVERTER_DATA_DIR"]) / "word-finder-cuda" if os.environ.get("CONVERTER_DATA_DIR") else project_cuda
for dll_dir in set(project_cuda.glob("nvidia/*/bin")) | set(data_cuda.glob("nvidia/*/bin")):
    if os.name == "nt":
        dll_paths.append(os.add_dll_directory(str(dll_dir)))
    os.environ["PATH"] = str(dll_dir) + os.pathsep + os.environ.get("PATH", "")

import ctranslate2
from faster_whisper import WhisperModel
import numpy as np


def send(**data):
    print(json.dumps(data, ensure_ascii=False), flush=True)


def recognize(audio, seconds, model_name, device):
    send(stage="loading model", device=device)
    model = WhisperModel(os.getenv("CONVERTER_WHISPER_MODEL") or model_name, device=device, compute_type="int8_float16" if device == "cuda" else "int8",
                         local_files_only=True)
    words = []
    steps = 0
    segments, _ = model.transcribe(audio, word_timestamps=True, vad_filter=True)
    for segment in segments:
        now = min(99, int(100 * segment.end / seconds)) if seconds else 0
        if now >= steps + 1:
            steps = now
            send(stage="transcribing", processed=round(segment.end, 2), duration=seconds, device=device)
        for word in segment.words or []:
            text = unicodedata.normalize("NFC", word.word.strip())
            if text and word.start is not None:
                words.append({"text": text, "ms": max(0, round(word.start * 1000)),
                              "end": max(0, round(word.start * 1000), round(word.end * 1000)) if word.end is not None else None})
    return words


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("wav")
    parser.add_argument("--model", default="base", choices=["base", "small"])
    parser.add_argument("--cpu", action="store_true")
    parser.add_argument("--cuda-only", action="store_true")
    opts = parser.parse_args()
    with wave.open(opts.wav, "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000, 1, 2):
            raise ValueError("unexpected PCM format")
        seconds = wav.getnframes() / 16000
        audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768
    device = "cpu"
    words = None
    if not opts.cpu and (opts.cuda_only or ctranslate2.get_cuda_device_count() > 0):
        try:
            words = recognize(audio, seconds, opts.model, "cuda")
            device = "cuda"
        except (RuntimeError, ValueError, OSError) as exc:
            if opts.cuda_only:
                raise
            print("CUDA fallback:", str(exc), file=sys.stderr)
            send(stage="retrying on cpu", device="cpu")
        if words is None:
            gc.collect()
    if words is None:
        words = recognize(audio, seconds, opts.model, "cpu")
    send(stage="complete", words=words, device=device, model=opts.model, duration=seconds)
