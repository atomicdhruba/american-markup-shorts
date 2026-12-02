# C-1 (US) — Automated US Tech & AI YouTube Shorts Studio

Risk-hardened, `\$0/month` automated YouTube Shorts pipeline targeting a **US English** audience using **Remotion**, **Kokoro-82M ONNX**, **Gemini 2.5 Flash**, **Neon (Free Postgres)**, **Telegram**, and **GitHub Actions**.

## Architecture

1. **Topic Discovery & 180-Day Dedup (`pipeline/discovery.py`)**: Pulls live tech/AI stories from curated RSS feeds + evergreen backup bank and rejects duplicate topics against Neon PostgreSQL.
2. **Grounded Script + Critic QA (`pipeline/script_generator.py`)**: Uses `gemini-2.5-flash` with strict Pydantic schemas (`ShortBlueprint` + `CriticVerdict`) enforcing 75–115 spoken words, loop closers, zero fabricated metrics, and zero YMYL medical/financial-advice claims.
3. **Free CPU Voiceover (`pipeline/tts_kokoro.py`)**: Synthesizes each scene individually via **Kokoro-82M ONNX** (`Apache-2.0`), extracts word-level `Caption[]` timings, and normalizes audio to `-14 LUFS` with FFmpeg.
4. **Programmatic Motion Graphics (`remotion/`)**: Renders `1080×1920` `30fps` H.264 Shorts across 6 modular kinetic scenes (`HookSplit`, `StatCounter`, `BarChart`, `FlowDiagram`, `CalloutCard`, `LoopCloser`) with Shorts UI safe-zone captions (`@remotion/captions`).
5. **Resumable Upload + Telegram Gate (`pipeline/youtube_client.py`, `pipeline/telegram_notifier.py`)**: Uploads via YouTube Data API v3 (`uploadType=resumable`, `containsSyntheticMedia=false`, default `privacyStatus=private`), then sends the MP4 preview + copy-ready metadata + Studio link to Telegram.
6. **Weekly Self-Optimization (`.github/workflows/weekly_analytics.yml`)**: Syncs YouTube Analytics retention metrics into Neon, updates `prompt_weights`, and archives a full JSON database backup.

---

## Local Setup & Verification

### 1. Python Environment
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r pipeline\requirements.txt
```

### 2. Remotion Studio Dependencies
```powershell
cd remotion
npm ci
npm run lint
```

### 3. Test Offline Demo Render (No API Keys Needed)
This downloads the Kokoro-82M ONNX model (`models/`), generates procedural CC0 SFX (`assets/sfx/`), synthesizes narration, and renders a full `1080×1920` demo Short to `out/`:
```powershell
python -m pipeline.main --demo-render --run-id local-test
```

Preview interactively in Remotion Studio:
```powershell
cd remotion
npm run dev
```

---

## Cloud Deployment Checklist (GitHub Actions + Neon)

1. **Neon Free Postgres (`neon.tech`):**
   - Create a free project (`us-east-2` or `aws-us-east-1`).
   - Run [sql/001_init.sql](sql/001_init.sql) in the Neon SQL Editor (or let the pipeline auto-apply it on first run).
   - Copy the Postgres connection string as `DATABASE_URL`.
2. **Google AI Studio:**
   - Generate a free `GEMINI_API_KEY`.
3. **YouTube OAuth2 (No VPN!):**
   - Create a Google Cloud Project -> enable **YouTube Data API v3** and **YouTube Analytics API**.
   - Create Desktop App OAuth Client credentials (`client_secret.json` in repo root, gitignored).
   - Run once locally:
     ```powershell
     python scripts\bootstrap_youtube_oauth.py
     ```
   - Copy `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN`.
   - **Important:** Keep `YOUTUBE_PRIVACY_STATUS=private` until your Google Cloud project clears the YouTube API Compliance Audit; use the Telegram preview + YouTube Studio mobile app to review & schedule at US peak hours (`11:30 AM – 2:00 PM EST`).
4. **Telegram Bot:**
   - Create a bot via `@BotFather` (`TELEGRAM_BOT_TOKEN`) and fetch your chat ID (`TELEGRAM_CHAT_ID`).
5. **Private GitHub Repo Secrets:**
   - Push to a **private** GitHub repository and add these **Repository Secrets**:
     - `DATABASE_URL`
     - `GEMINI_API_KEY`
     - `YOUTUBE_CLIENT_ID`
     - `YOUTUBE_CLIENT_SECRET`
     - `YOUTUBE_REFRESH_TOKEN`
     - `TELEGRAM_BOT_TOKEN`
     - `TELEGRAM_CHAT_ID`
   - Run **Actions -> Daily US Tech Short -> Run workflow (`dry_run=true`)** first to test end-to-end before enabling live uploads.
