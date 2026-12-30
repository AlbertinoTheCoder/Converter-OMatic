"""Offline Real-ESRGAN and MDX-Net inference. JSON lines describe actual work."""
import argparse
import json
import math
import os
from pathlib import Path
import sys
import time
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

ROOT = Path(os.environ["CONVERTER_AI_MODELS"]) if os.environ.get("CONVERTER_AI_MODELS") else Path(__file__).resolve().parent / ".local-ai"
MAX_PIXELS = 80_000_000
TILE, PAD = 128, 16

def event(ratio=None, stage=None, backend=None, fallback=None):
    print(json.dumps(dict(ratio=ratio, stage=stage, backend=backend, fallback=fallback)), flush=True)

def session(model, device):
    opt = ort.SessionOptions()
    opt.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    opt.intra_op_num_threads = min(6, os.cpu_count() or 2)
    if device == "gpu":
        if "DmlExecutionProvider" not in ort.get_available_providers():
            raise RuntimeError("DirectML is unavailable")
        opt.enable_mem_pattern = False
        backends = [("DmlExecutionProvider", {"device_id": 0}), "CPUExecutionProvider"]
    else:
        backends = ["CPUExecutionProvider"]
    sess = ort.InferenceSession(str(model), sess_options=opt, providers=backends)
    sess.disable_fallback()
    if device == "gpu" and sess.get_providers()[0] != "DmlExecutionProvider":
        raise RuntimeError("DirectML did not start")
    return sess

def upscale(args, device):
    with Image.open(args.input) as img:
        img = ImageOps.exif_transpose(img)
        w, h = img.size
        s = args.scale
        if w * h * s * s > MAX_PIXELS or max(w, h) * s > 32_000:
            raise ValueError("the upscaled image exceeds the 80 megapixel safety limit")
        im = img.convert("RGBA" if "A" in img.getbands() or "transparency" in img.info else "RGB")
    pixels = np.asarray(im)
    rgb = np.pad(pixels[:, :, :3], ((PAD, PAD + (-h % TILE)), (PAD, PAD + (-w % TILE)), (0, 0)), mode="edge")
    event(None, "loading real-esrgan on " + device)
    sess = session(ROOT / f"realesrgan-x{s}.onnx", device)
    in_name = sess.get_inputs()[0].name
    result = np.empty((h*s, w*s, 3), dtype=np.uint8)
    total = math.ceil(w/TILE) * math.ceil(h/TILE)
    next_report = 0
    n = 0
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            src = rgb[y:y+TILE+2*PAD, x:x+TILE+2*PAD]
            blob = np.ascontiguousarray(src.transpose(2, 0, 1)[None], dtype=np.float32) / 255.0
            raw = sess.run(None, {in_name: blob})[0][0]
            hh, ww = min(TILE, h-y)*s, min(TILE, w-x)*s
            crop = raw[:, PAD*s:PAD*s+hh, PAD*s:PAD*s+ww]
            result[y*s:y*s+hh, x*s:x*s+ww] = (crop.clip(0, 1).transpose(1,2,0)*255+.5).astype(np.uint8)
            n += 1
            if time.monotonic() >= next_report or n == total:
                event(.05+.9*n/total, f"upscaling tile {n} of {total}")
                next_report = time.monotonic()+.2
    out = Image.fromarray(result)
    if pixels.shape[2] == 4:
        out.putalpha(im.getchannel("A").resize((w*s, h*s), Image.Resampling.BICUBIC))
    event(.97, "saving upscaled image")
    out.save(args.output, format="PNG")
 
def mdx(audio, sess, name, window, fft, hop, f):
    # The model accepts stereo complex STFT packed as L(real, imag), R(real, imag).
    padded = np.pad(audio.T, ((0,0), (fft//2,fft//2)), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, fft, axis=-1)[:, ::hop]
    z = np.fft.rfft(frames * window, axis=-1).transpose(0,2,1)[:, :f]
    packed = np.asarray(np.stack((z.real,z.imag), axis=1).reshape(1,4,f,-1), dtype=np.float32)
    packed[:, :, :3, :] = 0
    pred = sess.run(None, {name: packed})[0].reshape(2,2,f,-1)
    spectrum = pred[:,0] + np.complex64(1j)*pred[:,1]
    chunks = np.fft.irfft(spectrum.transpose(0,2,1), n=fft, axis=-1)
    acc = np.zeros_like(padded)
    denom = np.zeros(padded.shape[-1], dtype=np.float32)
    squared = window**2
    for i, win in enumerate(chunks.transpose(1,0,2)):
        a = i*hop
        acc[:, a:a+fft] += win*window
        denom[a:a+fft] += squared
    start, end = fft//2, fft//2+len(audio)
    return (acc[:, start:end] / np.maximum(denom[start:end], 1e-8)).T

def input_context(src, start, length):
    offset = max(0, start)
    head = offset - start
    src.seek(min(offset, src.frames))
    data = src.read(max(0,length-head), dtype="float32", always_2d=True)
    return np.pad(data, ((head,length-head-len(data)), (0,0)))

def separate(args, device):
    import soundfile as sf
    with sf.SoundFile(args.input) as src:
        if src.samplerate != 44100 or src.channels != 2 or not src.frames:
            raise ValueError("expected decoded 44.1 khz stereo audio")
        if src.frames > 7200 * src.samplerate:
            raise ValueError("vocal separation supports up to two hours per file")
        event(None, "loading mdx-net on " + device)
        sess = session((Path(os.environ["CONVERTER_UVR_MODEL"]) if os.environ.get("CONVERTER_UVR_MODEL") else ROOT / "UVR-MDX-NET-Inst_HQ_3.onnx"), device)
        name = sess.get_inputs()[0].name
        _, _, f, frames = sess.get_inputs()[0].shape
        if f != 3072 or frames != 256:
            raise ValueError(f"unexpected mdx-net model input shape: {f} × {frames}")
        fft, hop, compensate = 6144, 1024, 1.022
        window = np.hanning(fft+1)[:-1].astype(np.float32)
        length = (frames-1)*hop
        context = 8*hop
        core = length-2*context
        blend = 2*hop
        step = core-blend
        ramp = np.linspace(0,1,blend,endpoint=False,dtype=np.float32)[:,None]
        carry = None
        with sf.SoundFile(args.output, "w", 44100, 2, subtype="FLOAT", format="WAV") as dst:
            for start in range(0, src.frames, step):
                mix = input_context(src,start-context,length)
                inst = mdx(mix,sess,name,window,fft,hop,f)*compensate
                data = inst if args.mode == "instrumental" else mix-inst
                segment = data[context:context+core]
                if not np.isfinite(segment).all():
                    raise RuntimeError("the AI backend returned invalid samples")
                if carry is not None:
                    segment[:blend] = carry * (1-ramp) + segment[:blend]*ramp
                remaining = src.frames-start
                if remaining <= core:
                    dst.write(segment[:remaining])
                    event(.99, "saving separated audio")
                    break
                dst.write(segment[:step])
                carry = segment[step:].copy()
                event(.12+.86*(start+step)/src.frames, "separating audio")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("task", choices=("upscale","separate"))
    parser.add_argument("input",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--scale",type=int,choices=(2,4),default=2)
    parser.add_argument("--mode",choices=("vocals","instrumental"),default="vocals")
    parser.add_argument("--device",choices=("cpu","gpu"),default="gpu")
    args = parser.parse_args()
    task = upscale if args.task == "upscale" else separate
    backend = args.device
    reason = None
    try:
        try:
            task(args,backend)
        except (ValueError, FileNotFoundError):
            raise
        except Exception as exc:
            if backend == "cpu":
                raise
            backend = "cpu"
            reason = "gpu unavailable for this file; used cpu"
            print(f"GPU fallback: {exc}",file=sys.stderr,flush=True)
            args.output.unlink(missing_ok=True)
            event(None,"retrying on cpu")
            task(args,backend)
        event(1,"complete",backend,reason)
    except Exception as exc:
        args.output.unlink(missing_ok=True)
        print(str(exc),file=sys.stderr,flush=True)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
