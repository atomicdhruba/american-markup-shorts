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


def _circular_crossfade_loop(stereo: np.ndarray, xfade_s: float = 0.45) -> np.ndarray:
    """Fold tail into head with equal-power sine/cosine crossfade for a click-free loop."""
    n = stereo.shape[0]
    xf = min(n // 6, max(16, int(round(SR * xfade_s))))
    body_len = n - xf
    if body_len <= xf:
        return stereo
    theta = np.linspace(0.0, np.pi * 0.5, xf)[:, None]
    fade_in = np.sin(theta)
    fade_out = np.cos(theta)
    looped = stereo[:body_len].copy()
    looped[:xf] = stereo[:xf] * fade_in + stereo[body_len:] * fade_out
    return looped


def _normalize_dbfs(data: np.ndarray, target_dbfs: float = -1.8, *, remove_dc: bool = True, seamless: bool = False) -> np.ndarray:
    """Remove DC offset (post-fade via gentle 22 Hz HPF), apply edge fades, and peak-normalize."""
    out = data.astype(np.float64)
    if out.ndim == 1:
        out = np.stack([out, out], axis=1)
    if remove_dc:
        out = out - np.mean(out, axis=0, keepdims=True)
    if not seamless:
        out = _apply_edge_fades(out, fade_in_ms=1.5, fade_out_ms=6.5)
        if remove_dc:
            # Zero-phase sub-audible highpass kills residual asymmetric-fade DC while preserving sub punch
            for ch in range(out.shape[1]):
                out[:, ch] = _fft_highpass(out[:, ch], 22.0, roll_oct=0.45)
            out = out - np.mean(out, axis=0, keepdims=True)
            out = _apply_edge_fades(out, fade_in_ms=0.6, fade_out_ms=2.0)
    elif remove_dc:
        out = out - np.mean(out, axis=0, keepdims=True)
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
    """Crisp warm cinema sub-air whip-pan sweep with velvet mid-body and L-to-R doppler."""
    dur = 0.30
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(42)

    u = t / dur
    env = (np.sin(np.pi * u) ** 1.45) * (0.62 + 0.38 * np.exp(-((u - 0.56) / 0.21) ** 2))

    # Warm sub-chest air momentum (65 -> 168 -> 58 Hz)
    sub_fc = 65.0 + 103.0 * (np.sin(np.pi * u) ** 1.35)
    sub_air = _swept_noise(n, rng, sub_fc, q_oct=0.85, n_bands=6, min_hz=52.0, max_hz=260.0) * env * 0.62
    sub_body = np.sin(2.0 * np.pi * np.cumsum(54.0 + 64.0 * np.sin(np.pi * u) ** 1.6) / SR) * (env ** 1.3) * 0.28

    # Velvet low-mid + mid resonant whoosh (no harsh thin white hiss)
    mid_fc = 190.0 + 820.0 * (np.sin(np.pi * u) ** 1.3)
    mid_air = _swept_noise(n, rng, mid_fc, q_oct=0.78, n_bands=8, min_hz=150.0, max_hz=1600.0) * env * 0.58

    # Silk upper-air edge + crisp luminous beam shimmer glinting near wipe peak
    air_fc = 920.0 + 2750.0 * (np.sin(np.pi * u) ** 1.65)
    silk = (
        _fft_lowpass(
            _swept_noise(n, rng, air_fc, q_oct=0.68, n_bands=8, min_hz=680.0, max_hz=5200.0),
            6200.0,
            roll_oct=0.55,
        )
        * (env ** 1.45)
        * 0.28
    )
    glint_env = np.exp(-((u - 0.48) / 0.16) ** 2)
    beam_glint = (
        0.55 * np.sin(2.0 * np.pi * np.cumsum(1480.0 + 920.0 * np.sin(np.pi * u)) / SR)
        + 0.45 * np.sin(2.0 * np.pi * np.cumsum(2220.0 + 1380.0 * np.sin(np.pi * u)) / SR)
    ) * glint_env * 0.045

    mono = _soft_saturate(sub_air + sub_body + mid_air + silk + beam_glint, drive=1.35)
    # Keep sub mono-centered; sweep mid/upper L -> R across whip-pan
    low = _fft_lowpass(mono, 210.0)
    hi = mono - low
    pan = np.linspace(0.30, 0.70, n)
    left = low + hi * np.sqrt(1.0 - pan) * 1.414
    right = low + hi * np.sqrt(pan) * 1.414
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-1.8))


def make_hook_hit(out_path: Path) -> None:
    """Zack D briefcase-slam / Frame-0 cinema impact: 85->42Hz sub thump + crisp leather/paper transient."""
    dur = 0.28
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(77)

    # Tight weighted 85 -> 42 Hz sub drop
    sub_freq = 42.0 + 43.0 * np.exp(-26.0 * t)
    sub_phase = 2.0 * np.pi * np.cumsum(sub_freq) / SR
    sub = np.sin(sub_phase) * (1.0 - np.exp(-750.0 * t)) * np.exp(-12.2 * t) * 0.92

    # Warm second-harmonic chest punch so sub reads solidly on phone speakers
    punch_freq = 84.0 + 86.0 * np.exp(-36.0 * t)
    punch = np.sin(2.0 * np.pi * np.cumsum(punch_freq) / SR) * np.exp(-22.0 * t) * 0.42

    # Leather briefcase slap & hardwood body cavity
    leather_modes = _modal_ring(t, (128.0, 218.0, 368.0, 590.0), (26.0, 38.0, 62.0, 96.0), (0.36, 0.26, 0.16, 0.09))
    leather_slap = _fft_bandpass(rng.normal(0.0, 1.0, n), 240.0, 1450.0) * np.exp(-62.0 * t) * 0.36

    # Crisp paper/clasp transient snap at Frame 0
    paper_snap = _fft_bandpass(rng.normal(0.0, 1.0, n), 1650.0, 6800.0) * np.exp(-230.0 * t) * 0.46
    clasp_tick = _modal_ring(t, (1480.0, 2640.0), (140.0, 220.0), (0.14, 0.08))
    tail = _fft_bandpass(rng.normal(0.0, 1.0, n), 95.0, 420.0) * np.exp(-19.0 * t) * 0.16

    mono = _soft_saturate(sub + punch + leather_modes + leather_slap + paper_snap + clasp_tick + tail, drive=1.48)
    stereo = _stereo_haas(mono, delay_ms=0.22, high_hz=230.0, width=0.28)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.5))


def make_riser_snap(out_path: Path) -> None:
    """Warm cinema sub-air tension swell ending in a crisp mechanical transition snap."""
    dur = 0.28
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(91)

    snap_at = dur - 0.052
    rise_mask = np.clip(t / snap_at, 0.0, 1.0)
    fc = 165.0 * (16.5 ** rise_mask)
    swell_env = np.where(
        t < snap_at,
        (rise_mask ** 2.15) * (1.0 - 0.18 * np.maximum(0.0, (t - (snap_at - 0.01)) / 0.01)),
        np.exp(-150.0 * (t - snap_at)),
    )
    swell = _swept_noise(n, rng, fc, q_oct=0.76, min_hz=140.0, max_hz=5600.0) * swell_env * 0.60

    tone_freq = 112.0 + 310.0 * (rise_mask ** 2.2)
    tone = (
        np.sin(2.0 * np.pi * np.cumsum(tone_freq) / SR)
        + 0.30 * np.sin(2.0 * np.pi * np.cumsum(tone_freq * 2.0) / SR)
    ) * swell_env * 0.20

    st = np.maximum(0.0, t - snap_at)
    sg = (t >= snap_at).astype(np.float64)
    snap_sub = np.sin(2.0 * np.pi * np.cumsum(44.0 + 42.0 * np.exp(-52.0 * st)) / SR) * np.exp(-38.0 * st) * sg * 0.44
    crack = _fft_bandpass(rng.normal(0.0, 1.0, n), 1400.0, 7200.0) * np.exp(-185.0 * st) * sg * 0.72
    body = _modal_ring(st, (1180.0, 2420.0, 360.0), (130.0, 210.0, 88.0), (0.42, 0.22, 0.32)) * sg

    mono = _soft_saturate(swell + tone + snap_sub + crack + body, drive=1.28)
    _write_wav(out_path, _normalize_dbfs(_stereo_haas(mono, delay_ms=0.25, high_hz=360.0, width=0.34), target_dbfs=-1.8))


def make_pop(out_path: Path) -> None:
    """Warm tactile close-up pop with fast organic click and crisp resonant body."""
    dur = 0.12
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(14)

    freq = 175.0 + 445.0 * np.exp(-56.0 * t) - 135.0 * np.exp(-215.0 * t)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    body = (np.sin(phase) + 0.18 * np.sin(2.0 * phase)) * (1.0 - np.exp(-560.0 * t)) * np.exp(-34.0 * t) * 0.80
    tick = _fft_bandpass(rng.normal(0.0, 1.0, n), 1300.0, 4800.0) * np.exp(-320.0 * t) * 0.28
    mono = _soft_saturate(body + tick, drive=1.22)
    _write_wav(out_path, _normalize_dbfs(_stereo(mono), target_dbfs=-2.0))


def make_tick(out_path: Path) -> None:
    """Precision mechanical watch-detent click for counters and receipt rows."""
    dur = 0.06
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(29)

    click = _fft_bandpass(rng.normal(0.0, 1.0, n), 2000.0, 7800.0) * np.exp(-285.0 * t) * 0.60
    ring = _modal_ring(t, (1620.0, 2740.0, 3980.0), (115.0, 175.0, 240.0), (0.36, 0.22, 0.12))
    wood = _modal_ring(t, (560.0, 920.0), (165.0, 220.0), (0.30, 0.14))
    mono = _soft_saturate(click + ring + wood, drive=1.18)
    _write_wav(out_path, _normalize_dbfs(_stereo(mono), target_dbfs=-2.0))


def make_stamp(out_path: Path) -> None:
    """Heavy permit-stamp impact: 85->42Hz tight sub thump + crisp leather/paper transient."""
    dur = 0.22
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(9)

    thud_freq = 42.0 + 43.0 * np.exp(-32.0 * t)
    thud = np.sin(2.0 * np.pi * np.cumsum(thud_freq) / SR) * (1.0 - np.exp(-700.0 * t)) * np.exp(-18.5 * t) * 0.90
    punch = np.sin(2.0 * np.pi * np.cumsum(84.0 + 86.0 * np.exp(-44.0 * t)) / SR) * np.exp(-28.0 * t) * 0.36

    # Dense wooden desk knock + pad compression
    knock = _modal_ring(t, (148.0, 268.0, 442.0, 680.0), (36.0, 56.0, 86.0, 130.0), (0.40, 0.26, 0.16, 0.08))
    paper_slap = _fft_bandpass(rng.normal(0.0, 1.0, n), 850.0, 5400.0) * np.exp(-125.0 * t) * 0.48
    leather_body = _fft_bandpass(rng.normal(0.0, 1.0, n), 220.0, 1100.0) * np.exp(-70.0 * t) * 0.28

    # Subtle rubber-ink double contact / suction lift (+24ms)
    st = np.maximum(0.0, t - 0.024)
    sg = (t >= 0.024).astype(np.float64)
    settle = (
        np.sin(2.0 * np.pi * 92.0 * st) * np.exp(-72.0 * st) * 0.22
        + _fft_bandpass(rng.normal(0.0, 1.0, n), 1800.0, 6200.0) * np.exp(-260.0 * st) * 0.12
    ) * sg

    mono = _soft_saturate(thud + punch + knock + paper_slap + leather_body + settle, drive=1.42)
    _write_wav(out_path, _normalize_dbfs(_stereo_haas(mono, delay_ms=0.22, high_hz=280.0, width=0.25), target_dbfs=-1.5))


def make_cash(out_path: Path) -> None:
    """Authentic multi-snap crisp banknote riffle + metallic register drawer slide."""
    dur = 0.50
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(64)

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    # 1) Metallic cash-drawer rail slide (0.00 -> 0.235s) + steel stop bump
    slide_end = 0.235
    su = np.clip(t / slide_end, 0.0, 1.0)
    s_env = (t < slide_end).astype(np.float64) * np.minimum(1.0, t / 0.015) * np.minimum(1.0, (slide_end - t) / 0.016)
    rail_fc = 260.0 + 480.0 * np.sin(np.pi * su * 0.9)
    rail_scrape = _swept_noise(n, rng, rail_fc, q_oct=0.68, min_hz=180.0, max_hz=1400.0) * s_env * 0.30
    bearing_shimmer = _fft_bandpass(rng.normal(0.0, 1.0, n), 2400.0, 6400.0) * s_env * (0.65 + 0.35 * np.sin(2.0 * np.pi * 42.0 * su)) * 0.14
    drawer_mono = rail_scrape + bearing_shimmer

    stop_t = np.maximum(0.0, t - 0.232)
    stop_g = (t >= 0.232).astype(np.float64)
    drawer_mono += (
        np.sin(2.0 * np.pi * np.cumsum(54.0 + 52.0 * np.exp(-52.0 * stop_t)) / SR) * np.exp(-36.0 * stop_t) * 0.36
        + _modal_ring(stop_t, (420.0, 960.0, 1840.0), (54.0, 82.0, 128.0), (0.24, 0.14, 0.08))
    ) * stop_g
    left += drawer_mono * 0.95
    right += drawer_mono * 0.95

    # 2) Multi-snap crisp cotton-linen banknote riffle (7 rapid accelerating snaps)
    snap_times = (0.055, 0.102, 0.146, 0.186, 0.223, 0.258, 0.296)
    for idx, st_s in enumerate(snap_times):
        ln = int(round(0.048 * SR))
        lt = np.arange(ln, dtype=np.float64) / SR
        snap_env = np.minimum(1.0, lt / 0.0014) * np.exp(-(135.0 + idx * 6.0) * lt)
        # Crisp cotton-paper snap crack + lower linen flap body
        hi = _fft_bandpass(rng.normal(0.0, 1.0, ln), 1950.0 + idx * 140.0, 8600.0) * snap_env * 0.88
        flap = _fft_bandpass(rng.normal(0.0, 1.0, ln), 280.0, 1150.0) * np.minimum(1.0, lt / 0.002) * np.exp(-82.0 * lt) * 0.38
        bill_clip = (hi + flap) * (0.76 + 0.055 * idx)
        pan = 0.38 + 0.24 * ((idx % 2) * 0.7 + idx / len(snap_times) * 0.3)
        _place(left, bill_clip * np.sqrt(1.0 - pan) * 1.414, st_s)
        _place(right, bill_clip * np.sqrt(pan) * 1.414, st_s)

    # 3) Subtle crisp register latch ping (+0.305s) so it reads unmistakably as money/cash
    pt = np.maximum(0.0, t - 0.305)
    pg = (t >= 0.305).astype(np.float64)
    ping_l = _modal_ring(pt, (1760.0, 3524.0, 4852.0), (14.0, 26.0, 44.0), (0.30, 0.14, 0.07)) * pg
    ping_r = _modal_ring(pt, (1762.8, 3520.0, 4860.0), (14.0, 26.0, 44.0), (0.30, 0.14, 0.07)) * pg
    left += ping_l
    right += ping_r

    stereo = np.stack([_soft_saturate(left, 1.28), _soft_saturate(right, 1.28)], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.8))


def make_xray_scan(out_path: Path) -> None:
    """Clean cinematic cutaway reveal: precision sub-thump, glass air sweep, and harmonic lock ping."""
    dur = 0.44
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(108)

    u = t / dur
    sub_f = 44.0 + 44.0 * np.exp(-12.0 * t)
    sub = np.sin(2.0 * np.pi * np.cumsum(sub_f) / SR) * np.exp(-6.5 * t) * 0.62

    air_fc = 260.0 + 2250.0 * np.sin(np.pi * u) ** 1.15
    air_env = np.sin(np.pi * u) ** 1.2
    air = _swept_noise(n, rng, air_fc, q_oct=0.62, min_hz=220.0, max_hz=5200.0) * air_env * 0.36

    sweep_f = 220.0 + 760.0 * (u ** 0.92)
    sweep = np.sin(2.0 * np.pi * np.cumsum(sweep_f) / SR) * (np.sin(np.pi * u) ** 1.25) * 0.15

    ping_at = 0.155
    pt = np.maximum(0.0, t - ping_at)
    pg = (t >= ping_at).astype(np.float64)
    ping_l = _modal_ring(pt, (1174.66, 1760.0, 2637.0), (14.0, 20.0, 32.0), (0.34, 0.24, 0.14)) * pg
    ping_r = _modal_ring(pt, (1176.2, 1762.5, 2634.0), (14.0, 20.0, 32.0), (0.34, 0.24, 0.14)) * pg

    shimmer = _fft_bandpass(rng.normal(0.0, 1.0, n), 3800.0, 8800.0) * np.exp(-18.0 * pt) * pg * 0.08
    base = _stereo_haas(_soft_saturate(sub + air + sweep, drive=1.22), delay_ms=0.35, high_hz=290.0, width=0.45)
    stereo = base + np.stack([ping_l + shimmer, ping_r + shimmer * 0.9], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.8))


# ---------------------------------------------------------------------------
# Close-up @zackdfilms-style procedural foley assets
# ---------------------------------------------------------------------------

def make_card_tap(out_path: Path) -> None:
    """Real NFC Square-terminal dual-tone approval chirp + matte plastic card tap."""
    dur = 0.32
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(201)

    mono = np.zeros(n, dtype=np.float64)

    # 1) Matte PVC card tap on composite glass reader at t=0.0s
    tap_click = _fft_bandpass(rng.normal(0.0, 1.0, n), 1450.0, 5800.0) * np.exp(-340.0 * t) * 0.68
    plastic_knock = _modal_ring(t, (340.0, 780.0, 1340.0), (110.0, 175.0, 240.0), (0.52, 0.26, 0.14))
    case_thud = np.sin(2.0 * np.pi * np.cumsum(62.0 + 68.0 * np.exp(-68.0 * t)) / SR) * np.exp(-58.0 * t) * 0.62
    mono += tap_click + plastic_knock + case_thud

    # 2) Subtle matte plastic card micro-bounce (+20ms)
    b_t = np.maximum(0.0, t - 0.020)
    b_g = (t >= 0.020).astype(np.float64)
    bounce = _fft_bandpass(rng.normal(0.0, 1.0, n), 1800.0, 5600.0) * np.exp(-390.0 * b_t) * b_g * 0.24
    bounce += _modal_ring(b_t, (460.0, 1020.0), (145.0, 220.0), (0.18, 0.09)) * b_g
    mono += bounce

    # 3) Clean Square / Apple-Pay NFC dual-tone chirp (+54ms: F6 -> C7, warm rounded bell-piezo)
    beep = np.zeros(n, dtype=np.float64)
    notes = ((0.054, 0.062, 1396.91), (0.120, 0.128, 2093.00))
    for start_s, length_s, freq_hz in notes:
        i0 = int(round(start_s * SR))
        ln = int(round(length_s * SR))
        nt = np.arange(ln, dtype=np.float64) / SR
        tone = (
            0.84 * np.sin(2.0 * np.pi * freq_hz * nt)
            + 0.14 * np.sin(2.0 * np.pi * (freq_hz * 2.0) * nt) * np.exp(-16.0 * nt)
            + 0.03 * np.sin(2.0 * np.pi * (freq_hz * 3.0) * nt) * np.exp(-28.0 * nt)
        )
        att = np.minimum(1.0, nt / 0.004)
        rel = np.minimum(1.0, (length_s - nt) / 0.018)
        env = att * rel * (0.78 + 0.22 * np.exp(-16.0 * nt))
        end = min(n, i0 + ln)
        beep[i0:end] += tone[: end - i0] * env[: end - i0]

    beep = _fft_bandpass(beep, 820.0, 5200.0, roll_oct=0.45) * 0.62
    mono = _soft_saturate(mono + beep, drive=1.22)
    stereo = _stereo_haas(mono, delay_ms=0.22, high_hz=360.0, width=0.28)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.8))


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
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.8))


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
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-2.0, seamless=True))


def make_pen_scratch(out_path: Path) -> None:
    """Rhythmic dry felt/ballpoint paper strokes moving left-to-right across a ledger."""
    dur = 0.48
    n = int(SR * dur)
    rng = np.random.default_rng(811)

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    strokes = (
        (0.008, 0.098, 2500.0, 0.34, 0.46, 0.90),  # Short word stroke
        (0.128, 0.082, 2900.0, 0.40, 0.52, 0.78),  # Quick check / cross-stroke
        (0.236, 0.104, 2350.0, 0.45, 0.58, 0.96),  # Digit / note stroke
        (0.362, 0.096, 2750.0, 0.44, 0.64, 1.00),  # Brisk underline flourish
    )
    for start_s, length_s, base_fc, pan_0, pan_1, gain in strokes:
        ln = int(round(length_s * SR))
        lt = np.arange(ln, dtype=np.float64) / SR
        lu = lt / max(1e-6, length_s)
        # Paper tooth micro-texture modulating nib friction
        grain = 0.52 + 0.48 * np.abs(np.sin(2.0 * np.pi * (46.0 * lu + 1.9 * np.sin(lu * 11.0))))
        env = np.sin(np.pi * lu) ** 0.72 * grain
        fc_curve = base_fc * (0.86 + 0.34 * np.sin(np.pi * lu * 1.1))
        scrape = _swept_noise(ln, rng, fc_curve, q_oct=0.80, n_bands=7, min_hz=1450.0, max_hz=7600.0) * env * 0.68
        nib_body = _fft_bandpass(rng.normal(0.0, 1.0, ln), 360.0, 1280.0) * env * 0.24
        # Tiny initial ballpoint touch-down click on the paper
        touch = _fft_bandpass(rng.normal(0.0, 1.0, ln), 2200.0, 6800.0) * np.exp(-420.0 * lt) * 0.22
        clip = (scrape + nib_body + touch) * gain
        pan = np.linspace(pan_0, pan_1, ln)
        _place(left, clip * np.sqrt(1.0 - pan) * 1.414, start_s)
        _place(right, clip * np.sqrt(pan) * 1.414, start_s)

    stereo = np.stack([_soft_saturate(left, 1.24), _soft_saturate(right, 1.24)], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-2.0))


def make_slam_thud(out_path: Path) -> None:
    """Heavy conference-table slam impact + hollow wood resonance + desk rattle."""
    dur = 0.36
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(923)

    # Heavy low slab impact (92 -> 38 Hz)
    sub_f = 38.0 + 54.0 * np.exp(-24.0 * t)
    sub = np.sin(2.0 * np.pi * np.cumsum(sub_f) / SR) * (1.0 - np.exp(-650.0 * t)) * np.exp(-9.5 * t) * 0.96
    punch = np.sin(2.0 * np.pi * np.cumsum(70.0 + 96.0 * np.exp(-34.0 * t)) / SR) * np.exp(-17.5 * t) * 0.44

    # Thick hollow oak table modes
    wood = _modal_ring(
        t,
        (108.0, 184.0, 292.0, 466.0, 740.0),
        (16.0, 24.0, 38.0, 62.0, 98.0),
        (0.46, 0.34, 0.24, 0.14, 0.08),
    )
    slap = _fft_bandpass(rng.normal(0.0, 1.0, n), 380.0, 4400.0) * np.exp(-96.0 * t) * 0.56
    room_tail = _fft_bandpass(rng.normal(0.0, 1.0, n), 115.0, 680.0) * np.exp(-14.5 * t) * 0.24

    # Micro desk-prop rattle bounce (+34ms)
    rt = np.maximum(0.0, t - 0.034)
    rg = (t >= 0.034).astype(np.float64)
    rattle = (
        _modal_ring(rt, (218.0, 520.0, 1180.0), (54.0, 88.0, 145.0), (0.20, 0.14, 0.08))
        + _fft_bandpass(rng.normal(0.0, 1.0, n), 1200.0, 5200.0) * np.exp(-190.0 * rt) * 0.14
    ) * rg

    mono = _soft_saturate(sub + punch + wood + slap + room_tail + rattle, drive=1.52)
    stereo = _stereo_haas(mono, delay_ms=0.32, high_hz=210.0, width=0.34)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.5))


def make_bell_ding(out_path: Path) -> None:
    """Clear countertop service bell / elevated register ding + bright harmonic shimmer."""
    dur = 0.56
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(1019)

    f0 = 1318.51  # Crisp E6 brass countertop bell
    ratios = (1.0, 2.002, 2.756, 4.07, 5.404, 6.72)
    decays = (6.4, 9.8, 14.5, 22.0, 32.0, 44.0)
    amps = (0.58, 0.28, 0.22, 0.12, 0.07, 0.04)

    bell_l = _modal_ring(t, [f0 * r for r in ratios], decays, amps, detune_ratio=1.0)
    bell_r = _modal_ring(t, [f0 * r for r in ratios], decays, amps, detune_ratio=1.0008)

    # Crisp steel striker click + airy shimmer bloom
    striker = _fft_bandpass(rng.normal(0.0, 1.0, n), 3400.0, 11200.0) * np.exp(-440.0 * t) * 0.34
    shimmer = _fft_bandpass(rng.normal(0.0, 1.0, n), 5200.0, 12400.0) * (1.0 - np.exp(-160.0 * t)) * np.exp(-9.5 * t) * 0.06
    attack = 1.0 - np.exp(-1100.0 * t)

    left = _soft_saturate((bell_l + striker + shimmer) * attack, drive=1.14)
    right = _soft_saturate((bell_r + striker * 0.92 + shimmer * 0.85) * attack, drive=1.14)
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-1.8))


def make_dramatic_sting(out_path: Path) -> None:
    """Tight low cinema brass/sub twist sting for climax punchline reveal."""
    dur = 0.58
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(1153)

    # Punchy anchor sub drop (78 -> 41 Hz)
    sub_f = 41.0 + 37.0 * np.exp(-18.0 * t)
    sub = np.sin(2.0 * np.pi * np.cumsum(sub_f) / SR) * (1.0 - np.exp(-520.0 * t)) * np.exp(-5.0 * t) * 0.72

    # Dark detuned unison brass hit (D2 - A2 - D3 - F3 minor twist voicing)
    def _brass_voice(freq_hz: float, detune: float, amp: float) -> np.ndarray:
        f = freq_hz * detune
        ph = 2.0 * np.pi * f * t
        raw = np.zeros_like(t)
        for h in range(1, 9):
            raw += (np.sin(ph * h) / (h ** 0.82)) * np.exp(-(h - 1) * 1.15 * t)
        return raw * amp

    brass_env = (1.0 - np.exp(-65.0 * t)) * np.exp(-4.4 * t)
    b_l = (
        _brass_voice(73.42, 0.997, 0.42)
        + _brass_voice(110.00, 1.003, 0.28)
        + _brass_voice(146.83, 0.996, 0.24)
        + _brass_voice(174.61, 1.004, 0.16)
    ) * brass_env
    b_r = (
        _brass_voice(73.42, 1.003, 0.42)
        + _brass_voice(110.00, 0.997, 0.28)
        + _brass_voice(146.83, 1.004, 0.24)
        + _brass_voice(174.61, 0.996, 0.16)
    ) * brass_env

    # Warm dynamic brass filter roll-off keeping bite upfront without harsh buzz
    b_l = _fft_bandpass(b_l, 55.0, 1380.0, roll_oct=0.55)
    b_r = _fft_bandpass(b_r, 55.0, 1380.0, roll_oct=0.55)

    # Crisp impact snap + dark shimmer air accent
    impact = _fft_bandpass(rng.normal(0.0, 1.0, n), 450.0, 3800.0) * np.exp(-75.0 * t) * 0.28
    air = _fft_bandpass(rng.normal(0.0, 1.0, n), 1800.0, 6200.0) * np.exp(-8.5 * t) * 0.08

    low_mono = sub + _fft_lowpass(0.5 * (b_l + b_r), 185.0)
    hi_l = b_l - _fft_lowpass(b_l, 185.0) + impact + air
    hi_r = b_r - _fft_lowpass(b_r, 185.0) + impact * 0.95 + air * 0.9

    left = _soft_saturate(low_mono + hi_l, drive=1.42)
    right = _soft_saturate(low_mono + hi_r, drive=1.42)
    # Clean fast release tail so sting never muddies the replay loop
    fade = np.minimum(1.0, np.maximum(0.0, (dur - t) / 0.09)) ** 1.4
    stereo = np.stack([left * fade, right * fade], axis=1)
    _write_wav(out_path, _normalize_dbfs(stereo, target_dbfs=-1.5))


def make_sparkle_chime(out_path: Path) -> None:
    """Silky optical-reveal glass shimmer chord (for lighting/X-ray/technique unlock beats)."""
    dur = 0.42
    n = int(SR * dur)
    t = np.linspace(0.0, dur, n, endpoint=False)
    rng = np.random.default_rng(1297)

    # Crystalline stacked fourths/fifths (E6, B6, E7, F#7) staggered gently across 38ms
    partials = (
        (0.000, 1318.51, 8.5, 0.34),
        (0.014, 1975.53, 10.5, 0.28),
        (0.026, 2637.02, 13.0, 0.22),
        (0.038, 2959.96, 15.5, 0.14),
    )
    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)
    for delay_s, freq, dec, amp in partials:
        pt = np.maximum(0.0, t - delay_s)
        pg = (t >= delay_s).astype(np.float64)
        att = 1.0 - np.exp(-320.0 * pt)
        env = att * np.exp(-dec * pt) * pg
        left += np.sin(2.0 * np.pi * freq * 0.999 * pt) * env * amp
        right += np.sin(2.0 * np.pi * freq * 1.001 * pt) * env * amp

    air = (
        _fft_bandpass(rng.normal(0.0, 1.0, n), 4200.0, 9600.0)
        * (1.0 - np.exp(-140.0 * t))
        * np.exp(-9.0 * t)
        * 0.08
    )
    left = _soft_saturate(left + air, drive=1.12)
    right = _soft_saturate(right + air * 0.92, drive=1.12)
    _write_wav(out_path, _normalize_dbfs(np.stack([left, right], axis=1), target_dbfs=-2.0))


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
    _write_wav(out_path, _normalize_dbfs(_stereo(wave), target_dbfs=-2.0, seamless=True))


def _download_cc0_bed(url: str, out_path: Path) -> bool:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return False
    tmp_mp3 = out_path.with_suffix(".tmp.mp3")
    tmp_wav = out_path.with_suffix(".tmp.wav")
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
                "24.5",
                "-af",
                "highpass=f=24,loudnorm=I=-18:TP=-2.0:LRA=11",
                "-ar",
                str(SR),
                "-ac",
                "2",
                str(tmp_wav),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0 or not tmp_wav.exists() or tmp_wav.stat().st_size < 100_000:
            return False
        audio, sr = sf.read(str(tmp_wav), dtype="float64")
        if sr != SR or audio.shape[0] < SR * 2:
            return False
        looped = _circular_crossfade_loop(audio, xfade_s=0.45)
        looped = looped - np.mean(looped, axis=0, keepdims=True)
        peak = float(np.max(np.abs(looped)))
        max_amp = 10.0 ** (-1.8 / 20.0)
        if peak > max_amp:
            looped = looped * (max_amp / peak)
        elif peak > 1e-9 and peak < 10.0 ** (-2.0 / 20.0):
            # Gently lift only slightly below -2.0 dBFS ceiling when bed peaks low, preserving mood balance
            boost = min(10.0 ** (2.5 / 20.0), (10.0 ** (-2.0 / 20.0)) / peak)
            looped = looped * boost
        _write_wav(out_path, np.clip(looped, -0.98, 0.98).astype(np.float32))
        return out_path.exists() and out_path.stat().st_size > 100_000
    except Exception:
        return False
    finally:
        tmp_mp3.unlink(missing_ok=True)
        tmp_wav.unlink(missing_ok=True)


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
    # Punchy story foley assets
    "pen_scratch.wav": make_pen_scratch,
    "slam_thud.wav": make_slam_thud,
    "bell_ding.wav": make_bell_ding,
    "dramatic_sting.wav": make_dramatic_sting,
    "sparkle_chime.wav": make_sparkle_chime,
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
