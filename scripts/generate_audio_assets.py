"""Fetch verified CC0 studio beats (with procedural offline fallback) and generate close-up foley SFX."""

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


# ---------------------------------------------------------------------------
# Pure-NumPy procedural DSP helpers (zero scipy/pydub runtime dependency)
# ---------------------------------------------------------------------------

def _stereo(mono: np.ndarray) -> np.ndarray:
    return np.stack([mono, mono], axis=1).astype(np.float32)


def _fft_bandpass(x: np.ndarray, low_hz: float, high_hz: float, roll_oct: float = 0.35) -> np.ndarray:
    """Zero-phase smooth raised-cosine bandpass filter via rFFT."""
    n = len(x)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    spec = np.fft.rfft(x)
    mask = np.ones_like(freqs)
    if low_hz > 1.0:
        lo_edge = low_hz * (2.0 ** (-roll_oct))
        ramp_lo = np.clip((freqs - lo_edge) / max(1.0, low_hz - lo_edge), 0.0, 1.0)
        mask *= 0.5 - 0.5 * np.cos(np.pi * ramp_lo)
    if high_hz < SR * 0.49:
        hi_edge = high_hz * (2.0 ** roll_oct)
        ramp_hi = np.clip((hi_edge - freqs) / max(1.0, hi_edge - high_hz), 0.0, 1.0)
        mask *= 0.5 - 0.5 * np.cos(np.pi * ramp_hi)
    return np.fft.irfft(spec * mask, n=n)


def _fft_highpass(x: np.ndarray, cutoff_hz: float, roll_oct: float = 0.35) -> np.ndarray:
    return _fft_bandpass(x, cutoff_hz, SR * 0.495, roll_oct=roll_oct)


def _fft_lowpass(x: np.ndarray, cutoff_hz: float, roll_oct: float = 0.35) -> np.ndarray:
    return _fft_bandpass(x, 0.0, cutoff_hz, roll_oct=roll_oct)


def _swept_noise(
    n: int,
    rng: np.random.Generator,
    freq_curve: np.ndarray,
    *,
    q_oct: float = 0.65,
    n_bands: int = 8,
    min_hz: float = 120.0,
    max_hz: float = 9500.0,
) -> np.ndarray:
    """Vectorized time-varying bandpass noise using log-spaced FFT filterbank crossfade."""
    white = rng.normal(0.0, 1.0, n)
    lo = max(40.0, min(min_hz, float(np.min(freq_curve)) * 0.7))
    hi = min(SR * 0.45, max(max_hz, float(np.max(freq_curve)) * 1.25))
    centers = np.geomspace(lo, hi, n_bands)
    log_centers = np.log2(centers)
    log_curve = np.log2(np.clip(freq_curve, lo, hi))
    sigma = max(0.32, (log_centers[-1] - log_centers[0]) / max(1, n_bands - 1) * 0.85)
    weights = np.exp(-0.5 * ((log_curve[:, None] - log_centers[None, :]) / sigma) ** 2)
    weights /= np.maximum(1e-8, np.sum(weights, axis=1, keepdims=True))

    out = np.zeros(n, dtype=np.float64)
    half_oct = max(0.22, q_oct * 0.5)
    for i, fc in enumerate(centers):
        band = _fft_bandpass(white, fc * (2.0 ** (-half_oct)), fc * (2.0 ** half_oct), roll_oct=0.4)
        rms = float(np.sqrt(np.mean(band * band)) + 1e-9)
        out += (band / rms) * weights[:, i]
    return out


def _modal_ring(
    t: np.ndarray,
    freqs: list[float] | tuple[float, ...],
    decays: list[float] | tuple[float, ...],
    amps: list[float] | tuple[float, ...],
    *,
    phases: list[float] | tuple[float, ...] | None = None,
    detune_ratio: float = 1.0,
) -> np.ndarray:
    """Inharmonic damped modal synthesis for realistic metal/plastic/glass acoustics."""
    out = np.zeros_like(t, dtype=np.float64)
    for idx, (f, d, a) in enumerate(zip(freqs, decays, amps)):
        ph = phases[idx] if phases is not None else 0.0
        out += a * np.sin(2.0 * np.pi * (f * detune_ratio) * t + ph) * np.exp(-d * t)
    return out


def _stereo_haas(mono: np.ndarray, delay_ms: float = 0.28, high_hz: float = 450.0, width: float = 0.45) -> np.ndarray:
    """Subtle mono-safe stereo widening keeping low end dead-center."""
    low = _fft_lowpass(mono, high_hz)
    high = mono - low
    shift = max(1, int(round(SR * delay_ms * 0.001)))
    delayed = np.zeros_like(high)
    delayed[shift:] = high[:-shift]
    left = low + high
    right = low + (1.0 - width) * high + width * delayed
    return np.stack([left, right], axis=1)


def _soft_saturate(x: np.ndarray, drive: float = 1.35) -> np.ndarray:
    return np.tanh(x * drive) / np.tanh(drive)


def _apply_edge_fades(data: np.ndarray, fade_in_ms: float = 1.5, fade_out_ms: float = 6.0) -> np.ndarray:
    out = data.copy()
    n = out.shape[0]
    fi = min(n // 4, int(round(SR * fade_in_ms * 0.001)))
    fo = min(n // 3, int(round(SR * fade_out_ms * 0.001)))
    if fi > 1:
        ramp = np.linspace(0.0, 1.0, fi)
        out[:fi] *= ramp[:, None] if out.ndim == 2 else ramp
    if fo > 1:
        ramp = 0.5 + 0.5 * np.cos(np.linspace(0.0, np.pi, fo))
        out[-fo:] *= ramp[:, None] if out.ndim == 2 else ramp
    return out


def _normalize_dbfs(data: np.ndarray, target_dbfs: float = -2.0, *, remove_dc: bool = True, seamless: bool = False) -> np.ndarray:
    """Remove DC offset, apply edge fades (unless seamless), and normalize peak to exact dBFS."""
    out = data.astype(np.float64)
    if out.ndim == 1:
        out = np.stack([out, out], axis=1)
    if remove_dc:
        out = out - np.mean(out, axis=0, keepdims=True)
    if not seamless:
        out = _apply_edge_fades(out)
    peak = float(np.max(np.abs(out)))
    if peak > 1e-9:
        safe_dbfs = min(-0.8, target_dbfs)
        target_amp = 10.0 ** (safe_dbfs / 20.0)
        out = out * (target_amp / peak)
    return np.clip(out, -0.98, 0.98).astype(np.float32)


def _write_wav(out_path: Path, stereo: np.ndarray) -> None:
    sf.write(str(out_path), stereo, SR, subtype="PCM_16")


def _place(buf: np.ndarray, clip: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    idx = int(round(start_s * SR))
    if idx >= len(buf):
        return
    end = min(len(buf), idx + len(clip))
    buf[idx:end] += clip[: end - idx] * gain


# ---------------------------------------------------------------------------
# Existing SFX (upgraded procedural acoustics, identical filenames & symbols)
# ---------------------------------------------------------------------------

def make_whoosh(out_path: Path) -> None:
    """Cinematic camera whip-pan air whoosh with subtle L-to-R stereo doppler."""
    dur = 0.26
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(42)

    u = t / dur
    env = (np.sin(np.pi * u) ** 1.35) * (0.65 + 0.35 * np.exp(-((u - 0.56) / 0.22) ** 2))
    body_fc = 140.0 + 360.0 * np.sin(np.pi * u) ** 1.2
    air_fc = 750.0 + 3400.0 * np.sin(np.pi * u) ** 1.5

    body = _swept_noise(n, rng, body_fc, q_oct=0.95, min_hz=110.0, max_hz=900.0) * env * 0.58
    air = _swept_noise(n, rng, air_fc, q_oct=0.75, min_hz=500.0, max_hz=6800.0) * env * 0.36
    mono = _soft_saturate(body + air, drive=1.15)

    # Gentle L -> R pan movement across whip-pan
    pan = np.linspace(0.38, 0.62, n)
    left = mono * np.sqrt(1.0 - pan) * 1.414
    right = mono * np.sqrt(pan) * 1.414
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-3.0))


def make_hook_hit(out_path: Path) -> None:
    """Instant Frame-0 sub-bass drop + chest thump + crisp micro-transient click."""
    dur = 0.24
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(77)

    sub_freq = 40.0 + 78.0 * np.exp(-26.0 * t)
    sub_phase = 2.0 * np.pi * np.cumsum(sub_freq) / SR
    sub = np.sin(sub_phase) * np.exp(-13.5 * t) * 0.85

    punch_freq = 68.0 + 135.0 * np.exp(-42.0 * t)
    punch_phase = 2.0 * np.pi * np.cumsum(punch_freq) / SR
    punch = np.sin(punch_phase) * np.exp(-28.0 * t) * 0.48

    # Tight transient click so Frame-0 reads instantly on phone speakers
    click_raw = _fft_bandpass(rng.normal(0.0, 1.0, n), 1800.0, 7600.0)
    click = click_raw * np.exp(-280.0 * t) * 0.42
    tail = _fft_bandpass(rng.normal(0.0, 1.0, n), 140.0, 620.0) * np.exp(-24.0 * t) * 0.14

    mono = _soft_saturate(sub + punch + click + tail, drive=1.45)
    # Keep sub strictly mono-centered; widen upper transient subtly
    stereo = _stereo_haas(mono, delay_ms=0.22, high_hz=260.0, width=0.28)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.5))


def make_riser_snap(out_path: Path) -> None:
    """Swept air tension swell ending in a crisp mechanical transition snap."""
    dur = 0.26
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(91)

    snap_at = dur - 0.048
    rise_mask = np.clip(t / snap_at, 0.0, 1.0)
    fc = 260.0 * (18.0 ** rise_mask)
    swell_env = np.where(t < snap_at, (rise_mask ** 2.4) * (1.0 - 0.2 * np.maximum(0.0, (t - (snap_at - 0.01)) / 0.01)), np.exp(-160.0 * (t - snap_at)))
    swell = _swept_noise(n, rng, fc, q_oct=0.72, min_hz=200.0, max_hz=7200.0) * swell_env * 0.55

    tone_freq = 180.0 + 720.0 * (rise_mask ** 2.2)
    tone = np.sin(2.0 * np.pi * np.cumsum(tone_freq) / SR) * swell_env * 0.18

    st = np.maximum(0.0, t - snap_at)
    sg = (t >= snap_at).astype(np.float64)
    crack = _fft_bandpass(rng.normal(0.0, 1.0, n), 1600.0, 8200.0) * np.exp(-190.0 * st) * sg * 0.72
    body = _modal_ring(st, (1320.0, 2680.0, 410.0), (140.0, 220.0, 95.0), (0.48, 0.24, 0.34)) * sg

    mono = _soft_saturate(swell + tone + crack + body, drive=1.25)
    _write_wav(out_path, _normalize_dbfs(_stereo_haas(mono, delay_ms=0.25, high_hz=400.0, width=0.35), target_dbfs=-2.0))


def make_pop(out_path: Path) -> None:
    """Tactile close-up pop with fast onset transient and crisp resonant body."""
    dur = 0.11
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(14)

    freq = 195.0 + 490.0 * np.exp(-52.0 * t) - 180.0 * np.exp(-210.0 * t)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * (1.0 - np.exp(-500.0 * t)) * np.exp(-36.0 * t) * 0.78
    tick = _fft_bandpass(rng.normal(0.0, 1.0, n), 1400.0, 5200.0) * np.exp(-340.0 * t) * 0.32
    mono = _soft_saturate(body + tick, drive=1.18)
    _write_wav(out_path, _normalize_dbfs(_stereo(mono), target_dbfs=-3.5))


def make_tick(out_path: Path) -> None:
    """Crisp mechanical detent / watch-click for counters and receipt rows."""
    dur = 0.055
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(29)

    click = _fft_bandpass(rng.normal(0.0, 1.0, n), 2200.0, 8800.0) * np.exp(-290.0 * t) * 0.62
    ring = _modal_ring(t, (1760.0, 2920.0, 4240.0), (110.0, 165.0, 220.0), (0.38, 0.24, 0.14))
    wood = _modal_ring(t, (640.0,), (180.0,), (0.28,))
    mono = _soft_saturate(click + ring + wood, drive=1.15)
    _write_wav(out_path, _normalize_dbfs(_stereo(mono), target_dbfs=-5.0))


def make_stamp(out_path: Path) -> None:
    """Heavy rubber-ink / wood-desk stamp slam with tight ink slap."""
    dur = 0.19
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(9)

    thud_freq = 54.0 + 118.0 * np.exp(-34.0 * t)
    thud = np.sin(2.0 * np.pi * np.cumsum(thud_freq) / SR) * np.exp(-23.0 * t) * 0.85
    knock = _modal_ring(t, (195.0, 345.0, 520.0), (48.0, 72.0, 110.0), (0.38, 0.22, 0.12))
    slap = _fft_bandpass(rng.normal(0.0, 1.0, n), 950.0, 5800.0) * np.exp(-115.0 * t) * 0.42

    # Tiny settle double-contact micro-thump (+26ms)
    st = np.maximum(0.0, t - 0.026)
    sg = (t >= 0.026).astype(np.float64)
    settle = np.sin(2.0 * np.pi * 110.0 * st) * np.exp(-85.0 * st) * sg * 0.18

    mono = _soft_saturate(thud + knock + slap + settle, drive=1.35)
    _write_wav(out_path, _normalize_dbfs(_stereo_haas(mono, delay_ms=0.22, high_hz=320.0, width=0.25), target_dbfs=-1.5))


def make_cash(out_path: Path) -> None:
    """Crisp dual-chime vintage register bell with metallic striker transients."""
    dur = 0.34
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(64)

    def _bell(local_t: np.ndarray, f0: float, decay_scale: float) -> np.ndarray:
        modes = (f0, f0 * 2.003, f0 * 2.756, f0 * 4.07)
        decays = (11.5 * decay_scale, 18.0 * decay_scale, 28.0 * decay_scale, 46.0 * decay_scale)
        amps = (0.55, 0.26, 0.18, 0.10)
        return _modal_ring(local_t, modes, decays, amps)

    striker = _fft_bandpass(rng.normal(0.0, 1.0, n), 3200.0, 10500.0)
    left = _bell(t, 1318.51, 1.0) * 0.85 + striker * np.exp(-420.0 * t) * 0.22
    right = _bell(t, 1320.4, 1.0) * 0.85 + striker * np.exp(-420.0 * t) * 0.20

    delay2 = 0.056
    t2 = np.maximum(0.0, t - delay2)
    g2 = (t >= delay2).astype(np.float64)
    left += _bell(t2, 1975.53, 0.92) * g2 * 1.05 + striker * np.exp(-420.0 * t2) * g2 * 0.20
    right += _bell(t2, 1978.1, 0.92) * g2 * 1.05 + striker * np.exp(-420.0 * t2) * g2 * 0.22

    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-2.5))


def make_xray_scan(out_path: Path) -> None:
    """Clean cinematic cutaway reveal: precision sub-thump, glass air sweep, and harmonic lock ping."""
    dur = 0.42
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(108)

    u = t / dur
    sub_f = 58.0 + 52.0 * np.exp(-10.0 * t)
    sub = np.sin(2.0 * np.pi * np.cumsum(sub_f) / SR) * np.exp(-6.2 * t) * 0.56

    air_fc = 320.0 + 2400.0 * np.sin(np.pi * u) ** 1.1
    air_env = np.sin(np.pi * u) ** 1.15
    air = _swept_noise(n, rng, air_fc, q_oct=0.60, min_hz=260.0, max_hz=5600.0) * air_env * 0.34

    sweep_f = 240.0 + 820.0 * (u ** 0.9)
    sweep = np.sin(2.0 * np.pi * np.cumsum(sweep_f) / SR) * (np.sin(np.pi * u) ** 1.2) * 0.14

    ping_at = 0.155
    pt = np.maximum(0.0, t - ping_at)
    pg = (t >= ping_at).astype(np.float64)
    ping_l = _modal_ring(pt, (1174.66, 1760.0, 2637.0), (14.0, 20.0, 32.0), (0.34, 0.24, 0.14)) * pg
    ping_r = _modal_ring(pt, (1176.2, 1762.5, 2634.0), (14.0, 20.0, 32.0), (0.34, 0.24, 0.14)) * pg

    shimmer = _fft_bandpass(rng.normal(0.0, 1.0, n), 4200.0, 9600.0) * np.exp(-18.0 * pt) * pg * 0.08
    base = _stereo_haas(_soft_saturate(sub + air + sweep, drive=1.18), delay_ms=0.35, high_hz=320.0, width=0.45)
    stereo = base + np.stack([ping_l + shimmer, ping_r + shimmer * 0.9], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-2.5))


# ---------------------------------------------------------------------------
# New close-up @zackdfilms-style procedural foley assets
# ---------------------------------------------------------------------------

def make_card_tap(out_path: Path) -> None:
    """Sharp POS NFC dual-tone beep + rigid PVC plastic card tap thud."""
    dur = 0.30
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(201)

    mono = np.zeros(n, dtype=np.float64)

    # 1) Initial plastic card snap + hollow terminal body thud at t=0.0s
    tap_click = _fft_bandpass(rng.normal(0.0, 1.0, n), 1700.0, 7200.0) * np.exp(-360.0 * t) * 0.72
    plastic_knock = _modal_ring(t, (430.0, 980.0, 1520.0), (115.0, 180.0, 240.0), (0.48, 0.24, 0.12))
    case_thud = np.sin(2.0 * np.pi * np.cumsum(76.0 + 78.0 * np.exp(-70.0 * t)) / SR) * np.exp(-62.0 * t) * 0.56
    mono += tap_click + plastic_knock + case_thud

    # 2) Subtle plastic card micro-bounce (+22ms)
    b_t = np.maximum(0.0, t - 0.022)
    b_g = (t >= 0.022).astype(np.float64)
    bounce = _fft_bandpass(rng.normal(0.0, 1.0, n), 2000.0, 6800.0) * np.exp(-410.0 * b_t) * b_g * 0.24
    bounce += _modal_ring(b_t, (520.0, 1180.0), (140.0, 220.0), (0.16, 0.08)) * b_g
    mono += bounce

    # 3) Authentic POS terminal piezo NFC dual-tone approval beep (+58ms)
    beep = np.zeros(n, dtype=np.float64)
    notes = ((0.058, 0.054, 2093.0), (0.118, 0.105, 2637.0))
    for start_s, length_s, freq_hz in notes:
        i0 = int(round(start_s * SR))
        ln = int(round(length_s * SR))
        nt = np.arange(ln, dtype=np.float64) / SR
        # Slight piezo square-ish overtones smoothed through tiny-speaker bandpass
        tone = (
            0.78 * np.sin(2.0 * np.pi * freq_hz * nt)
            + 0.18 * np.sin(2.0 * np.pi * (freq_hz * 2.0) * nt)
            + 0.06 * np.sin(2.0 * np.pi * (freq_hz * 3.0) * nt)
        )
        att = np.minimum(1.0, nt / 0.0028)
        rel = np.minimum(1.0, (length_s - nt) / 0.009)
        env = att * rel * (0.85 + 0.15 * np.exp(-26.0 * nt))
        end = min(n, i0 + ln)
        beep[i0:end] += tone[: end - i0] * env[: end - i0]

    beep = _fft_bandpass(beep, 900.0, 6200.0, roll_oct=0.45) * 0.56
    mono = _soft_saturate(mono + beep, drive=1.22)
    stereo = _stereo_haas(mono, delay_ms=0.22, high_hz=380.0, width=0.28)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-2.0))


def make_printer_zip(out_path: Path) -> None:
    """Brisk thermal receipt paper feed zip + stop detent + crisp tear snap."""
    dur = 0.48
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(305)

    # 1) Rapid thermal printer stepper feed (0.00s .. 0.285s)
    feed_end = 0.285
    in_feed = (t < feed_end).astype(np.float64)
    fu = np.clip(t / feed_end, 0.0, 1.0)
    step_rate = 38.0 + 18.0 * np.sin(np.pi * fu)
    step_phase = 2.0 * np.pi * np.cumsum(step_rate) / SR
    step_am = 0.48 + 0.52 * (0.5 + 0.5 * np.sin(step_phase)) ** 2.2
    feed_env = in_feed * np.minimum(1.0, t / 0.012) * np.minimum(1.0, (feed_end - t) / 0.018)

    paper_fc = 1650.0 + 2800.0 * fu
    paper_zip = _swept_noise(n, rng, paper_fc, q_oct=0.72, min_hz=1200.0, max_hz=7500.0) * feed_env * step_am * 0.48

    motor_freq = 240.0 + 95.0 * fu + 22.0 * np.sin(step_phase)
    motor = np.sin(2.0 * np.pi * np.cumsum(motor_freq) / SR)
    motor = _fft_bandpass(motor + 0.35 * np.sin(2.0 * np.pi * np.cumsum(motor_freq * 2.0) / SR), 180.0, 1100.0)
    motor *= feed_env * (0.65 + 0.35 * step_am) * 0.22

    # 2) Tiny cutter/roller stop clunk at 0.290s
    stop_t = np.maximum(0.0, t - 0.290)
    stop_g = (t >= 0.290).astype(np.float64)
    stop_clunk = _modal_ring(stop_t, (310.0, 840.0, 1780.0), (130.0, 190.0, 260.0), (0.32, 0.16, 0.10)) * stop_g

    # 3) Crisp serrated blade receipt tear / rip snap (0.335s .. 0.450s)
    tear_start = 0.335
    tear_len = 0.115
    tt = np.maximum(0.0, t - tear_start)
    tg = ((t >= tear_start) & (t <= tear_start + tear_len)).astype(np.float64)
    tu = np.clip(tt / tear_len, 0.0, 1.0)

    # Ragged fiber-burst envelope simulating thermal paper teeth ripping across edge
    rip_raw = rng.normal(0.0, 1.0, n)
    rip_bursts = 0.35 + 0.65 * np.abs(np.sin(2.0 * np.pi * (95.0 * tu + 3.1 * np.sin(tu * 19.0))))
    rip_env = tg * ((1.0 - tu) ** 0.75) * np.minimum(1.0, tt / 0.003) * rip_bursts
    tear_hi = _fft_bandpass(rip_raw, 2500.0, 11500.0) * rip_env * 0.74
    tear_snap = _fft_bandpass(rng.normal(0.0, 1.0, n), 1400.0, 6400.0) * np.exp(-260.0 * tt) * (t >= tear_start) * 0.42
    # Final crisp whip snap near end of rip (+62ms after tear start)
    whip_t = np.maximum(0.0, t - (tear_start + 0.062))
    whip_g = (t >= tear_start + 0.062).astype(np.float64)
    whip = _fft_bandpass(rng.normal(0.0, 1.0, n), 3200.0, 10800.0) * np.exp(-210.0 * whip_t) * whip_g * 0.38

    mono = _soft_saturate(paper_zip + motor + stop_clunk + tear_hi + tear_snap + whip, drive=1.22)
    # Slight stereo sweep mimicking paper pulled upward-right across blade
    pan = np.where(t < tear_start, 0.48, np.clip(0.45 + 0.18 * tu, 0.45, 0.63))
    stereo = np.stack([mono * np.sqrt(1.0 - pan) * 1.414, mono * np.sqrt(pan) * 1.414], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-2.5))


def make_coin_clink(out_path: Path) -> None:
    """Crisp metallic stamped-coin drop & brass scale pan clink with realistic bounces."""
    dur = 0.54
    n = int(SR * dur)
    rng = np.random.default_rng(409)

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    def _coin_strike(length_s: float, f0_coin: float, f0_pan: float, gain: float, bright: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
        ln = int(round(length_s * SR))
        lt = np.arange(ln, dtype=np.float64) / SR
        # Stamped copper-nickel disc modes
        coin_ratios = (1.0, 1.56, 2.09, 2.71, 3.44, 4.18)
        coin_decays = (13.0, 17.5, 22.0, 31.0, 44.0, 62.0)
        coin_amps = (0.42, 0.28, 0.22, 0.16, 0.10, 0.06)
        c_l = _modal_ring(lt, [f0_coin * r for r in coin_ratios], coin_decays, coin_amps, detune_ratio=1.0)
        c_r = _modal_ring(lt, [f0_coin * r for r in coin_ratios], coin_decays, coin_amps, detune_ratio=1.00055)

        # Slightly warmer brass balance pan ring underneath
        pan_ratios = (1.0, 1.49, 2.13, 2.86)
        pan_decays = (10.0, 14.5, 22.0, 34.0)
        pan_amps = (0.28, 0.18, 0.11, 0.06)
        p_l = _modal_ring(lt, [f0_pan * r for r in pan_ratios], pan_decays, pan_amps, detune_ratio=1.0)
        p_r = _modal_ring(lt, [f0_pan * r for r in pan_ratios], pan_decays, pan_amps, detune_ratio=0.99945)

        # Crisp metallic strike click transient
        trans = _fft_bandpass(rng.normal(0.0, 1.0, ln), 3800.0, 12800.0) * np.exp(-520.0 * lt) * 0.45 * bright
        return (c_l + p_l + trans) * gain, (c_r + p_r + trans * 0.92) * gain

    hits = (
        (0.000, 0.44, 2480.0, 1690.0, 1.00, 1.00),  # Primary coin impact
        (0.088, 0.36, 2595.0, 1720.0, 0.62, 0.85),  # Bounce on brass pan
        (0.146, 0.28, 2510.0, 1685.0, 0.34, 0.70),  # Quick wobble clink
        (0.190, 0.20, 2660.0, 1750.0, 0.18, 0.55),  # Settle micro-tick
    )
    for start_s, length_s, fc, fp, g, br in hits:
        hl, hr = _coin_strike(length_s, fc, fp, g, br)
        _place(left, hl, start_s)
        _place(right, hr, start_s)

    stereo = np.stack([_soft_saturate(left, 1.16), _soft_saturate(right, 1.16)], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-2.0))


def make_vault_latch(out_path: Path) -> None:
    """Heavy steel bolt slide + solid deadbolt seat + brass tumbler lock click."""
    dur = 0.56
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(512)

    mono = np.zeros(n, dtype=np.float64)

    # 1) Brushed-steel bolt slide scrape (0.000s .. 0.195s)
    slide_end = 0.195
    su = np.clip(t / slide_end, 0.0, 1.0)
    s_env = (t < slide_end).astype(np.float64) * np.minimum(1.0, t / 0.015) * np.minimum(1.0, (slide_end - t) / 0.012)
    stick_slip = 0.68 + 0.32 * np.sin(2.0 * np.pi * (28.0 * su + 0.8 * np.sin(su * 13.0)))
    scrape_fc = 390.0 + 540.0 * np.sin(np.pi * su * 0.85)
    scrape = _swept_noise(n, rng, scrape_fc, q_oct=0.68, min_hz=260.0, max_hz=1800.0) * s_env * stick_slip * 0.44
    sheen = _fft_bandpass(rng.normal(0.0, 1.0, n), 2100.0, 4800.0) * s_env * stick_slip * 0.14
    rumble = _fft_bandpass(rng.normal(0.0, 1.0, n), 85.0, 230.0) * s_env * 0.24
    mono += scrape + sheen + rumble

    # 2) Heavy steel bolt seat slam at 0.200s
    bt = np.maximum(0.0, t - 0.200)
    bg = (t >= 0.200).astype(np.float64)
    bolt_sub = np.sin(2.0 * np.pi * np.cumsum(46.0 + 72.0 * np.exp(-42.0 * bt)) / SR) * np.exp(-20.0 * bt) * bg * 0.90
    steel_ring = _modal_ring(bt, (340.0, 715.0, 1185.0, 1890.0), (26.0, 34.0, 48.0, 72.0), (0.34, 0.24, 0.16, 0.10)) * bg
    bolt_impact = _fft_bandpass(rng.normal(0.0, 1.0, n), 650.0, 4200.0) * np.exp(-150.0 * bt) * bg * 0.48
    mono += bolt_sub + steel_ring + bolt_impact

    # 3) Two-stage crisp brass tumbler lock clicks (+0.312s and +0.382s)
    for click_at, base_f, gain in ((0.312, 1850.0, 0.56), (0.382, 2140.0, 0.72)):
        ct = np.maximum(0.0, t - click_at)
        cg = (t >= click_at).astype(np.float64)
        brass = _modal_ring(
            ct,
            (base_f, base_f * 1.66, base_f * 2.52, 520.0),
            (62.0, 95.0, 138.0, 110.0),
            (0.42, 0.28, 0.16, 0.22),
        ) * cg
        pin_snap = _fft_bandpass(rng.normal(0.0, 1.0, n), 2400.0, 9800.0) * np.exp(-380.0 * ct) * cg * 0.58
        mono += (brass + pin_snap) * gain

    mono = _soft_saturate(mono, drive=1.32)
    stereo = _stereo_haas(mono, delay_ms=0.28, high_hz=300.0, width=0.34)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.8))


def make_tension_drone(out_path: Path) -> None:
    """Clean seamless subtle low-end sub-pulse + dark room-tone accent (1.80s exact loop)."""
    dur = 1.80
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(707)

    # Exact integer cycles in 1.80s guarantee zero-click seamless looping!
    # 81 / 1.8 = 45.000 Hz, 82 / 1.8 = 45.556 Hz -> 1 smooth organic pulse per loop
    f1 = 81.0 / dur   # 45.0 Hz fundamental
    f2 = 82.0 / dur   # 45.556 Hz subtle beat pair
    f_fifth = 121.0 / dur  # 67.222 Hz dark fifth murmur
    f_oct = 162.0 / dur    # 90.0 Hz phone-speaker harmonic warmth

    pulse_lfo = 0.72 + 0.28 * np.sin(2.0 * np.pi * (1.0 / dur) * t - np.pi * 0.5)
    sub = (
        0.58 * np.sin(2.0 * np.pi * f1 * t)
        + 0.24 * np.sin(2.0 * np.pi * f2 * t)
        + 0.14 * np.sin(2.0 * np.pi * f_oct * t)
        + 0.10 * np.sin(2.0 * np.pi * f_fifth * t)
    ) * pulse_lfo

    # Circularly band-limited dark room tone (exact periodic rFFT -> zero seam click)
    def _periodic_room_air(seed_rng: np.random.Generator) -> np.ndarray:
        raw = seed_rng.normal(0.0, 1.0, n)
        filt = _fft_bandpass(raw, 110.0, 380.0, roll_oct=0.55)
        rms = float(np.sqrt(np.mean(filt * filt)) + 1e-9)
        return (filt / rms) * 0.085 * (0.85 + 0.15 * pulse_lfo)

    air_l = _periodic_room_air(rng)
    air_r = _periodic_room_air(rng)

    left = _soft_saturate(sub + air_l, drive=1.10)
    right = _soft_saturate(sub + air_r, drive=1.10)
    # Seamless=True skips edge fades so loop wraps continuously with zero dip
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-9.5, seamless=True))


# ---------------------------------------------------------------------------
# Background music beds (CC0 Freesound download with procedural offline fallback)
# ---------------------------------------------------------------------------

def _write_rhythmic_bed(
    out_path: Path,
    *,
    bass_hz: float,
    fifth_hz: float,
    bpm: float,
    gain: float = 0.16,
) -> None:
    """Catchy 4-bar minor chord progression + synth pluck arpeggio + tight pocket groove."""
    beat_s = 60.0 / max(112.0, bpm)
    beats = 16  # Clean 4-bar loop (4/4 time)
    dur = beats * beat_s
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(int(bass_hz * 10) + 7)

    # 4-bar minor progression ratios: i -> VI -> III -> VII (e.g., Am - F - C - G)
    bar_ratios = (1.0, 0.7937, 1.1892, 0.8909)
    bar_idx = np.minimum(3, np.floor(t / (4.0 * beat_s)).astype(int))
    root_freq = bass_hz * np.array([bar_ratios[i] for i in bar_idx])
    fifth_freq = fifth_hz * np.array([bar_ratios[i] for i in bar_idx])

    beat_phase = t % beat_s
    eighth_phase = t % (beat_s * 0.5)
    sixteenth_idx = np.floor(t / (beat_s * 0.25)).astype(int)
    sixteenth_phase = t % (beat_s * 0.25)

    sub_phase = 2.0 * np.pi * np.cumsum(root_freq) / SR
    sub_bass = np.sin(sub_phase) * np.exp(-6.5 * beat_phase) * 0.52

    arp_mults = np.array([2.0, 3.0, 4.0, 3.0, 2.5, 4.0, 3.0, 2.0])
    arp_step = arp_mults[sixteenth_idx % len(arp_mults)]
    arp_freq = root_freq * arp_step
    arp_phase = 2.0 * np.pi * np.cumsum(arp_freq) / SR
    pluck_wave = (
        0.65 * np.sin(arp_phase)
        + 0.25 * np.sin(2.0 * arp_phase)
        + 0.10 * np.sin(3.0 * arp_phase)
    )
    pluck_env = np.exp(-22.0 * sixteenth_phase) * (0.55 + 0.45 * ((sixteenth_idx % 2) == 0))
    pluck = pluck_wave * pluck_env * 0.36

    beat_num = np.floor(t / beat_s).astype(int) % 4
    kick_gate = ((beat_num == 0) | (beat_num == 2)).astype(np.float64)
    kick = (
        np.sin(2.0 * np.pi * (52.0 + 68.0 * np.exp(-48.0 * beat_phase)) * t)
        * np.exp(-34.0 * beat_phase)
        * kick_gate
        * 0.58
    )

    noise = rng.normal(0, 1, n)
    snare_gate = ((beat_num == 1) | (beat_num == 3)).astype(np.float64)
    clap = np.convolve(noise, np.array([1.0, -0.6, 0.2]), mode="same") * np.exp(-42.0 * beat_phase) * snare_gate * 0.24
    hat = np.convolve(noise, np.array([1.0, -0.92]), mode="same") * np.exp(-85.0 * eighth_phase) * 0.12

    pad_phase = 2.0 * np.pi * np.cumsum(fifth_freq * 2.0) / SR
    pad = np.sin(pad_phase) * 0.12

    fade_len = int(0.015 * SR)
    fade = np.ones(n, dtype=np.float64)
    fade[:fade_len] = np.linspace(0.0, 1.0, fade_len)
    fade[-fade_len:] = np.linspace(1.0, 0.0, fade_len)

    wave = (sub_bass + pluck + kick + clap + hat + pad) * fade * gain
    _write_wav(out_path, _normalize_dbfs(_stereo(wave), target_dbfs=-3.0, seamless=True))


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


SFX_BUILDERS = {
    "whoosh.wav": make_whoosh,
    "hook_hit.wav": make_hook_hit,
    "riser_snap.wav": make_riser_snap,
    "pop.wav": make_pop,
    "tick.wav": make_tick,
    "stamp.wav": make_stamp,
    "cash.wav": make_cash,
    "xray_scan.wav": make_xray_scan,
    # Close-up @zackdfilms foley assets
    "card_tap.wav": make_card_tap,
    "printer_zip.wav": make_printer_zip,
    "coin_clink.wav": make_coin_clink,
    "vault_latch.wav": make_vault_latch,
    "tension_drone.wav": make_tension_drone,
}

MUSIC_BUILDERS = {
    "ambient_bed.wav": make_ambient_bed,
    "ambient_warm.wav": make_ambient_warm,
    "ambient_pulse.wav": make_ambient_pulse,
    "ambient_deep.wav": make_ambient_deep,
}


def ensure_audio_assets(sfx_dir: Path, *, force: bool = False, sfx_only: bool = False) -> None:
    """Create/download CC0 audio files if missing (or overwrite when force=True)."""
    sfx_dir.mkdir(parents=True, exist_ok=True)
    builders = SFX_BUILDERS if sfx_only else {**SFX_BUILDERS, **MUSIC_BUILDERS}
    for filename, fn in builders.items():
        target = sfx_dir / filename
        if force or not target.exists():
            fn(target)
            print(f"[audio-assets] Generated {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Download CC0 music beds & generate procedural foley SFX")
    parser.add_argument("--force", action="store_true", help="Regenerate/redownload existing WAV files")
    parser.add_argument("--sfx-only", action="store_true", help="Only generate procedural SFX WAVs (skip ambient beds)")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    ensure_audio_assets(root / "assets" / "sfx", force=args.force, sfx_only=args.sfx_only)
