"""Fast CI precheck to skip expensive renders when a run_id is already uploaded."""

from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


def compute_run_id(
    *,
    longform: bool = False,
    custom_run_id: str = "",
    now: datetime | None = None,
) -> str:
    """Compute the deterministic run_id matching pipeline.main conventions."""
    clean = custom_run_id.strip()
    if clean:
        return clean
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    prefix = "deep-" if longform else ""
    return f"{prefix}{current.strftime('%Y-%m-%d')}"


def check_should_run(
    database_url: str,
    run_id: str,
    *,
    dry_run: bool = False,
    force: bool = False,
) -> tuple[bool, str]:
    """Return (should_run, reason), failing open on transient DB errors."""
    if dry_run:
        return True, "dry_run requested"
    if force:
        return True, "force rerun requested"
    if not database_url:
        return True, "DATABASE_URL missing; defaulting to run"

    try:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(database_url, row_factory=dict_row, connect_timeout=10) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT youtube_video_id, publish_status FROM videos WHERE run_id = %s",
                    (run_id,),
                )
                row = cur.fetchone()
    except Exception as exc:
        return True, f"precheck DB lookup failed ({type(exc).__name__}); failing open"

    if row and row.get("youtube_video_id"):
        return (
            False,
            f"already uploaded run_id={run_id} (youtube_video_id={row['youtube_video_id']}, status={row.get('publish_status')})",
        )
    return True, f"run_id={run_id} pending upload"


def _write_github_outputs(output_path: str, *, should_run: bool, run_id: str) -> None:
    if not output_path:
        return
    path = Path(output_path)
    with path.open("a", encoding="utf-8") as fh:
        fh.write(f"should_run={'true' if should_run else 'false'}\n")
        fh.write(f"run_id={run_id}\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Precheck whether pipeline run_id still needs execution")
    parser.add_argument("--longform", action="store_true")
    parser.add_argument("--run-id", default="")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)

    run_id = compute_run_id(longform=args.longform, custom_run_id=args.run_id)
    should_run, reason = check_should_run(
        os.environ.get("DATABASE_URL", ""),
        run_id,
        dry_run=args.dry_run,
        force=args.force,
    )
    print(f"[precheck] should_run={should_run} run_id={run_id} ({reason})")
    _write_github_outputs(os.environ.get("GITHUB_OUTPUT", ""), should_run=should_run, run_id=run_id)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
