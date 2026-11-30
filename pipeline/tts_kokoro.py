"""Kokoro-82M ONNX voiceover synthesizer with word-level Caption alignment and LUFS normalization."""

from __future__ import annotations

import math
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

from .models import CaptionWord, RenderedSceneProps, RemotionProps, ShortBlueprint

SAMPLE_RATE = 24000
SCENE_TAIL_PAD_MS = 180

SUB_NICHE_MUSIC_MAP: dict[str, str] = {
    "us_business_money": "sfx/ambient_bed.wav",
    "consumer_economics": "sfx/ambient_warm.wav",
    "fintech_and_cards": "sfx/ambient_pulse.wav",
    "ai_business_models": "sfx/ambient_pulse.wav",
    "big_tech_money": "sfx/ambient_deep.wav",
    "ai_architecture": "sfx/ambient_pulse.wav",
    "internet_infrastructure": "sfx/ambient_deep.wav",
    "chip_hardware": "sfx/ambient_deep.wav",
}


def select_voice(run_id: str, voice_pool: list[str] | None, fallback_voice: str) -> str:
    """Deterministically rotate voices per run_id while honoring single-voice override."""
    candidates = [v.strip() for v in (voice_pool or []) if v.strip()]
    if not candidates:
        return fallback_voice
    # Keep predictable selection for identical run_id retries while rotating daily runs
    digest = sum(ord(ch) * (idx + 1) for idx, ch in enumerate(run_id))
    return candidates[digest % len(candidates)]


def select_ambient_bed(sub_niche: str, hook_style: str) -> str:
    """Pick a procedural CC0 ambient music bed matching topic niche and tone."""
    if sub_niche in SUB_NICHE_MUSIC_MAP:
        return SUB_NICHE_MUSIC_MAP[sub_niche]
    if hook_style in {"shock_metric", "costly_mistake"}:
        return "sfx/ambient_deep.wav"
    return "sfx/ambient_bed.wav"


def _syllable_weight(word: str) -> float:
    clean = re.sub(r"[^a-zA-Z0-9]", "", word)
    if not clean:
        return 1.0
    vowels = len(re.findall(r"[aeiouyAEIOUY]+", clean))
    weight = max(1.0, float(vowels) + 0.35 * max(0, len(clean) - 3))
    if word.endswith((",", ";", ":")):
        weight += 1.2
    elif word.endswith((".", "!", "?")):
        weight += 2.0
    return weight


def _active_speech_bounds_ms(audio: np.ndarray, sr: int) -> tuple[int, int]:
    total_ms = int(round(len(audio) / sr * 1000))
    if len(audio) == 0:
        return 0, 0
    abs_audio = np.abs(audio)
    threshold = max(0.005, float(np.max(abs_audio)) * 0.03)
    active = np.where(abs_audio > threshold)[0]
    if len(active) == 0:
        return 0, total_ms
    start_ms = max(0, int(active[0] / sr * 1000))
    end_ms = min(total_ms, int(active[-1] / sr * 1000) + 40)
    return start_ms, max(start_ms + 200, end_ms)


def _extract_word_captions(
    narration: str,
    audio: np.ndarray,
    sr: int,
    timings: list[Any],
) -> list[CaptionWord]:
    """Build Remotion Caption[] items using Kokoro timings when available or weighted speech bounds."""
    words = narration.strip().split()
    if not words:
        return []

    speech_start_ms, speech_end_ms = _active_speech_bounds_ms(audio, sr)

    # Attempt direct alignment if timings carry word-like text items matching word count
    word_timings = [
        t for t in timings
        if getattr(t, "text", None) and str(getattr(t, "text", "")).strip()
        and getattr(t, "start", None) is not None
        and getattr(t, "end", None) is not None
    ]
    if len(word_timings) == len(words):
        captions: list[CaptionWord] = []
        for idx, (word, t) in enumerate(zip(words, word_timings)):
            s_ms = max(0, int(round(float(t.start) * 1000)))
            e_ms = max(s_ms + 80, int(round(float(t.end) * 1000)))
            prefix = "" if idx == 0 else " "
            captions.append(
                CaptionWord(
                    text=f"{prefix}{word}",
                    startMs=s_ms,
                    endMs=e_ms,
                    timestampMs=(s_ms + e_ms) // 2,
                    confidence=1.0,
                )
            )
        return captions

    # If Kokoro returned phoneme/token timings, use their overall active span as tighter speech bounds
    if word_timings:
        first_s = min(float(t.start) for t in word_timings)
        last_e = max(float(t.end) for t in word_timings)
        if last_e > first_s:
            speech_start_ms = max(0, int(round(first_s * 1000)))
            speech_end_ms = max(speech_start_ms + 200, int(round(last_e * 1000)))

    weights = [_syllable_weight(w) for w in words]
    total_weight = sum(weights) or 1.0
    span_ms = max(250, speech_end_ms - speech_start_ms)

    cursor = float(speech_start_ms)
    captions = []
    for idx, (word, w) in enumerate(zip(words, weights)):
        dur = (w / total_weight) * span_ms
        s_ms = int(round(cursor))
        cursor += dur
        e_ms = int(round(cursor)) if idx < len(words) - 1 else speech_end_ms
        e_ms = max(s_ms + 60, e_ms)
        prefix = "" if idx == 0 else " "
        captions.append(
            CaptionWord(
                text=f"{prefix}{word}",
                startMs=s_ms,
                endMs=e_ms,
                timestampMs=(s_ms + e_ms) // 2,
                confidence=0.95,
            )
        )
    return captions


def _normalize_wav_ffmpeg(raw_wav: Path, out_wav: Path) -> None:
    """Normalize speech loudness to -14 LUFS using FFmpeg."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg binary not found on PATH")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(raw_wav),
        "-af",
        "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-ar",
        "44100",
        "-ac",
        "2",
        str(out_wav),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg loudnorm failed: {proc.stderr[-400:]}")


def synthesize_short_audio(
    *,
    run_id: str,
    blueprint: ShortBlueprint,
    model_path: Path,
    voices_path: Path,
    voice_id: str,
    speed: float,
    fps: int,
    audio_out_dir: Path,
) -> RemotionProps:
    """Synthesize per-scene narration with Kokoro-82M and return frame-exact RemotionProps."""
    if not model_path.exists() or not voices_path.exists():
        raise FileNotFoundError(
            f"Kokoro model files missing ({model_path}, {voices_path}). "
            "Run: python scripts/download_kokoro_models.py"
        )

    audio_out_dir.mkdir(parents=True, exist_ok=True)
    raw_dir = audio_out_dir / "_raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    kokoro = Kokoro(str(model_path), str(voices_path))

    rendered_scenes: list[RenderedSceneProps] = []
    frame_cursor = 0

    for idx, scene in enumerate(blueprint.scenes):
        timings: list[Any] = []
        try:
            audio, sr, timings = kokoro.create_timed(
                scene.narration,
                voice=voice_id,
                speed=speed,
                lang="en-us",
            )
        except Exception:
            audio, sr = kokoro.create(
                scene.narration,
                voice=voice_id,
                speed=speed,
                lang="en-us",
            )

        # Append short natural breathing tail so transitions feel crisp
        tail_samples = int(sr * (SCENE_TAIL_PAD_MS / 1000.0))
        padded_audio = np.concatenate([audio.astype(np.float32), np.zeros(tail_samples, dtype=np.float32)])

        raw_wav = raw_dir / f"scene_{idx}.wav"
        norm_wav = audio_out_dir / f"scene_{idx}.wav"
        sf.write(str(raw_wav), padded_audio, sr)
        _normalize_wav_ffmpeg(raw_wav, norm_wav)

        info = sf.info(str(norm_wav))
        duration_ms = int(round((info.frames / info.samplerate) * 1000))
        duration_frames = max(int(1.2 * fps), math.ceil(duration_ms / 1000.0 * fps))

        captions = _extract_word_captions(scene.narration, audio, sr, timings)
        scene_dict = scene.model_dump()
        scene_type = scene_dict.pop("scene_type")
        sfx = scene_dict.pop("sfx", "whoosh")

        rendered_scenes.append(
            RenderedSceneProps(
                scene_type=scene_type,
                durationInFrames=duration_frames,
                startFrame=frame_cursor,
                audioFile=f"render_audio/scene_{idx}.wav",
                sfx=sfx,
                captions=captions,
                data=scene_dict,
            )
        )
        frame_cursor += duration_frames

    shutil.rmtree(raw_dir, ignore_errors=True)

    return RemotionProps(
        runId=run_id,
        fps=fps,
        width=1080,
        height=1920,
        totalDurationInFrames=frame_cursor,
        accentColor=blueprint.accent_color,
        seriesBadge="AMERICAN MARKUP",
        musicFile=select_ambient_bed(blueprint.sub_niche, blueprint.hook_style),
        scenes=rendered_scenes,
    )
