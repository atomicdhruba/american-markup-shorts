"""Neural TTS voiceover synthesizer (Edge-TTS primary + Kokoro-82M ONNX fallback) with exact word alignment."""

from __future__ import annotations

import asyncio
import math
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

try:
    import edge_tts
except ImportError:  # pragma: no cover - optional in minimal test envs
    edge_tts = None  # type: ignore[assignment]

from .models import CaptionWord, RenderedSceneProps, RemotionProps, ShortBlueprint

SAMPLE_RATE = 24000
SCENE_TAIL_PAD_MS = 35
MIN_SCENE_FRAMES = 30  # 1.0s floor at 30fps for rapid 1.5-3s visual cuts

DEFAULT_EDGE_PITCH = "-1Hz"

EDGE_VOICE_MAP: dict[str, str] = {
    "am_michael": "en-US-AndrewMultilingualNeural",
    "af_heart": "en-US-AvaMultilingualNeural",
    "am_adam": "en-US-BrianNeural",
    "af_bella": "en-US-EmmaMultilingualNeural",
    "am_fenrir": "en-US-SteffanNeural",
}

EDGE_VOICE_PITCH_MAP: dict[str, str] = {
    "en-US-AndrewMultilingualNeural": "-1Hz",
    "en-US-AvaMultilingualNeural": "+0Hz",
    "en-US-BrianNeural": "-1Hz",
    "en-US-EmmaMultilingualNeural": "+0Hz",
    "en-US-SteffanNeural": "-1Hz",
}

CORE_SFX_NAMES: tuple[str, ...] = (
    "whoosh",
    "pop",
    "tick",
    "stamp",
    "cash",
    "hook_hit",
    "riser_snap",
    "xray_scan",
    "card_tap",
    "printer_zip",
    "coin_clink",
    "vault_latch",
)
EXTRA_FOLEY_SFX_NAMES: tuple[str, ...] = (
    "pen_scratch",
    "slam_thud",
    "bell_ding",
    "dramatic_sting",
    "sparkle_chime",
)
SUPPORTED_SFX_NAMES: frozenset[str] = frozenset(CORE_SFX_NAMES + EXTRA_FOLEY_SFX_NAMES)


def resolve_sfx_file(sfx_name: str, *, fallback: str = "whoosh") -> str:
    """Map core and optional cinema foley SFX names cleanly to Remotion static asset paths."""
    clean = str(sfx_name or "").strip().lower()
    if clean in SUPPORTED_SFX_NAMES:
        return f"sfx/{clean}.wav"
    return f"sfx/{fallback}.wav"

_ONES = (
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen",
)
_TENS = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_MAGNITUDE_WORDS = {
    "k": "thousand",
    "m": "million",
    "b": "billion",
    "t": "trillion",
}


def _int_to_words(n: int) -> list[str]:
    if n < 0:
        return ["minus", *_int_to_words(-n)]
    if n < 20:
        return [_ONES[n]]
    if n < 100:
        tens, rem = divmod(n, 10)
        return [_TENS[tens]] + ([_ONES[rem]] if rem else [])
    if n < 1000:
        hundreds, rem = divmod(n, 100)
        return [_ONES[hundreds], "hundred"] + (_int_to_words(rem) if rem else [])
    if n < 1_000_000:
        thousands, rem = divmod(n, 1000)
        return _int_to_words(thousands) + ["thousand"] + (_int_to_words(rem) if rem else [])
    if n < 1_000_000_000:
        millions, rem = divmod(n, 1_000_000)
        return _int_to_words(millions) + ["million"] + (_int_to_words(rem) if rem else [])
    billions, rem = divmod(n, 1_000_000_000)
    return _int_to_words(billions) + ["billion"] + (_int_to_words(rem) if rem else [])


def _decimal_str_to_words(num_str: str) -> list[str]:
    clean = num_str.replace(",", "")
    if "." not in clean:
        val = int(clean)
        # Pronounce modern 4-digit years like 1978 or 2026 naturally
        if 1900 <= val <= 2099 and len(clean) == 4 and val % 100 != 0 and not (2000 <= val <= 2009):
            hi, lo = divmod(val, 100)
            lo_words = ["oh", _ONES[lo]] if lo < 10 else _int_to_words(lo)
            return _int_to_words(hi) + lo_words
        return _int_to_words(val)
    whole_s, frac_s = clean.split(".", 1)
    words = _int_to_words(int(whole_s or "0")) + ["point"]
    for ch in frac_s:
        words.append(_ONES[int(ch)])
    return words


def _expand_token_to_spoken(raw_word: str) -> tuple[str, list[str]]:
    """Return cleaned display word and its natural English spoken-word expansion."""
    # Fix awkward LLM prefix hyphens like un-regulated -> unregulated
    display = re.sub(r"\b(un|non|pre|re|co|anti|over|under)-([a-z]{3,})\b", r"\1\2", raw_word, flags=re.IGNORECASE)
    stripped = display.strip(" \t\r\n\"'()[]")
    trailing_punct = ""
    while stripped and stripped[-1] in ".,!?;:—":
        trailing_punct = stripped[-1] + trailing_punct
        stripped = stripped[:-1]

    if not stripped:
        return display, []

    # Handle range like 14-15% or $35-$55
    range_match = re.fullmatch(r"(\$?\d[\d,]*(?:\.\d+)?)\s*[-–]\s*(\$?\d[\d,]*(?:\.\d+)?)(%?)", stripped)
    if range_match:
        left_tok, right_tok, pct = range_match.groups()
        has_dollar = left_tok.startswith("$") or right_tok.startswith("$")
        w_left = _decimal_str_to_words(left_tok.lstrip("$"))
        w_right = _decimal_str_to_words(right_tok.lstrip("$"))
        spoken = w_left + ["to"] + w_right
        if pct:
            spoken.append("percent")
        elif has_dollar:
            spoken.append("dollars")
        return display, spoken

    # Currency like $1.6B, $500M, $1.50, $139, +$220
    money_match = re.fullmatch(r"([+-]?)\$(\d[\d,]*(?:\.\d+)?)([kKmMbBtT]?)\+?", stripped)
    if money_match:
        sign, num_s, mag = money_match.groups()
        spoken: list[str] = ["plus"] if sign == "+" else (["minus"] if sign == "-" else [])
        if mag:
            spoken += _decimal_str_to_words(num_s) + [_MAGNITUDE_WORDS[mag.lower()], "dollars"]
        elif "." in num_s and len(num_s.split(".", 1)[1]) == 2 and int(num_s.split(".", 1)[0] or "0") < 100:
            whole_v = int(num_s.split(".", 1)[0] or "0")
            cents_v = int(num_s.split(".", 1)[1])
            if whole_v == 0:
                spoken += _int_to_words(cents_v) + ["cents"]
            elif cents_v == 0:
                spoken += _int_to_words(whole_v) + ["dollar" if whole_v == 1 else "dollars"]
            else:
                spoken += _int_to_words(whole_v) + ["dollar" if whole_v == 1 else "dollars", "and"] + _int_to_words(cents_v) + ["cents"]
        else:
            unit = "dollar" if num_s == "1" else "dollars"
            spoken += _decimal_str_to_words(num_s) + [unit]
        if spoken and trailing_punct in {".", ",", "!", "?"}:
            spoken[-1] += trailing_punct
        return display, spoken

    # Percentage, milliseconds, multipliers, plain numbers (e.g. 90%, 40ms, 2.5x, 2026)
    unit_match = re.fullmatch(r"([+-]?)(\d[\d,]*(?:\.\d+)?)(%|ms|x|\+)?", stripped, flags=re.IGNORECASE)
    if unit_match:
        sign, num_s, unit = unit_match.groups()
        spoken = ["plus"] if sign == "+" else (["minus"] if sign == "-" else [])
        spoken += _decimal_str_to_words(num_s)
        if unit == "%":
            spoken.append("percent")
        elif unit and unit.lower() == "ms":
            spoken.append("milliseconds")
        elif unit and unit.lower() == "x":
            spoken.append("times")
        elif unit == "+":
            spoken.append("plus")
        if spoken and trailing_punct in {".", ",", "!", "?"}:
            spoken[-1] += trailing_punct
        return display, spoken

    # Hyphenated compound word like interest-free -> ["interest", "free"]
    if "-" in stripped and not stripped.startswith("-"):
        parts = [re.sub(r"[^a-zA-Z0-9']", "", p) for p in re.split(r"[-–—]+", stripped)]
        parts = [p for p in parts if p]
        if parts:
            if trailing_punct in {".", ",", "!", "?"}:
                parts[-1] += trailing_punct
            return display, parts

    clean = re.sub(r"[^a-zA-Z0-9']", "", stripped)
    if not clean:
        return display, []
    if trailing_punct in {".", ",", "!", "?"}:
        clean += trailing_punct
    return display, [clean]


def normalize_narration_for_tts(narration: str) -> tuple[list[str], list[int], str]:
    """Convert display narration into spoken-friendly text plus token-count map per word."""
    raw_words = narration.replace("—", " ").replace("–", "-").strip().split()
    display_words: list[str] = []
    spoken_counts: list[int] = []
    spoken_tokens: list[str] = []
    for raw in raw_words:
        disp, expanded = _expand_token_to_spoken(raw)
        if not disp:
            continue
        display_words.append(disp)
        spoken_counts.append(len(expanded))
        spoken_tokens.extend(expanded)
    return display_words, spoken_counts, " ".join(spoken_tokens)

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


def _group_phoneme_timings(timings: list[Any]) -> list[tuple[float, float]]:
    """Collapse Kokoro phoneme Timing items into space-delimited word spans (seconds)."""
    groups: list[tuple[float, float]] = []
    cur_start: float | None = None
    cur_end: float | None = None
    for t in timings:
        phoneme = getattr(t, "phoneme", None)
        start = getattr(t, "start", None)
        end = getattr(t, "end", None)
        if phoneme is None or start is None or end is None:
            continue
        p_str = str(phoneme)
        s_val = float(start)
        e_val = float(end)
        if p_str.strip() == "":
            if cur_start is not None and cur_end is not None:
                groups.append((cur_start, max(cur_start + 0.04, cur_end)))
                cur_start = None
                cur_end = None
            continue
        if all(ch in ".,!?;:—-\"'()[]" for ch in p_str) and abs(e_val - s_val) < 1e-4:
            continue
        if cur_start is None:
            cur_start = s_val
        cur_end = e_val
    if cur_start is not None and cur_end is not None:
        groups.append((cur_start, max(cur_start + 0.04, cur_end)))
    return groups


def _extract_word_captions(
    narration: str,
    audio: np.ndarray,
    sr: int,
    timings: list[Any],
    *,
    display_words: list[str] | None = None,
    spoken_counts: list[int] | None = None,
    word_spans: list[tuple[float, float]] | None = None,
) -> list[CaptionWord]:
    """Build Remotion Caption[] items using Edge-TTS/Kokoro word timings when available."""
    words = display_words if display_words is not None else narration.strip().split()
    if not words:
        return []

    speech_start_ms, speech_end_ms = _active_speech_bounds_ms(audio, sr)

    # Attempt direct word-like alignment if timings carry word text items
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

    # Exact word-span alignment (Edge-TTS WordBoundary spans or Kokoro phoneme groups)
    phoneme_groups = word_spans if word_spans else _group_phoneme_timings(timings)
    if phoneme_groups:
        counts = spoken_counts if (spoken_counts and len(spoken_counts) == len(words)) else [1] * len(words)
        if len(phoneme_groups) == sum(counts) and all(c > 0 for c in counts):
            captions = []
            cursor_g = 0
            for idx, (word, cnt) in enumerate(zip(words, counts)):
                slice_g = phoneme_groups[cursor_g : cursor_g + cnt]
                cursor_g += cnt
                s_ms = max(0, int(round(slice_g[0][0] * 1000)))
                e_ms = max(s_ms + 70, int(round(slice_g[-1][1] * 1000)))
                if captions and s_ms < captions[-1].startMs:
                    s_ms = captions[-1].startMs
                    e_ms = max(s_ms + 70, e_ms)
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

        # Use overall phoneme span as tight speech bounds for syllable fallback
        first_s = phoneme_groups[0][0]
        last_e = phoneme_groups[-1][1]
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
    """Apply warm studio vocal presence EQ + gentle compression and normalize to -14 LUFS."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg binary not found on PATH")
    af_chain = (
        "highpass=f=80,"
        "equalizer=f=190:t=q:w=1.1:g=1.4,"
        "equalizer=f=3200:t=q:w=1.35:g=2.2,"
        "equalizer=f=6800:t=q:w=2.0:g=-1.2,"
        "acompressor=threshold=-19dB:ratio=2.8:attack=6:release=85,"
        "loudnorm=I=-14:TP=-1.5:LRA=7"
    )
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(raw_wav),
        "-af",
        af_chain,
        "-ar",
        "44100",
        "-ac",
        "2",
        str(out_wav),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg loudnorm failed: {proc.stderr[-400:]}")


def _resolve_edge_voice(voice_id: str) -> str:
    if voice_id.startswith("en-"):
        return voice_id
    return EDGE_VOICE_MAP.get(voice_id, "en-US-AndrewMultilingualNeural")


def _resolve_scene_speed(scene_idx: int, total_scenes: int, base_speed: float) -> float:
    """Keep Zack D conversational pace: crisp +12%..+16% mid/hook, unhurried climax closer."""
    if scene_idx == 0:
        return min(1.16, base_speed * 1.03)
    if total_scenes >= 3 and scene_idx == total_scenes - 1:
        return min(1.12, max(0.85, base_speed * 0.98)) if base_speed >= 1.12 else base_speed
    return min(1.16, base_speed) if base_speed > 1.16 else base_speed


async def _edge_tts_stream(
    text: str,
    edge_voice: str,
    rate_str: str,
    out_mp3: Path,
    pitch: str = DEFAULT_EDGE_PITCH,
) -> list[tuple[float, float]]:
    assert edge_tts is not None
    comm = edge_tts.Communicate(
        text,
        edge_voice,
        rate=rate_str,
        pitch=pitch,
        boundary="WordBoundary",
    )
    audio_buf = bytearray()
    spans: list[tuple[float, float]] = []
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            audio_buf.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            s_sec = float(chunk["offset"]) / 10_000_000.0
            d_sec = max(0.05, float(chunk["duration"]) / 10_000_000.0)
            spans.append((s_sec, s_sec + d_sec))
    if not audio_buf:
        raise RuntimeError("Edge-TTS returned empty audio stream")
    out_mp3.write_bytes(bytes(audio_buf))
    return spans


def _try_edge_tts_scene(
    *,
    spoken_text: str,
    voice_id: str,
    speed: float,
    raw_dir: Path,
    idx: int | str,
    pitch: str | None = None,
) -> tuple[np.ndarray, int, list[tuple[float, float]]] | None:
    if edge_tts is None:
        return None
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return None

    edge_voice = _resolve_edge_voice(voice_id)
    resolved_pitch = pitch if pitch is not None else EDGE_VOICE_PITCH_MAP.get(edge_voice, DEFAULT_EDGE_PITCH)
    # Clamp Edge-TTS rate to crisp conversational range (-20% .. +18%)
    pct = max(-20, min(18, int(round((speed - 1.0) * 100))))
    rate_str = f"{pct:+d}%"
    mp3_path = raw_dir / f"edge_{idx}.mp3"
    wav_path = raw_dir / f"edge_{idx}.wav"

    for attempt in range(2):
        try:
            spans = asyncio.run(_edge_tts_stream(spoken_text, edge_voice, rate_str, mp3_path, pitch=resolved_pitch))
            proc = subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(mp3_path), "-ar", str(SAMPLE_RATE), "-ac", "1", str(wav_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0 or not wav_path.exists():
                raise RuntimeError("FFmpeg MP3->WAV decode failed")
            data, sr = sf.read(str(wav_path), dtype="float32")
            return data, int(sr), spans
        except Exception as exc:
            if attempt == 1:
                print(f"[tts] Edge-TTS fallback to Kokoro on scene {idx} ({type(exc).__name__}: {exc})")
    return None


def _trim_audio_silence(
    audio: np.ndarray,
    sr: int,
    *,
    lead_ms: int = 20,
    tail_ms: int = 30,
    trim_lead: bool = True,
    trim_tail: bool = True,
    word_spans: list[tuple[float, float]] | None = None,
) -> tuple[np.ndarray, list[tuple[float, float]] | None]:
    """Trim excess leading/trailing dead air and keep word_spans aligned."""
    if len(audio) == 0 or (not trim_lead and not trim_tail):
        return audio, word_spans
    abs_audio = np.abs(audio)
    peak = float(np.max(abs_audio))
    if peak <= 1e-6:
        return audio, word_spans
    thr = max(0.004, peak * 0.015)
    active = np.where(abs_audio > thr)[0]
    if len(active) == 0:
        return audio, word_spans

    lead_samples = int(sr * (max(0, lead_ms) / 1000.0))
    tail_samples = int(sr * (max(0, tail_ms) / 1000.0))
    start_idx = max(0, int(active[0]) - lead_samples) if trim_lead else 0
    end_idx = min(len(audio), int(active[-1]) + 1 + tail_samples) if trim_tail else len(audio)
    trimmed = audio[start_idx:end_idx]

    shifted_spans = word_spans
    if word_spans is not None and start_idx > 0:
        shift_s = start_idx / float(sr)
        shifted_spans = [
            (max(0.0, s - shift_s), max(0.05, e - shift_s))
            for s, e in word_spans
        ]
    return trimmed, shifted_spans


def _group_sentence_indices(narrations: list[str]) -> list[list[int]]:
    """Group consecutive scenes that share one sentence so TTS keeps natural intonation."""
    groups: list[list[int]] = []
    cur: list[int] = []
    for idx, text in enumerate(narrations):
        cur.append(idx)
        clean = text.strip()
        if re.search(r"[.?!][\"')]*$", clean) or idx == len(narrations) - 1:
            groups.append(cur)
            cur = []
    return groups


def _synthesize_raw_speech(
    *,
    spoken_text: str,
    voice_id: str,
    speed: float,
    raw_dir: Path,
    tag: str,
    kokoro_state: dict[str, Any],
    model_path: Path,
    voices_path: Path,
) -> tuple[np.ndarray, int, list[Any], list[tuple[float, float]] | None]:
    edge_res = _try_edge_tts_scene(
        spoken_text=spoken_text,
        voice_id=voice_id,
        speed=speed,
        raw_dir=raw_dir,
        idx=tag,
    )
    if edge_res is not None:
        audio_f32, sr, word_spans = edge_res
        return audio_f32, sr, [], word_spans

    kokoro = kokoro_state.get("instance")
    if kokoro is None:
        if not model_path.exists() or not voices_path.exists():
            raise FileNotFoundError(
                f"Kokoro model files missing ({model_path}, {voices_path}). "
                "Run: python scripts/download_kokoro_models.py"
            )
        kokoro = Kokoro(str(model_path), str(voices_path))
        kokoro_state["instance"] = kokoro

    timings: list[Any] = []
    try:
        audio, sr, timings = kokoro.create_timed(
            spoken_text,
            voice=voice_id,
            speed=speed,
            lang="en-us",
        )
    except Exception:
        audio, sr = kokoro.create(
            spoken_text,
            voice=voice_id,
            speed=speed,
            lang="en-us",
        )
    return audio.astype(np.float32), int(sr), timings, None


def synthesize_short_audio(
    *,
    run_id: str,
    blueprint: Any,
    model_path: Path,
    voices_path: Path,
    voice_id: str,
    speed: float,
    fps: int,
    audio_out_dir: Path,
    width: int = 1080,
    height: int = 1920,
    chapter_titles: list[str] | None = None,
    series_badge: str = "AMERICAN MARKUP",
) -> RemotionProps:
    """Synthesize flowing narration (Edge-TTS primary, Kokoro fallback) and return RemotionProps."""
    audio_out_dir.mkdir(parents=True, exist_ok=True)
    raw_dir = audio_out_dir / "_raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    kokoro_state: dict[str, Any] = {"instance": None}
    scene_payloads: list[tuple[np.ndarray, int, list[Any], list[tuple[float, float]] | None, list[str], list[int], bool]] = []
    norm_meta = [normalize_narration_for_tts(sc.narration) for sc in blueprint.scenes]
    groups = _group_sentence_indices([sc.narration for sc in blueprint.scenes])

    total_scenes = len(blueprint.scenes)
    per_scene_results: dict[int, tuple[np.ndarray, int, list[Any], list[tuple[float, float]] | None, bool]] = {}

    for grp_idx, group in enumerate(groups):
        if len(group) > 1:
            combined_text = " ".join((norm_meta[i][2] or blueprint.scenes[i].narration).strip() for i in group)
            if 0 in group:
                group_speed = _resolve_scene_speed(0, total_scenes, speed)
            elif total_scenes >= 3 and (total_scenes - 1) in group:
                group_speed = _resolve_scene_speed(total_scenes - 1, total_scenes, speed)
            else:
                group_speed = _resolve_scene_speed(group[0], total_scenes, speed)
            audio_f32, sr, timings, word_spans = _synthesize_raw_speech(
                spoken_text=combined_text,
                voice_id=voice_id,
                speed=group_speed,
                raw_dir=raw_dir,
                tag=f"grp_{grp_idx}",
                kokoro_state=kokoro_state,
                model_path=model_path,
                voices_path=voices_path,
            )
            spans = word_spans if word_spans else _group_phoneme_timings(timings)
            counts = [sum(norm_meta[i][1]) for i in group]
            if spans and len(spans) == sum(counts) and all(c > 0 for c in counts):
                tok_cursor = 0
                prev_sample = 0
                for j, scene_idx in enumerate(group):
                    cnt = counts[j]
                    slice_spans = spans[tok_cursor : tok_cursor + cnt]
                    tok_cursor += cnt
                    if j < len(group) - 1:
                        next_start_s = spans[tok_cursor][0]
                        cut_s = (slice_spans[-1][1] + next_start_s) / 2.0
                        end_sample = max(prev_sample + int(sr * 0.2), min(len(audio_f32), int(round(cut_s * sr))))
                    else:
                        end_sample = len(audio_f32)

                    slice_start_s = prev_sample / float(sr)
                    rel_spans = [
                        (max(0.0, s - slice_start_s), max(0.05, e - slice_start_s))
                        for s, e in slice_spans
                    ]
                    seg_audio = audio_f32[prev_sample:end_sample]
                    is_mid_sentence = j < len(group) - 1
                    # Keep mid-sentence audio uncut on the split seam so transitions flow seamlessly
                    seg_audio, rel_spans = _trim_audio_silence(
                        seg_audio,
                        sr,
                        lead_ms=0 if scene_idx == 0 else 20,
                        tail_ms=0 if (scene_idx == 0 or scene_idx == total_scenes - 1) else 25,
                        trim_lead=(j == 0),
                        trim_tail=not is_mid_sentence,
                        word_spans=rel_spans,
                    )
                    per_scene_results[scene_idx] = (seg_audio, sr, [], rel_spans, is_mid_sentence)
                    prev_sample = end_sample
                continue

        for scene_idx in group:
            tts_input = norm_meta[scene_idx][2] or blueprint.scenes[scene_idx].narration
            scene_speed = _resolve_scene_speed(scene_idx, total_scenes, speed)
            audio_f32, sr, timings, word_spans = _synthesize_raw_speech(
                spoken_text=tts_input,
                voice_id=voice_id,
                speed=scene_speed,
                raw_dir=raw_dir,
                tag=str(scene_idx),
                kokoro_state=kokoro_state,
                model_path=model_path,
                voices_path=voices_path,
            )
            audio_f32, word_spans = _trim_audio_silence(
                audio_f32,
                sr,
                lead_ms=0 if scene_idx == 0 else 20,
                tail_ms=0 if (scene_idx == 0 or scene_idx == total_scenes - 1) else 25,
                word_spans=word_spans,
            )
            per_scene_results[scene_idx] = (audio_f32, sr, timings, word_spans, False)

    for idx in range(total_scenes):
        audio_f32, sr, timings, word_spans, is_mid_sentence = per_scene_results[idx]
        display_words, spoken_counts, _ = norm_meta[idx]
        scene_payloads.append((audio_f32, sr, timings, word_spans, display_words, spoken_counts, is_mid_sentence))

    rendered_scenes: list[RenderedSceneProps] = []
    frame_cursor = 0

    for idx, scene in enumerate(blueprint.scenes):
        audio_f32, sr, timings, word_spans, display_words, spoken_counts, is_mid_sentence = scene_payloads[idx]
        is_last_scene = idx == total_scenes - 1
        tail_ms = 0 if (idx == 0 or is_last_scene or is_mid_sentence) else SCENE_TAIL_PAD_MS
        tail_samples = int(sr * (tail_ms / 1000.0))
        padded_audio = (
            np.concatenate([audio_f32, np.zeros(tail_samples, dtype=np.float32)])
            if tail_samples > 0
            else audio_f32
        )

        raw_wav = raw_dir / f"scene_{idx}.wav"
        norm_wav = audio_out_dir / f"scene_{idx}.wav"
        sf.write(str(raw_wav), padded_audio, sr)
        _normalize_wav_ffmpeg(raw_wav, norm_wav)

        info = sf.info(str(norm_wav))
        duration_ms = int(round((info.frames / info.samplerate) * 1000))
        duration_frames = max(MIN_SCENE_FRAMES, math.ceil(duration_ms / 1000.0 * fps))

        captions = _extract_word_captions(
            scene.narration,
            audio_f32,
            sr,
            timings,
            display_words=display_words,
            spoken_counts=spoken_counts,
            word_spans=word_spans,
        )
        scene_dict = scene.model_dump()
        scene_type = scene_dict.pop("scene_type")
        sfx = scene_dict.pop("sfx", "whoosh")

        resolved_chapters = chapter_titles if chapter_titles is not None else getattr(blueprint, "chapter_titles", [])
        chapter_label = str(resolved_chapters[idx]) if idx < len(resolved_chapters) else ""

        rendered_scenes.append(
            RenderedSceneProps(
                scene_type=scene_type,
                durationInFrames=duration_frames,
                startFrame=frame_cursor,
                audioFile=f"render_audio/scene_{idx}.wav",
                chapterTitle=chapter_label,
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
        width=width,
        height=height,
        totalDurationInFrames=frame_cursor,
        accentColor=blueprint.accent_color,
        hookStyle=blueprint.hook_style,
        seriesBadge=series_badge,
        musicFile=select_ambient_bed(blueprint.sub_niche, blueprint.hook_style),
        scenes=rendered_scenes,
    )
