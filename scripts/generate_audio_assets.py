"""Generate CC0-safe procedural SFX (whoosh, pop, tick) and subtle ambient bed WAVs."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100


def _stereo(mono: np.ndarray) -> np.ndarray:
    return np.stack([mono, mono], axis=1).astype(np.float32)


def make_whoosh(out_path: Path) -> None:
    dur = 0.28
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 1, len(t))
    # Smooth band-like envelope via moving average + bell curve
    win = 45
    smooth = np.convolve(noise, np.ones(win) / win, mode="same")
    env = np.sin(np.pi * t / dur) ** 1.6
    wave = smooth * env * 0.45
    sf.write(str(out_path), _stereo(wave), SR)


def make_pop(out_path: Path) -> None:
    dur = 0.12
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = np.linspace(480, 170, len(t))
    phase = 2 * np.pi * np.cumsum(freq) / SR
    env = np.exp(-32 * t)
    wave = np.sin(phase) * env * 0.45
    sf.write(str(out_path), _stereo(wave), SR)


def make_tick(out_path: Path) -> None:
    dur = 0.06
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    env = np.exp(-75 * t)
    wave = (np.sin(2 * np.pi * 1650 * t) + 0.4 * np.sin(2 * np.pi * 2400 * t)) * env * 0.30
    sf.write(str(out_path), _stereo(wave), SR)


def make_ambient_bed(out_path: Path) -> None:
    dur = 12.0
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    # Warm low-volume tech pad (C2 + G2 + D3 soft sine harmonics)
    pad = (
        0.45 * np.sin(2 * np.pi * 65.41 * t)
        + 0.28 * np.sin(2 * np.pi * 98.00 * t)
        + 0.16 * np.sin(2 * np.pi * 146.83 * t)
    )
    pulse = 0.7 + 0.3 * np.sin(2 * np.pi * 0.5 * t)
    fade = np.ones_like(t)
    fade_len = int(0.15 * SR)
    fade[:fade_len] = np.linspace(0, 1, fade_len)
    fade[-fade_len:] = np.linspace(1, 0, fade_len)
    wave = pad * pulse * fade * 0.055
    sf.write(str(out_path), _stereo(wave), SR)


def ensure_audio_assets(sfx_dir: Path) -> None:
    """Create procedural CC0 audio files if not already present."""
    sfx_dir.mkdir(parents=True, exist_ok=True)
    builders = {
        "whoosh.wav": make_whoosh,
        "pop.wav": make_pop,
        "tick.wav": make_tick,
        "ambient_bed.wav": make_ambient_bed,
    }
    for filename, fn in builders.items():
        target = sfx_dir / filename
        if not target.exists():
            fn(target)
            print(f"[audio-assets] Generated {target}")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    ensure_audio_assets(root / "assets" / "sfx")
