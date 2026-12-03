"""One-time local OAuth 2.0 helper to generate YOUTUBE_REFRESH_TOKEN for CI/CD."""

from __future__ import annotations

import json
import os
from pathlib import Path

from dotenv import load_dotenv
from google_auth_oauthlib.flow import InstalledAppFlow

SCOPES = [
    "https://www.googleapis.com/auth/youtube",
    "https://www.googleapis.com/auth/youtube.force-ssl",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
]


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    load_dotenv(root / ".env")

    client_secret_file = root / "client_secret.json"
    if client_secret_file.exists():
        flow = InstalledAppFlow.from_client_secrets_file(str(client_secret_file), SCOPES)
    else:
        cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
        csec = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
        if not cid or not csec:
            raise SystemExit(
                "Provide client_secret.json in project root OR set YOUTUBE_CLIENT_ID and "
                "YOUTUBE_CLIENT_SECRET in .env first."
            )
        client_config = {
            "installed": {
                "client_id": cid,
                "client_secret": csec,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "redirect_uris": ["http://localhost"],
            }
        }
        flow = InstalledAppFlow.from_client_config(client_config, SCOPES)

    creds = flow.run_local_server(port=0, access_type="offline", prompt="consent")
    print("\n=== COPY THESE TO .env AND GITHUB SECRETS ===")
    print(f"YOUTUBE_CLIENT_ID={creds.client_id}")
    print(f"YOUTUBE_CLIENT_SECRET={creds.client_secret}")
    print(f"YOUTUBE_REFRESH_TOKEN={creds.refresh_token}")

    out_token = root / "token.json"
    out_token.write_text(
        json.dumps(
            {
                "client_id": creds.client_id,
                "client_secret": creds.client_secret,
                "refresh_token": creds.refresh_token,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nAlso saved locally (gitignored) to {out_token}")


if __name__ == "__main__":
    main()
