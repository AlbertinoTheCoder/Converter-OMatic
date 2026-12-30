"""Local word alignment; stdout contains a single UTF-8 JSON result."""
import json
import sys
import os
import subprocess
import numpy as np
import unicodedata
from faster_whisper import WhisperModel

sys.stdout.reconfigure(encoding="utf-8")
model = WhisperModel(os.getenv("CONVERTER_WHISPER_MODEL") or "base", device="cpu", compute_type="int8", local_files_only=True)
pcm = subprocess.run(
    ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
     "-i", sys.argv[1], "-vn", "-t", "3600", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    check=True, timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
audio = np.frombuffer(pcm.stdout, dtype="<i2").astype(np.float32) / 32768
segments, _ = model.transcribe(audio, word_timestamps=True, vad_filter=True)
words = []
for segment in segments:
    for word in segment.words or []:
        text = unicodedata.normalize("NFC", word.word.strip())
        if text and word.start is not None:
            words.append({"text": text, "ms": max(0, round(word.start * 1000)),
                          "end": max(0, round(word.end * 1000)) if word.end is not None else None})
print(json.dumps(words, ensure_ascii=False))

