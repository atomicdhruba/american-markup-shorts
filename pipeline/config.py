"""Configuration loader and validated constants for the Shorts pipeline."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings loaded from environment variables."""

    root_dir: Path
    remotion_dir: Path
    models_dir: Path
    assets_dir: Path
    out_dir: Path

    database_url: str
    gemini_api_key: str
    gemini_api_keys: list[str]
    gemini_model: str
    nvidia_api_keys: list[str]
    nvidia_model: str
    jamendo_client_id: str

    kokoro_model_path: Path
    kokoro_voices_path: Path
    kokoro_voice: str
    kokoro_speed: float

    youtube_client_id: str
    youtube_client_secret: str
    youtube_refresh_token: str
    youtube_privacy_status: str
    youtube_publish_time_utc: str
    youtube_daily_quota_limit: int
    youtube_synthetic_media: bool
    youtube_public_stats_viewable: bool

    telegram_bot_token: str
    telegram_chat_id: str

    pexels_api_key: str
    kokoro_voice_pool: list[str]

    remotion_concurrency: int
    fps: int
    dry_run: bool
    pixabay_api_key: str = ""
    telegram_extra_chat_ids: tuple[str, ...] = ()
    youtube_upload_enabled: bool = False


def _parse_csv_secrets(*raw_values: str) -> list[str]:
    """Build an ordered, deduplicated list from CSV and single-value secret strings."""
    pool: list[str] = []
    for raw in raw_values:
        for item in (raw or "").split(","):
            clean = item.strip().strip('"').strip("'")
            if clean and clean not in pool:
                pool.append(clean)
    return pool


def load_settings() -> Settings:
    """Load pipeline settings from environment variables with safe defaults."""
    kokoro_model = Path(os.getenv("KOKORO_MODEL_PATH", "models/kokoro-v1.0.onnx"))
    kokoro_voices = Path(os.getenv("KOKORO_VOICES_PATH", "models/voices-v1.0.bin"))
    if not kokoro_model.is_absolute():
        kokoro_model = ROOT_DIR / kokoro_model
    if not kokoro_voices.is_absolute():
        kokoro_voices = ROOT_DIR / kokoro_voices

    privacy = os.getenv("YOUTUBE_PRIVACY_STATUS", "scheduled").strip().lower()
    if privacy not in {"private", "unlisted", "public", "scheduled"}:
        privacy = "scheduled"

    gemini_pool = _parse_csv_secrets(
        os.getenv("GEMINI_API_KEYS", ""),
        os.getenv("GEMINI_API_KEY", ""),
    )
    nvidia_pool = _parse_csv_secrets(
        os.getenv("NVIDIA_API_KEYS", ""),
        os.getenv("NVIDIA_API_KEY", ""),
    )
    primary_telegram_chat = os.getenv("TELEGRAM_CHAT_ID", "").strip()
    extra_telegram_chats = tuple(
        cid
        for cid in _parse_csv_secrets(os.getenv("TELEGRAM_EXTRA_CHAT_IDS", ""))
        if cid != primary_telegram_chat
    )

    return Settings(
        root_dir=ROOT_DIR,
        remotion_dir=ROOT_DIR / "remotion",
        models_dir=ROOT_DIR / "models",
        assets_dir=ROOT_DIR / "assets",
        out_dir=ROOT_DIR / "out",
        database_url=os.getenv("DATABASE_URL", "").strip(),
        gemini_api_key=gemini_pool[0] if gemini_pool else "",
        gemini_api_keys=gemini_pool,
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
        nvidia_api_keys=nvidia_pool,
        nvidia_model=os.getenv("NVIDIA_MODEL", "qwen/qwen4-35b-a3b").strip(),
        jamendo_client_id=os.getenv("JAMENDO_CLIENT_ID", "").strip(),
        kokoro_model_path=kokoro_model,
        kokoro_voices_path=kokoro_voices,
        kokoro_voice=os.getenv("KOKORO_VOICE", "am_michael").strip(),
        kokoro_speed=float(os.getenv("KOKORO_SPEED", "1.14")),
        youtube_client_id=os.getenv("YOUTUBE_CLIENT_ID", "").strip(),
        youtube_client_secret=os.getenv("YOUTUBE_CLIENT_SECRET", "").strip(),
        youtube_refresh_token=os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip(),
        youtube_privacy_status=privacy,
        youtube_publish_time_utc=os.getenv("YOUTUBE_PUBLISH_TIME_UTC", "20:00").strip(),
        youtube_daily_quota_limit=max(1600, int(os.getenv("YOUTUBE_DAILY_QUOTA_LIMIT", "4800"))),
        youtube_synthetic_media=os.getenv("YOUTUBE_SYNTHETIC_MEDIA", "false").strip().lower() in {"1", "true", "yes"},
        youtube_public_stats_viewable=os.getenv("YOUTUBE_PUBLIC_STATS_VIEWABLE", "false").strip().lower() in {"1", "true", "yes"},
        telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", "").strip(),
        telegram_chat_id=primary_telegram_chat,
        telegram_extra_chat_ids=extra_telegram_chats,
        pexels_api_key=os.getenv("PEXELS_API_KEY", "").strip(),
        pixabay_api_key=os.getenv("PIXABAY_API_KEY", "").strip(),
        kokoro_voice_pool=[
            v.strip()
            for v in os.getenv(
                "KOKORO_VOICE_POOL", "am_michael"
            ).split(",")
            if v.strip()
        ],
        remotion_concurrency=max(1, int(os.getenv("REMOTION_CONCURRENCY", "2"))),
        fps=30,
        dry_run=os.getenv("DRY_RUN", "false").strip().lower() in {"1", "true", "yes"},
        youtube_upload_enabled=os.getenv("YOUTUBE_UPLOAD_ENABLED", "false").strip().lower()
        in {"1", "true", "yes"},
    )
