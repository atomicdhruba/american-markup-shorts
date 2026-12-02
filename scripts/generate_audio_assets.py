"""Fetch verified CC0 studio beats (with procedural offline fallback) and generate CC0 SFX."""

from __future__ import annotations

import argparse
import shutil
import subprocess
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf

SR = 44100

CC0_MUSIC_URLS: dict[str, str] = {
    "ambient_bed.wav": "https://cdn.freesound.org/previews/716/716499_13228046-hq.mp3",
    "ambient_warm.wav": "https://cdn.freesound.org/previews/653/653503_13228046-hq.mp3",
    "ambient_pulse.wav": "https://cdn.freesound.org/previews/544/544847_11865776-hq.mp3",
    "ambient_deep.wav": "https://cdn.freesound.org/previews/431/431304_3356610-hq.mp3",
}


def _stereo(mono: np.ndarray) -> np.ndarray:
    return np.stack([mono, mono], axis=1).astype(np.float32)


def make_whoosh(out_path: Path) -> None:
    dur = 0.24
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 1, len(t))
    win = 42
    smooth = np.convolve(noise, np.ones(win) / win, mode="same")
    env = np.sin(np.pi * t / dur) ** 1.6
    wave = smooth * env * 0.45
    sf.write(str(out_path), _stereo(wave), SR)


def make_pop(out_path: Path) -> None:
    dur = 0.11
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = np.linspace(520, 180, len(t))
    phase = 2 * np.pi * np.cumsum(freq) / SR
    env = np.exp(-34 * t)
    wave = np.sin(phase) * env * 0.44
    sf.write(str(out_path), _stereo(wave), SR)


def make_tick(out_path: Path) -> None:
    dur = 0.055
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    env = np.exp(-82 * t)
    wave = (np.sin(2 * np.pi * 1760 * t) + 0.35 * np.sin(2 * np.pi * 2640 * t)) * env * 0.28
    sf.write(str(out_path), _stereo(wave), SR)


def make_stamp(out_path: Path) -> None:
    """Punchy low thud + crisp slap for receipt stamps."""
    dur = 0.16
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(9)
    thud_freq = np.linspace(155, 52, len(t))
    phase = 2 * np.pi * np.cumsum(thud_freq) / SR
    thud = np.sin(phase) * np.exp(-26 * t) * 0.62
    slap = rng.normal(0, 1, len(t)) * np.exp(-95 * t) * 0.22
    wave = np.clip(thud + slap, -0.9, 0.9)
    sf.write(str(out_path), _stereo(wave), SR)


def make_cash(out_path: Path) -> None:
    """Crisp dual-tone chime for dollar splits and money reveals."""
    dur = 0.26
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    half = len(t) // 5
    note1 = np.sin(2 * np.pi * 1318.51 * t) * np.exp(-16 * t)
    t2 = np.maximum(0.0, t - (half / SR))
    gate2 = (t >= (half / SR)).astype(np.float32)
    note2 = np.sin(2 * np.pi * 1975.53 * t2) * np.exp(-14 * t2) * gate2
    wave = 0.30 * note1 + 0.36 * note2
    sf.write(str(out_path), _stereo(wave), SR)


def _write_rhythmic_bed(
    out_path: Path,
    *,
    bass_hz: float,
    fifth_hz: float,
    bpm: float,
    gain: float = 0.12,
) -> None:
    """Procedural offline fallback bed if CC0 download is unavailable."""
    beat_s = 60.0 / bpm
    beats = round(8.0 / beat_s)
    dur = beats * beat_s
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(int(bass_hz * 10))

    pad = (
        0.38 * np.sin(2 * np.pi * bass_hz * t)
        + 0.24 * np.sin(2 * np.pi * fifth_hz * t)
        + 0.14 * np.sin(2 * np.pi * (bass_hz * 2.0) * t)
    )
    beat_phase = t % beat_s
    eighth_phase = t % (beat_s * 0.5)
    bass_pulse = np.sin(2 * np.pi * bass_hz * t) * np.exp(-9.5 * beat_phase) * 0.55
    kick = np.sin(2 * np.pi * (55.0 + 45.0 * np.exp(-40.0 * beat_phase)) * t) * np.exp(-38.0 * beat_phase) * 0.35

    noise = rng.normal(0, 1, n)
    shaker = np.convolve(noise, np.array([1.0, -0.85]), mode="same")
    offbeat = (np.floor(t / (beat_s * 0.5)) % 2) * 0.6 + 0.4
    tick_layer = shaker * (np.exp(-75.0 * eighth_phase) * 0.08) * offbeat

    fade_len = int(0.015 * SR)
    fade = np.ones(n, dtype=np.float64)
    fade[:fade_len] = np.linspace(0.0, 1.0, fade_len)
    fade[-fade_len:] = np.linspace(1.0, 0.0, fade_len)

    wave = (pad * 0.45 + bass_pulse + kick + tick_layer) * fade * gain
    sf.write(str(out_path), _stereo(np.clip(wave, -0.9, 0.9)), SR)


def _download_cc0_bed(url: str, out_path: Path) -> bool:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False
    tmp_mp3 = out_path.with_suffix(".tmp.mp3")
    try:
        resp = httpx.get(url, timeout=20.0, follow_redirects=True)
        if resp.status_code != 200 or len(resp.content) < 20_000:
            return False
        tmp_mp3.write_bytes(resp.content)
        proc = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(tmp_mp3),
                "-t",
                "24",
                "-af",
                "loudnorm=I=-18:TP=-2.0:LRA=11,afade=t=in:ss=0:d=0.05,afade=t=out:st=23.5:d=0.5",
                "-ar",
                str(SR),
                "-ac",
                "2",
                str(out_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        return proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 100_000
    except Exception:
        return False
    finally:
        tmp_mp3.unlink(missing_ok=True)


def make_ambient_bed(out_path: Path) -> None:
    if not _download_cc0_bed(CC0_MUSIC_URLS["ambient_bed.wav"], out_path):
        _write_rhythmic_bed(out_path, bass_hz=65.41, fifth_hz=98.00, bpm=112.0, gain=0.13)


def make_ambient_warm(out_path: Path) -> None:
    if not _download_cc0_bed(CC0_MUSIC_URLS["ambient_warm.wav"], out_path):
        _write_rhythmic_bed(out_path, bass_hz=73.42, fifth_hz=110.00, bpm=108.0, gain=0.13)


def make_ambient_pulse(out_path: Path) -> None:
    if not _download_cc0_bed(CC0_MUSIC_URLS["ambient_pulse.wav"], out_path):
        _write_rhythmic_bed(out_path, bass_hz=82.41, fifth_hz=123.47, bpm=120.0, gain=0.14)


def make_ambient_deep(out_path: Path) -> None:
    if not _download_cc0_bed(CC0_MUSIC_URLS["ambient_deep.wav"], out_path):
        _write_rhythmic_bed(out_path, bass_hz=55.00, fifth_hz=82.41, bpm=105.0, gain=0.14)


def ensure_audio_assets(sfx_dir: Path, *, force: bool = False) -> None:
    """Create/download CC0 audio files if missing (or overwrite when force=True)."""
    sfx_dir.mkdir(parents=True, exist_ok=True)
    builders = {
        "whoosh.wav": make_whoosh,
        "pop.wav": make_pop,
        "tick.wav": make_tick,
        "stamp.wav": make_stamp,
        "cash.wav": make_cash,
        "ambient_bed.wav": make_ambient_bed,
        "ambient_warm.wav": make_ambient_warm,
        "ambient_pulse.wav": make_ambient_pulse,
        "ambient_deep.wav": make_ambient_deep,
    }
    for filename, fn in builders.items():
        target = sfx_dir / filename
        if force or not target.exists():
            fn(target)
            print(f"[audio-assets] Generated {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Download CC0 music beds & generate procedural SFX")
    parser.add_argument("--force", action="store_true", help="Regenerate/redownload existing WAV files")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    ensure_audio_assets(root / "assets" / "sfx", force=args.force)
