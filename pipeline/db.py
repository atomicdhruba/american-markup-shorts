"""Neon Postgres data access layer with cold-start retries, quota stats, and backups."""

from __future__ import annotations

import json
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, TypeVar

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .models import ShortBlueprint, TopicCandidate

T = TypeVar("T")
NEON_FREE_BYTES = 1024 * 1024 * 1024  # 1 GB free tier limit


class NeonDB:
    """Resilient Postgres wrapper tuned for Neon serverless scale-to-zero."""

    def __init__(self, database_url: str, max_retries: int = 3) -> None:
        if not database_url:
            raise ValueError("DATABASE_URL is not configured")
        self.database_url = database_url
        self.max_retries = max(1, max_retries)

    def _connect(self) -> psycopg.Connection[Any]:
        return psycopg.connect(
            self.database_url,
            row_factory=dict_row,
            connect_timeout=15,
        )

    def _run_with_retry(self, fn: Callable[[psycopg.Connection[Any]], T]) -> T:
        """Retry transient cold-start connection errors when Neon wakes from suspend."""
        last_exc: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                with self._connect() as conn:
                    return fn(conn)
            except (psycopg.OperationalError, psycopg.InterfaceError) as exc:
                last_exc = exc
                if attempt >= self.max_retries:
                    break
                time.sleep(0.5 * (2 ** (attempt - 1)))
        assert last_exc is not None
        raise last_exc

    def ensure_schema(self, schema_path: Path) -> None:
        """Apply SQL schema idempotently."""
        sql = schema_path.read_text(encoding="utf-8")

        def _op(conn: psycopg.Connection[Any]) -> None:
            with conn.cursor() as cur:
                cur.execute(sql)
            conn.commit()

        self._run_with_retry(_op)

    def verify_connection(self, schema_path: Path) -> dict[str, Any]:
        """Apply schema and verify live read/write round-trip plus free-tier quota stats."""
        self.ensure_schema(schema_path)

        def _op(conn: psycopg.Connection[Any]) -> dict[str, Any]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        current_database() AS db,
                        version() AS pg_version,
                        pg_size_pretty(pg_database_size(current_database())) AS db_size_pretty,
                        pg_database_size(current_database()) AS db_size_bytes
                    """
                )
                meta = cur.fetchone()
                cur.execute(
                    """
                    SELECT
                        (SELECT COUNT(*)::int FROM topics_history) AS topics,
                        (SELECT COUNT(*)::int FROM videos) AS videos,
                        (SELECT COUNT(*)::int FROM analytics_daily) AS analytics,
                        (SELECT COUNT(*)::int FROM prompt_weights) AS prompt_weights
                    """
                )
                counts = cur.fetchone()
                cur.execute(
                    """
                    INSERT INTO topics_history (slug, title, source_name, source_url, summary, keywords, status)
                    VALUES ('__neon_probe__', 'Connection Probe', 'probe', 'https://neon.tech', 'E2E write/read probe', ARRAY['probe'], 'rejected')
                    ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
                    RETURNING id::text, slug
                    """
                )
                probe_row = cur.fetchone()
            conn.rollback()
            quota_pct = round((meta["db_size_bytes"] / NEON_FREE_BYTES) * 100.0, 2)
            return {
                "database": meta["db"],
                "pg_version": meta["pg_version"].split(",")[0],
                "db_size": meta["db_size_pretty"],
                "free_quota_used_pct": quota_pct,
                "row_counts": counts,
                "write_read_probe_slug": probe_row["slug"],
            }

        return self._run_with_retry(_op)

    def get_video_by_run_id(self, run_id: str) -> dict[str, Any] | None:
        """Return existing video row for idempotency checks."""
        def _op(conn: psycopg.Connection[Any]) -> dict[str, Any] | None:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM videos WHERE run_id = %s", (run_id,))
                return cur.fetchone()

        return self._run_with_retry(_op)

    def get_recent_topic_slugs_and_titles(self, limit: int = 300) -> list[dict[str, str]]:
        """Fetch recent topics to prevent repeating subjects."""
        def _op(conn: psycopg.Connection[Any]) -> list[dict[str, str]]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT slug, title, keywords
                    FROM topics_history
                    ORDER BY discovered_at DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
                return cur.fetchall()

        return self._run_with_retry(_op)

    def insert_topic_if_new(self, topic: TopicCandidate, status: str = "queued") -> str | None:
        """Insert candidate topic if slug doesn't exist; returns topic UUID or None."""
        def _op(conn: psycopg.Connection[Any]) -> str | None:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO topics_history (slug, title, source_name, source_url, summary, keywords, status)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (slug) DO NOTHING
                    RETURNING id::text
                    """,
                    (
                        topic.slug,
                        topic.title,
                        topic.source_name,
                        topic.source_url,
                        topic.summary,
                        topic.keywords,
                        status,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row["id"] if row else None

        return self._run_with_retry(_op)

    def mark_topic_status(self, topic_id: str, status: str, reason: str | None = None) -> None:
        """Update topic status ('used', 'rejected', 'failed')."""
        def _op(conn: psycopg.Connection[Any]) -> None:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE topics_history
                    SET status = %s,
                        rejection_reason = %s,
                        used_at = CASE WHEN %s = 'used' THEN NOW() ELSE used_at END
                    WHERE id = %s::uuid
                    """,
                    (status, reason, status, topic_id),
                )
            conn.commit()

        self._run_with_retry(_op)

    def prune_stale_rejected_topics(self, days: int = 90) -> int:
        """Delete old rejected/failed topic rows to keep Neon storage lean."""
        def _op(conn: psycopg.Connection[Any]) -> int:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    DELETE FROM topics_history
                    WHERE status IN ('rejected', 'failed')
                      AND discovered_at < NOW() - (%s || ' days')::interval
                    """,
                    (days,),
                )
                deleted = cur.rowcount or 0
            conn.commit()
            return deleted

        return self._run_with_retry(_op)

    def get_prompt_weights(self) -> dict[str, dict[str, float]]:
        """Load adaptive weights for hook styles, visual variants, and sub-niches."""
        def _op(conn: psycopg.Connection[Any]) -> dict[str, dict[str, float]]:
            weights: dict[str, dict[str, float]] = {"hook_style": {}, "hook_variant": {}, "sub_niche": {}}
            with conn.cursor() as cur:
                cur.execute("SELECT dimension, label, weight FROM prompt_weights")
                for row in cur.fetchall():
                    weights.setdefault(row["dimension"], {})[row["label"]] = float(row["weight"])
            return weights

        return self._run_with_retry(_op)

    def upsert_video_run(
        self,
        *,
        run_id: str,
        topic_id: str | None,
        blueprint: ShortBlueprint,
        scene_props: dict[str, Any],
        voice_id: str,
        duration_seconds: float,
        publish_status: str,
        youtube_video_id: str | None = None,
        youtube_privacy: str = "private",
        comment_posted: bool = False,
        audio_license_ref: str = "procedural-cc0-self-generated",
        error_message: str | None = None,
    ) -> str:
        """Create or update a daily video record safely."""
        def _op(conn: psycopg.Connection[Any]) -> str:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO videos (
                        run_id, topic_id, hook_style, sub_niche, title, description, tags,
                        pinned_comment, script_json, scene_props_json, voice_id,
                        duration_seconds, synthetic_media_flag, audio_license_ref, youtube_video_id,
                        youtube_privacy, publish_status, comment_posted, error_message
                    )
                    VALUES (
                        %s, %s::uuid, %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, %s
                    )
                    ON CONFLICT (run_id) DO UPDATE SET
                        youtube_video_id = COALESCE(EXCLUDED.youtube_video_id, videos.youtube_video_id),
                        youtube_privacy = EXCLUDED.youtube_privacy,
                        publish_status = EXCLUDED.publish_status,
                        synthetic_media_flag = EXCLUDED.synthetic_media_flag,
                        audio_license_ref = EXCLUDED.audio_license_ref,
                        comment_posted = (videos.comment_posted OR EXCLUDED.comment_posted),
                        error_message = EXCLUDED.error_message,
                        updated_at = NOW()
                    RETURNING id::text
                    """,
                    (
                        run_id,
                        topic_id,
                        blueprint.hook_style,
                        blueprint.sub_niche,
                        blueprint.title,
                        blueprint.description,
                        blueprint.tags,
                        blueprint.pinned_comment,
                        Jsonb(blueprint.model_dump()),
                        Jsonb(scene_props),
                        voice_id,
                        duration_seconds,
                        blueprint.synthetic_media_disclosure,
                        audio_license_ref,
                        youtube_video_id,
                        youtube_privacy,
                        publish_status,
                        comment_posted,
                        error_message,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row["id"]

        return self._run_with_retry(_op)

    def get_videos_pending_comment(self, days: int = 7) -> list[dict[str, Any]]:
        """List recent uploaded videos whose pinned engagement comment has not been posted."""
        def _op(conn: psycopg.Connection[Any]) -> list[dict[str, Any]]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id::text, youtube_video_id, pinned_comment, publish_status
                    FROM videos
                    WHERE youtube_video_id IS NOT NULL
                      AND comment_posted = FALSE
                      AND COALESCE(pinned_comment, '') <> ''
                      AND created_at >= NOW() - (%s || ' days')::interval
                    ORDER BY created_at DESC
                    """,
                    (days,),
                )
                return cur.fetchall()

        return self._run_with_retry(_op)

    def get_scheduled_video_ids(self, days: int = 14) -> list[str]:
        """List recent YouTube video IDs currently marked as scheduled in Neon."""
        def _op(conn: psycopg.Connection[Any]) -> list[str]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT youtube_video_id
                    FROM videos
                    WHERE youtube_video_id IS NOT NULL
                      AND publish_status = 'scheduled'
                      AND created_at >= NOW() - (%s || ' days')::interval
                    ORDER BY created_at DESC
                    LIMIT 50
                    """,
                    (days,),
                )
                return [str(r["youtube_video_id"]) for r in cur.fetchall() if r.get("youtube_video_id")]

        return self._run_with_retry(_op)

    def mark_comment_posted(self, video_uuid: str, *, mark_published: bool = False) -> None:
        """Record that the top engagement comment was posted (and optionally sync status)."""
        def _op(conn: psycopg.Connection[Any]) -> None:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE videos
                    SET comment_posted = TRUE,
                        publish_status = CASE WHEN %s THEN 'published' ELSE publish_status END,
                        youtube_privacy = CASE WHEN %s THEN 'public' ELSE youtube_privacy END,
                        updated_at = NOW()
                    WHERE id = %s::uuid
                    """,
                    (mark_published, mark_published, video_uuid),
                )
            conn.commit()

        self._run_with_retry(_op)

    def get_uploaded_videos_for_analytics(self, days: int = 30) -> list[dict[str, Any]]:
        """List recent YouTube video IDs to fetch retention analytics."""
        def _op(conn: psycopg.Connection[Any]) -> list[dict[str, Any]]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id::text, run_id, title, description, youtube_video_id, hook_style, sub_niche,
                           duration_seconds, scene_props_json
                    FROM videos
                    WHERE youtube_video_id IS NOT NULL
                      AND created_at >= NOW() - (%s || ' days')::interval
                    ORDER BY created_at DESC
                    """,
                    (days,),
                )
                return cur.fetchall()

        return self._run_with_retry(_op)

    def mark_synthetic_media_flag(self, youtube_video_id: str, flag: bool) -> None:
        """Sync stored synthetic_media_flag after updating an uploaded YouTube video."""
        def _op(conn: psycopg.Connection[Any]) -> None:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE videos
                    SET synthetic_media_flag = %s,
                        updated_at = NOW()
                    WHERE youtube_video_id = %s
                    """,
                    (flag, youtube_video_id),
                )
            conn.commit()

        self._run_with_retry(_op)

    def upsert_analytics_snapshot(
        self,
        *,
        video_id: str,
        snapshot_date: date,
        metrics: dict[str, Any],
    ) -> None:
        """Persist daily analytics snapshot."""
        def _op(conn: psycopg.Connection[Any]) -> None:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO analytics_daily (
                        video_id, snapshot_date, views, estimated_minutes,
                        avg_view_duration_s, avg_pct_viewed, likes, comments, shares, subs_gained
                    )
                    VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
                        views = EXCLUDED.views,
                        estimated_minutes = EXCLUDED.estimated_minutes,
                        avg_view_duration_s = EXCLUDED.avg_view_duration_s,
                        avg_pct_viewed = EXCLUDED.avg_pct_viewed,
                        likes = EXCLUDED.likes,
                        comments = EXCLUDED.comments,
                        shares = EXCLUDED.shares,
                        subs_gained = EXCLUDED.subs_gained
                    """,
                    (
                        video_id,
                        snapshot_date,
                        int(metrics.get("views", 0)),
                        float(metrics.get("estimatedMinutesWatched", 0.0)),
                        float(metrics.get("averageViewDuration", 0.0)),
                        float(metrics.get("averageViewPercentage", 0.0)),
                        int(metrics.get("likes", 0)),
                        int(metrics.get("comments", 0)),
                        int(metrics.get("shares", 0)),
                        int(metrics.get("subscribersGained", 0)),
                    ),
                )
            conn.commit()

        self._run_with_retry(_op)

    def recompute_prompt_weights(self) -> list[dict[str, Any]]:
        """Update prompt_weights based on average percentage viewed across recent Shorts."""
        def _op(conn: psycopg.Connection[Any]) -> list[dict[str, Any]]:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    WITH latest AS (
                        SELECT DISTINCT ON (video_id)
                            video_id, views, avg_pct_viewed
                        FROM analytics_daily
                        ORDER BY video_id, snapshot_date DESC
                    ),
                    hook_stats AS (
                        SELECT 'hook_style' AS dimension, v.hook_style AS label,
                               COUNT(*)::int AS cnt,
                               AVG(l.avg_pct_viewed) AS avg_ret
                        FROM videos v
                        JOIN latest l ON l.video_id = v.id
                        WHERE l.views >= 50
                        GROUP BY v.hook_style
                    ),
                    niche_stats AS (
                        SELECT 'sub_niche' AS dimension, v.sub_niche AS label,
                               COUNT(*)::int AS cnt,
                               AVG(l.avg_pct_viewed) AS avg_ret
                        FROM videos v
                        JOIN latest l ON l.video_id = v.id
                        WHERE l.views >= 50
                        GROUP BY v.sub_niche
                    ),
                    variant_stats AS (
                        SELECT 'hook_variant' AS dimension,
                               COALESCE(NULLIF(v.script_json->'scenes'->0->>'hook_variant', ''), 'spotlight_stat') AS label,
                               COUNT(*)::int AS cnt,
                               AVG(l.avg_pct_viewed) AS avg_ret
                        FROM videos v
                        JOIN latest l ON l.video_id = v.id
                        WHERE l.views >= 50
                        GROUP BY COALESCE(NULLIF(v.script_json->'scenes'->0->>'hook_variant', ''), 'spotlight_stat')
                    ),
                    combined AS (
                        SELECT * FROM hook_stats
                        UNION ALL
                        SELECT * FROM niche_stats
                        UNION ALL
                        SELECT * FROM variant_stats
                    )
                    INSERT INTO prompt_weights (dimension, label, sample_count, avg_retention, weight)
                    SELECT c.dimension, c.label, c.cnt, c.avg_ret,
                           GREATEST(0.6, LEAST(2.0, c.avg_ret / 75.0))
                    FROM combined c
                    ON CONFLICT (dimension, label) DO UPDATE SET
                        sample_count = EXCLUDED.sample_count,
                        avg_retention = EXCLUDED.avg_retention,
                        weight = EXCLUDED.weight,
                        updated_at = NOW()
                    RETURNING dimension, label, weight, avg_retention, sample_count
                    """
                )
                updated = cur.fetchall()
            conn.commit()
            return updated

        return self._run_with_retry(_op)

    def get_daily_quota_usage(self, usage_date: date) -> dict[str, int]:
        """Return recorded YouTube Data API quota units and upload count for usage_date."""
        def _op(conn: psycopg.Connection[Any]) -> dict[str, int]:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT units_used, uploads_count FROM quota_usage WHERE usage_date = %s",
                    (usage_date,),
                )
                row = cur.fetchone()
                return (
                    {"units_used": int(row["units_used"]), "uploads_count": int(row["uploads_count"])}
                    if row
                    else {"units_used": 0, "uploads_count": 0}
                )

        return self._run_with_retry(_op)

    def record_quota_usage(self, usage_date: date, units: int, *, is_upload: bool = False) -> int:
        """Atomically increment daily YouTube Data API quota usage and return new total."""
        def _op(conn: psycopg.Connection[Any]) -> int:
            upload_inc = 1 if is_upload else 0
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO quota_usage (usage_date, units_used, uploads_count)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (usage_date) DO UPDATE SET
                        units_used = quota_usage.units_used + EXCLUDED.units_used,
                        uploads_count = quota_usage.uploads_count + EXCLUDED.uploads_count,
                        updated_at = NOW()
                    RETURNING units_used
                    """,
                    (usage_date, max(0, units), upload_inc),
                )
                row = cur.fetchone()
            conn.commit()
            return int(row["units_used"])

        return self._run_with_retry(_op)

    def export_backup(self, output_path: Path) -> Path:
        """Export all Neon tables to a portable JSON backup file."""
        output_path.parent.mkdir(parents=True, exist_ok=True)
        tables = ["topics_history", "videos", "analytics_daily", "prompt_weights", "quota_usage"]

        def _op(conn: psycopg.Connection[Any]) -> dict[str, Any]:
            dump: dict[str, Any] = {
                "exported_at": datetime.now(timezone.utc).isoformat(),
                "tables": {},
            }
            with conn.cursor() as cur:
                for table in tables:
                    cur.execute(f"SELECT * FROM {table}")  # noqa: S608 - fixed allowlist
                    dump["tables"][table] = cur.fetchall()
            return dump

        dump = self._run_with_retry(_op)
        output_path.write_text(json.dumps(dump, default=str, indent=2), encoding="utf-8")
        return output_path
