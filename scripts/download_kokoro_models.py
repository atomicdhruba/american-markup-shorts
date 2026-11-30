"""Download Kokoro-82M ONNX v1.0 model and voice bank from official GitHub releases."""

from __future__ import annotations

from pathlib import Path

import httpx

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin"


def _download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 1_000_000:
        print(f"[kokoro-dl] Already cached: {dest}")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"[kokoro-dl] Downloading {url} -> {dest}")
    with httpx.stream("GET", url, follow_redirects=True, timeout=180.0) as resp:
        resp.raise_for_status()
        with dest.open("wb") as f:
            for chunk in resp.iter_bytes(chunk_size=1024 * 512):
                f.write(chunk)
    print(f"[kokoro-dl] Saved {dest} ({dest.stat().st_size / (1024 * 1024):.1f} MB)")


def ensure_kokoro_models(models_dir: Path) -> tuple[Path, Path]:
    model_path = models_dir / "kokoro-v1.0.onnx"
    voices_path = models_dir / "voices-v1.0.bin"
    _download_file(MODEL_URL, model_path)
    _download_file(VOICES_URL, voices_path)
    return model_path, voices_path


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    ensure_kokoro_models(root / "models")
