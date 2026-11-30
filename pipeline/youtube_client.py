"""YouTube Data API v3 resumable uploader and YouTube Analytics v2 sync client."""

from __future__ import annotations

import time
from datetime import date, timedelta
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


def upload_short(
    *,
    creds: Credentials,
    mp4_path: Path,
    blueprint: ShortBlueprint,
    privacy_status: str = "private",
) -> str:
    """Upload MP4 via resumable videos.insert (1,600 quota units) with exponential backoff."""
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)

    body: dict[str, Any] = {
        "snippet": {
            "title": blueprint.title[:100],
            "description": blueprint.description[:5000],
            "tags": blueprint.tags[:15],
            "categoryId": "28",  # Science & Technology
            "defaultLanguage": "en",
            "defaultAudioLanguage": "en-US",
        },
        "status": {
            "privacyStatus": privacy_status,
            "selfDeclaredMadeForKids": False,
            "containsSyntheticMedia": blueprint.synthetic_media_disclosure,
        },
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
    print(f"[youtube] Uploaded video ID={video_id} privacy={privacy_status}")
    return video_id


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
