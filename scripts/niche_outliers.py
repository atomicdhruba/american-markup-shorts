"""Find competitor outlier videos by channel-median multiple or audit own retention curves."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

import dotenv
from googleapiclient.discovery import build

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline.config import load_settings
from pipeline.db import NeonDB
from pipeline.packaging_linter import rank_media_outliers
from pipeline.youtube_client import (
    analyze_retention_against_scenes,
    build_credentials,
    fetch_video_retention_curve,
)


def _fetch_channel_public_videos(youtube: Any, handle_or_id: str, *, max_videos: int = 25) -> list[dict[str, Any]]:
    clean = handle_or_id.strip()
    if not clean:
        return []
    ch_resp = (
        youtube.channels().list(part="snippet,contentDetails", id=clean).execute(num_retries=3)
        if (clean.startswith("UC") and len(clean) >= 20)
        else youtube.channels()
        .list(part="snippet,contentDetails", forHandle=(clean if clean.startswith("@") else f"@{clean}"))
        .execute(num_retries=3)
    )
    items = ch_resp.get("items") or []
    if not items:
        return []
    ch_title = str(items[0]["snippet"]["title"])
    uploads_pl = str(items[0]["contentDetails"]["relatedPlaylists"]["uploads"])
    pl_resp = (
        youtube.playlistItems()
        .list(
            part="contentDetails",
            playlistId=uploads_pl,
            maxResults=min(50, max(4, max_videos)),
        )
        .execute(num_retries=3)
    )
    vid_ids = [r["contentDetails"]["videoId"] for r in pl_resp.get("items") or []]
    if not vid_ids:
        return []

    v_resp = youtube.videos().list(part="snippet,statistics", id=",".join(vid_ids[:50])).execute(num_retries=3)
    rows: list[dict[str, Any]] = []
    for item in v_resp.get("items") or []:
        vid = item["id"]
        rows.append(
            {
                "channel": ch_title,
                "title": str(item["snippet"]["title"]),
                "views": int(item.get("statistics", {}).get("viewCount") or 0),
                "url": f"https://www.youtube.com/watch?v={vid}",
            }
        )
    return rows


def _parse_iso_duration_s(raw: str) -> float:
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", (raw or "").strip())
    if not m:
        return 0.0
    h, m_val, s = (int(x or 0) for x in m.groups())
    return float(h * 3600 + m_val * 60 + s)


def _run_own_retention_audit(*, days: int, limit: int, as_json: bool) -> int:
    dotenv.load_dotenv(ROOT / ".env")
    cfg = load_settings()
    creds = build_credentials(cfg.youtube_client_id, cfg.youtube_client_secret, cfg.youtube_refresh_token)
    yt = build("youtube", "v3", credentials=creds, cache_discovery=False)

    db_by_yt: dict[str, dict[str, Any]] = {}
    db_by_title: dict[str, dict[str, Any]] = {}
    if cfg.database_url:
        try:
            db = NeonDB(cfg.database_url)
            def _load_rows(conn: Any) -> list[dict[str, Any]]:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT title, youtube_video_id, duration_seconds, scene_props_json
                        FROM videos
                        WHERE created_at >= NOW() - (%s || ' days')::interval
                        ORDER BY created_at DESC
                        """,
                        (max(days, 30),),
                    )
                    return cur.fetchall()

            for row in db._run_with_retry(_load_rows):
                if row.get("youtube_video_id"):
                    db_by_yt[str(row["youtube_video_id"])] = row
                clean_t = str(row.get("title") or "").strip().lower()
                if clean_t and clean_t not in db_by_title:
                    db_by_title[clean_t] = row
        except Exception as exc:
            print(f"[retention-audit] Neon DB scene lookup skipped ({type(exc).__name__})")

    ch = yt.channels().list(part="contentDetails", mine=True).execute(num_retries=3)
    uploads_pl = ch["items"][0]["contentDetails"]["relatedPlaylists"]["uploads"]
    pl = yt.playlistItems().list(part="contentDetails", playlistId=uploads_pl, maxResults=25).execute(num_retries=3)
    vids = [r["contentDetails"]["videoId"] for r in pl.get("items") or []]
    vinfo = yt.videos().list(part="snippet,statistics,contentDetails", id=",".join(vids)).execute(num_retries=3)

    candidates = sorted(
        vinfo.get("items") or [],
        key=lambda v: int(v.get("statistics", {}).get("viewCount") or 0),
        reverse=True,
    )

    reports: list[dict[str, Any]] = []
    for item in candidates[:limit]:
        vid = item["id"]
        title = str(item["snippet"]["title"])
        views = int(item.get("statistics", {}).get("viewCount") or 0)
        if views < 20:
            continue
        db_row = db_by_yt.get(vid) or db_by_title.get(title.strip().lower(), {})
        dur_s = db_row.get("duration_seconds") or _parse_iso_duration_s(
            str(item.get("contentDetails", {}).get("duration") or "")
        )
        curve = fetch_video_retention_curve(creds=creds, youtube_video_id=vid, days_back=days)
        analysis = analyze_retention_against_scenes(
            curve,
            scene_props=db_row.get("scene_props_json"),
            duration_seconds=dur_s,
        )
        reports.append({"video_id": vid, "title": title, "views": views, **analysis})

    if as_json:
        print(json.dumps(reports, indent=2))
        return 0

    for rep in reports:
        print(f"\n[{rep['video_id']}] {rep['title']} ({rep['views']} views)")
        print(
            f"  Start: {rep['start_pct']}% -> End: {rep['end_pct']}% | "
            f"Hook leak: {rep['hook_leak_pct']}% | Slide: {rep['slide_per_pct']}%/bin | Diagnosis: {rep['diagnosis']}"
        )
        print(f"  Action: {rep['recommendation']}")
        for c in rep["cliffs"]:
            loc = f"{c['at_seconds']}s" if c["at_seconds"] is not None else f"{c['from_pct']}%"
            sc_desc = f" [Scene {c['scene_index']} {c['scene_type']}]" if c["scene_index"] is not None else ""
            excerpt = f' "{c["excerpt"]}"' if c["excerpt"] else ""
            print(f"    Cliff -{c['lost_pct']}% at {loc}{sc_desc}{excerpt}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Channel-median outlier ranker & per-scene retention diagnostic")
    parser.add_argument("--input", type=Path, help="Path to collected JSON video list")
    parser.add_argument("--channels", nargs="*", help="Public YouTube @handles or UC channel IDs via YouTube Data API")
    parser.add_argument("--max-videos", type=int, default=25, help="Videos per channel when querying YouTube API")
    parser.add_argument("--min", type=float, default=1.5, dest="min_multiple", help="Minimum median multiple")
    parser.add_argument("--analyze-own", action="store_true", help="Inspect own uploaded videos' retention curves")
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--limit", type=int, default=6)
    parser.add_argument("--json", action="store_true", dest="as_json")
    args = parser.parse_args(argv)

    if args.analyze_own:
        return _run_own_retention_audit(days=args.days, limit=args.limit, as_json=args.as_json)

    videos: list[dict[str, Any]] = []
    if args.input and args.input.exists():
        raw = json.loads(args.input.read_text(encoding="utf-8"))
        videos = raw.get("videos", []) if isinstance(raw, dict) else list(raw)
    elif args.channels:
        dotenv.load_dotenv(ROOT / ".env")
        cfg = load_settings()
        creds = build_credentials(cfg.youtube_client_id, cfg.youtube_client_secret, cfg.youtube_refresh_token)
        youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
        for handle in args.channels:
            videos.extend(_fetch_channel_public_videos(youtube, handle, max_videos=args.max_videos))
    else:
        parser.print_help()
        return 1

    ranked = rank_media_outliers(videos, min_multiple=args.min_multiple)
    if args.as_json:
        print(json.dumps(ranked, indent=2))
        return 0

    print(f"\nScanned {ranked['total_scanned']} videos across {ranked['channels_scanned']} channel(s) (>= {args.min_multiple}x median):\n")
    for row in ranked["outliers"][:20]:
        print(f"  {row['multiple']:5.2f}x  {row['views']:>9,} vs {row['median']:>8,} med | {row['channel'][:20]:<20} | {row['title'][:58]}")
        print(f"          Formula: {row['formula']}")
    if ranked["formula_counts"]:
        print("\nTop formulas among outliers:")
        for name, cnt in ranked["formula_counts"].items():
            print(f"  {cnt:2d}x  {name}")
    if ranked["skipped_thin_channels"]:
        skipped = ", ".join(f"{s['channel']} ({s['count']})" for s in ranked["skipped_thin_channels"][:6])
        print(f"\nSkipped thin channels (<4 videos): {skipped}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
