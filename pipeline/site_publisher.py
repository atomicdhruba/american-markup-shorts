"""Automated static US Business Newsroom publisher for americanmarkup.site."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from email.utils import format_datetime
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from .models import ShortBlueprint, TopicCandidate

SITE_BASE_URL = "https://americanmarkup.site"

_NICHE_LABELS: dict[str, tuple[str, str]] = {
    "us_business_money": ("US Business", "us-business"),
    "consumer_economics": ("Consumer Econ", "consumer-econ"),
    "fintech_and_cards": ("Fintech", "fintech"),
    "ai_business_models": ("AI Business", "big-tech"),
    "big_tech_money": ("Big Tech", "big-tech"),
    "ai_architecture": ("Tech Infra", "big-tech"),
    "internet_infrastructure": ("Tech Infra", "big-tech"),
    "chip_hardware": ("Semiconductors", "big-tech"),
}


def _safe_https_url(url: str) -> str:
    clean = (url or "").strip()
    return clean if clean.startswith("https://") else f"{SITE_BASE_URL}/"


def _extract_key_stat(blueprint: ShortBlueprint) -> str:
    """Derive a concise tabular figure badge from the Short's scenes."""
    for scene in blueprint.scenes:
        if scene.scene_type == "stat_counter":
            val = f"{scene.target_number:.{scene.decimals}f}"
            return f"{scene.number_prefix}{val}{scene.number_suffix}".strip()
        if scene.scene_type == "hook_split":
            return scene.right_value.strip()
    return "Analysis"


def _extract_takeaway(blueprint: ShortBlueprint) -> str:
    for scene in reversed(blueprint.scenes):
        if scene.scene_type == "loop_closer":
            return scene.payoff_headline.strip()
        if scene.scene_type == "callout_card":
            return scene.highlight_phrase.strip()
    return blueprint.title


def load_news_feed(news_json_path: Path) -> list[dict[str, Any]]:
    if not news_json_path.exists():
        return []
    raw = json.loads(news_json_path.read_text(encoding="utf-8"))
    items = raw.get("items", []) if isinstance(raw, dict) else []
    return [i for i in items if isinstance(i, dict) and i.get("slug")]


def write_rss_xml(items: list[dict[str, Any]], rss_path: Path, base_url: str = SITE_BASE_URL) -> Path:
    """Write RSS 2.0 XML news feed from structured newsroom items."""
    now_rfc = format_datetime(datetime.now(timezone.utc))
    entries: list[str] = []
    for item in items[:30]:
        title = escape(str(item.get("headline", "")))
        dek = escape(str(item.get("dek", "")))
        takeaway = escape(str(item.get("takeaway", "")))
        source_name = escape(str(item.get("source_name", "Primary Source")))
        yt_id = str(item.get("youtube_video_id") or "").strip()
        link = (
            f"https://www.youtube.com/watch?v={escape(yt_id)}"
            if re.fullmatch(r"[A-Za-z0-9_-]{6,16}", yt_id)
            else f"{base_url}/news/#{escape(str(item.get('slug', '')))}"
        )
        guid = escape(f"{base_url}/news/{item.get('slug', '')}")
        pub_raw = str(item.get("published_at", ""))[:10]
        try:
            pub_dt = datetime.strptime(pub_raw, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            pub_dt = datetime.now(timezone.utc)
        pub_rfc = format_datetime(pub_dt)
        desc = f"{dek} Key takeaway: {takeaway} (Source: {source_name})".strip()
        entries.append(
            "    <item>\n"
            f"      <title>{title}</title>\n"
            f"      <link>{link}</link>\n"
            f"      <guid isPermaLink=\"false\">{guid}</guid>\n"
            f"      <pubDate>{pub_rfc}</pubDate>\n"
            f"      <category>{escape(str(item.get('category', 'US Business')))}</category>\n"
            f"      <description>{escape(desc)}</description>\n"
            "    </item>"
        )

    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n'
        "  <channel>\n"
        "    <title>The American Markup — US Business &amp; Fintech Wire</title>\n"
        f"    <link>{base_url}/news/</link>\n"
        f"    <atom:link href=\"{base_url}/rss.xml\" rel=\"self\" type=\"application/rss+xml\" />\n"
        "    <description>Daily source-cited dispatches on US pricing mechanics, fintech, and corporate margins.</description>\n"
        "    <language>en-us</language>\n"
        f"    <lastBuildDate>{now_rfc}</lastBuildDate>\n"
        + "\n".join(entries)
        + ("\n" if entries else "")
        + "  </channel>\n"
        "</rss>\n"
    )
    rss_path.parent.mkdir(parents=True, exist_ok=True)
    rss_path.write_text(xml, encoding="utf-8")
    return rss_path


def write_sitemap_xml(sitemap_path: Path, lastmod: str, base_url: str = SITE_BASE_URL) -> Path:
    """Write XML sitemap covering public newsroom & legal compliance routes."""
    urls = [
        (f"{base_url}/", "daily", "1.0"),
        (f"{base_url}/news/", "daily", "0.9"),
        (f"{base_url}/privacy/", "monthly", "0.4"),
        (f"{base_url}/terms/", "monthly", "0.3"),
        (f"{base_url}/rss.xml", "daily", "0.5"),
    ]
    blocks = "\n".join(
        f"  <url>\n    <loc>{loc}</loc>\n    <lastmod>{escape(lastmod)}</lastmod>\n"
        f"    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>\n  </url>"
        for loc, freq, prio in urls
    )
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{blocks}\n"
        "</urlset>\n"
    )
    sitemap_path.parent.mkdir(parents=True, exist_ok=True)
    sitemap_path.write_text(xml, encoding="utf-8")
    return sitemap_path


def publish_news_dispatch(
    *,
    site_dir: Path,
    topic: TopicCandidate,
    blueprint: Any,
    youtube_video_id: str | None,
    published_at: str | None = None,
    video_format: str = "short",
) -> Path:
    """Upsert a newly produced dispatch as a structured news wire entry & rebuild RSS/sitemap."""
    news_json_path = site_dir / "data" / "news.json"
    items = load_news_feed(news_json_path)

    today_iso = (published_at or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]
    cat_label, cat_slug = _NICHE_LABELS.get(blueprint.sub_niche, ("US Business", "us-business"))
    dek_clean = re.sub(r"#\w+", "", blueprint.description).split("Source:")[0].strip()
    dek_clean = re.sub(r"\s+", " ", dek_clean)[:260]

    new_item: dict[str, Any] = {
        "slug": topic.slug,
        "published_at": today_iso,
        "format": video_format,
        "category": cat_label,
        "category_slug": cat_slug,
        "headline": blueprint.title,
        "dek": dek_clean or topic.summary[:220],
        "key_stat": _extract_key_stat(blueprint),
        "takeaway": _extract_takeaway(blueprint),
        "source_name": topic.source_name,
        "source_url": _safe_https_url(topic.source_url),
        "youtube_video_id": youtube_video_id,
        "hook_style": blueprint.hook_style,
    }

    filtered = [it for it in items if it.get("slug") != topic.slug]
    updated = [new_item, *filtered][:100]
    for idx, it in enumerate(updated):
        it["issue_no"] = f"EX-{len(updated) - idx:02d}"

    payload = {
        "brand": "The American Markup",
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "items": updated,
    }
    news_json_path.parent.mkdir(parents=True, exist_ok=True)
    news_json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    write_rss_xml(updated, site_dir / "rss.xml")
    write_sitemap_xml(site_dir / "sitemap.xml", lastmod=today_iso)
    return news_json_path


def sync_site_feeds(site_dir: Path) -> Path:
    """Regenerate RSS 2.0 feed and XML sitemap from current site/data/news.json."""
    news_json_path = site_dir / "data" / "news.json"
    items = load_news_feed(news_json_path)
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    write_rss_xml(items, site_dir / "rss.xml")
    write_sitemap_xml(site_dir / "sitemap.xml", lastmod=today_iso)
    return news_json_path
