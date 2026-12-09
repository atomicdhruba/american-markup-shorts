"""YouTube Data API v3 resumable uploader and YouTube Analytics v2 sync client."""

from __future__ import annotations

import time
from collections.abc import Iterable
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from googleapiclient.http import MediaFileUpload

from .models import ShortBlueprint

TOKEN_URI = "https://oauth2.googleapis.com/token"
RETRIABLE_STATUS_CODES = {500, 502, 503, 504}
TECH_CATEGORY_SUB_NICHES = {
    "big_tech_money",
    "ai_business_models",
    "ai_architecture",
    "chip_hardware",
    "internet_infrastructure",
}


def resolve_youtube_category_id(sub_niche: str | None) -> str:
    """Route consumer/business explainers to Education (27) and pure tech/AI to Science & Tech (28)."""
    clean = (sub_niche or "").strip().lower()
    return "28" if clean in TECH_CATEGORY_SUB_NICHES else "27"


def build_credentials(client_id: str, client_secret: str, refresh_token: str) -> Credentials:
    """Create auto-refreshing OAuth2 Credentials from stored GitHub Secrets."""
    if not (client_id and client_secret and refresh_token):
        raise ValueError("Missing YouTube OAuth credentials (CLIENT_ID/CLIENT_SECRET/REFRESH_TOKEN)")
    creds = Credentials(
        token=None,
        refresh_token=refresh_token,
        token_uri=TOKEN_URI,
        client_id=client_id,
        client_secret=client_secret,
    )
    creds.refresh(Request())
    return creds


def compute_next_publish_at_utc(
    publish_time_utc: str = "20:00",
    now: datetime | None = None,
    occupied_dates: Iterable[date] | None = None,
) -> str:
    """Return next future ISO 8601 UTC timestamp >= 15 minutes from now, skipping occupied dates."""
    parts = publish_time_utc.strip().split(":")
    hour = int(parts[0])
    minute = int(parts[1]) if len(parts) > 1 else 0
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    target = current.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= current + timedelta(minutes=15):
        target += timedelta(days=1)
    taken = set(occupied_dates or ())
    for _ in range(14):
        if target.date() not in taken:
            break
        target += timedelta(days=1)
    return target.strftime("%Y-%m-%dT%H:%M:%SZ")


def get_scheduled_publish_dates(
    *,
    creds: Credentials,
    video_ids: list[str],
) -> set[date]:
    """Return UTC dates already reserved by private+publishAt YouTube videos (1 quota unit)."""
    clean_ids = [vid.strip() for vid in video_ids if vid and vid.strip()][:50]
    if not clean_ids:
        return set()
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
    try:
        resp = youtube.videos().list(part="status", id=",".join(clean_ids)).execute()
    except HttpError as err:
        print(f"[youtube] Warning: scheduled slot lookup failed (HTTP {err.resp.status})")
        return set()

    occupied: set[date] = set()
    for item in resp.get("items", []):
        st = item.get("status", {})
        publish_at = st.get("publishAt")
        if st.get("privacyStatus") == "private" and publish_at:
            dt = datetime.fromisoformat(str(publish_at).replace("Z", "+00:00")).astimezone(timezone.utc)
            occupied.add(dt.date())
    return occupied


def upload_short(
    *,
    creds: Credentials,
    mp4_path: Path,
    blueprint: ShortBlueprint,
    privacy_status: str = "scheduled",
    publish_time_utc: str = "20:00",
    public_stats_viewable: bool = False,
    occupied_dates: Iterable[date] | None = None,
    category_id: str | None = None,
) -> tuple[str, str | None]:
    """Upload MP4 via resumable videos.insert (1,600 quota units) with optional publishAt."""
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)

    publish_at: str | None = None
    api_privacy = privacy_status
    if privacy_status == "scheduled":
        api_privacy = "private"
        publish_at = compute_next_publish_at_utc(publish_time_utc, occupied_dates=occupied_dates)

    resolved_category = category_id or resolve_youtube_category_id(getattr(blueprint, "sub_niche", None))

    status_payload: dict[str, Any] = {
        "privacyStatus": api_privacy,
        "selfDeclaredMadeForKids": False,
        "containsSyntheticMedia": blueprint.synthetic_media_disclosure,
        "publicStatsViewable": public_stats_viewable,
    }
    if publish_at:
        status_payload["publishAt"] = publish_at

    body: dict[str, Any] = {
        "snippet": {
            "title": blueprint.title[:100],
            "description": blueprint.description[:5000],
            "tags": blueprint.tags[:15],
            "categoryId": resolved_category,
            "defaultLanguage": "en",
            "defaultAudioLanguage": "en-US",
        },
        "status": status_payload,
    }

    media = MediaFileUpload(
        str(mp4_path),
        mimetype="video/mp4",
        chunksize=4 * 1024 * 1024,
        resumable=True,
    )
    request = youtube.videos().insert(
        part="snippet,status",
        body=body,
        media_body=media,
    )

    response = None
    retry = 0
    while response is None:
        try:
            status, response = request.next_chunk()
            if status:
                print(f"[youtube] Upload progress: {int(status.progress() * 100)}%")
        except HttpError as err:
            if err.resp.status in RETRIABLE_STATUS_CODES and retry < 5:
                retry += 1
                wait_s = 2 ** retry
                print(f"[youtube] Retrying chunk after HTTP {err.resp.status} in {wait_s}s...")
                time.sleep(wait_s)
            else:
                raise

    video_id = response["id"]
    print(f"[youtube] Uploaded video ID={video_id} privacy={api_privacy} publishAt={publish_at}")
    return video_id, publish_at


def set_thumbnail(
    *,
    creds: Credentials,
    video_id: str,
    image_path: Path,
) -> bool:
    """Upload custom thumbnail JPEG via thumbnails.set (50 quota units); non-fatal on restriction."""
    if not image_path.exists():
        return False
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
    try:
        media = MediaFileUpload(str(image_path), mimetype="image/jpeg", resumable=False)
        youtube.thumbnails().set(videoId=video_id, media_body=media).execute()
        print(f"[youtube] Uploaded custom thumbnail for video ID={video_id}")
        return True
    except HttpError as err:
        print(f"[youtube] Warning: thumbnail upload skipped for {video_id} (HTTP {err.resp.status})")
        return False


def get_video_privacy_status(
    *,
    creds: Credentials,
    video_id: str,
) -> str | None:
    """Fetch current privacyStatus ('public', 'unlisted', 'private') via videos.list (1 unit)."""
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
    try:
        resp = youtube.videos().list(part="status", id=video_id).execute()
        items = resp.get("items", [])
        if not items:
            return None
        return str(items[0].get("status", {}).get("privacyStatus", "")).lower() or None
    except HttpError as err:
        print(f"[youtube] Warning: privacy check failed for {video_id} (HTTP {err.resp.status})")
        return None


def update_video_status(
    *,
    creds: Credentials,
    video_id: str,
    contains_synthetic_media: bool | None = None,
    public_stats_viewable: bool | None = None,
) -> dict[str, Any]:
    """Update status flags on an existing YouTube video via videos.list + videos.update (51 units)."""
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
    listed = youtube.videos().list(part="status", id=video_id).execute()
    items = listed.get("items", [])
    if not items:
        raise ValueError(f"YouTube video not found: {video_id}")

    cur = items[0].get("status", {})
    next_status: dict[str, Any] = {
        "privacyStatus": cur.get("privacyStatus", "private"),
    }
    for key in ("embeddable", "license", "selfDeclaredMadeForKids", "publicStatsViewable"):
        if key in cur:
            next_status[key] = cur[key]
    if cur.get("privacyStatus") == "private" and cur.get("publishAt"):
        next_status["publishAt"] = cur["publishAt"]
    if contains_synthetic_media is not None:
        next_status["containsSyntheticMedia"] = contains_synthetic_media
    if public_stats_viewable is not None:
        next_status["publicStatsViewable"] = public_stats_viewable

    updated = (
        youtube.videos()
        .update(part="status", body={"id": video_id, "status": next_status})
        .execute()
    )
    res_status = updated.get("status", {})
    print(
        f"[youtube] Updated status for {video_id}: "
        f"containsSyntheticMedia={contains_synthetic_media} "
        f"publicStatsViewable={res_status.get('publicStatsViewable')}"
    )
    return res_status


def post_top_comment(
    *,
    creds: Credentials,
    video_id: str,
    comment_text: str,
) -> bool:
    """Post author's engagement comment on public/unlisted videos via commentThreads.insert (50 units)."""
    clean_text = comment_text.strip()
    if not clean_text:
        return False
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
    for attempt in range(3):
        try:
            youtube.commentThreads().insert(
                part="snippet",
                body={
                    "snippet": {
                        "videoId": video_id,
                        "topLevelComment": {"snippet": {"textOriginal": clean_text[:500]}},
                    }
                },
            ).execute()
            print(f"[youtube] Posted top author comment for video ID={video_id}")
            return True
        except HttpError as err:
            if err.resp.status in RETRIABLE_STATUS_CODES and attempt < 2:
                time.sleep(2 ** (attempt + 1))
                continue
            print(f"[youtube] Warning: top comment skipped for {video_id} (HTTP {err.resp.status}: {err})")
            return False
    return False


def fetch_video_analytics(
    *,
    creds: Credentials,
    youtube_video_ids: list[str],
    days_back: int = 30,
) -> dict[str, dict[str, Any]]:
    """Query YouTube Analytics API v2 for recent Shorts retention metrics."""
    if not youtube_video_ids:
        return {}

    analytics = build("youtubeAnalytics", "v2", credentials=creds, cache_discovery=False)
    end_date = date.today().isoformat()
    start_date = (date.today() - timedelta(days=days_back)).isoformat()

    results: dict[str, dict[str, Any]] = {}
    # Query in batches of 20 video IDs to keep filter URLs compact
    for i in range(0, len(youtube_video_ids), 20):
        batch = youtube_video_ids[i : i + 20]
        resp = (
            analytics.reports()
            .query(
                ids="channel==MINE",
                startDate=start_date,
                endDate=end_date,
                metrics=(
                    "views,estimatedMinutesWatched,averageViewDuration,"
                    "averageViewPercentage,likes,comments,shares,subscribersGained"
                ),
                dimensions="video",
                filters=f"video=={','.join(batch)}",
            )
            .execute()
        )
        headers = [col["name"] for col in resp.get("columnHeaders", [])]
        for row in resp.get("rows", []):
            row_dict = dict(zip(headers, row))
            vid = row_dict.pop("video", None)
            if vid:
                results[vid] = row_dict
    return results
