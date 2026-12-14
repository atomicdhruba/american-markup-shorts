-- Neon Postgres Schema for Automated US Tech & AI Shorts Pipeline
-- Safe for Neon Free Tier (1 GB storage, auto-suspend, pgvector-ready)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Discovered & deduplicated topic queue/history
CREATE TABLE IF NOT EXISTS topics_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    source_name     TEXT NOT NULL,
    source_url      TEXT NOT NULL,
    summary         TEXT NOT NULL,
    keywords        TEXT[] NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'used', 'rejected', 'failed')),
    rejection_reason TEXT,
    discovered_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    used_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_topics_status_discovered
    ON topics_history (status, discovered_at DESC);

-- 2. Rendered & uploaded Shorts (with daily idempotency key run_id)
CREATE TABLE IF NOT EXISTS videos (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id               TEXT NOT NULL UNIQUE, -- e.g. '2026-11-28' or custom manual ID
    topic_id             UUID REFERENCES topics_history(id) ON DELETE SET NULL,
    hook_style           TEXT NOT NULL,
    sub_niche            TEXT NOT NULL,
    title                TEXT NOT NULL,
    description          TEXT NOT NULL,
    tags                 TEXT[] NOT NULL DEFAULT '{}',
    pinned_comment       TEXT NOT NULL,
    script_json          JSONB NOT NULL,
    scene_props_json     JSONB NOT NULL,
    voice_id             TEXT NOT NULL DEFAULT 'af_heart',
    duration_seconds     REAL NOT NULL,
    synthetic_media_flag BOOLEAN NOT NULL DEFAULT FALSE,
    audio_license_ref    TEXT NOT NULL DEFAULT 'procedural-cc0-self-generated',
    youtube_video_id     TEXT,
    youtube_privacy      TEXT NOT NULL DEFAULT 'private',
    publish_status       TEXT NOT NULL DEFAULT 'pending'
                         CHECK (publish_status IN ('pending', 'rendered', 'uploaded_private', 'scheduled', 'published', 'failed')),
    comment_posted       BOOLEAN NOT NULL DEFAULT FALSE,
    error_message        TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE videos ADD COLUMN IF NOT EXISTS comment_posted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE videos DROP CONSTRAINT IF EXISTS videos_publish_status_check;
ALTER TABLE videos ADD CONSTRAINT videos_publish_status_check
    CHECK (publish_status IN ('pending', 'rendered', 'uploaded_private', 'scheduled', 'published', 'failed'));

CREATE INDEX IF NOT EXISTS idx_videos_publish_created
    ON videos (publish_status, created_at DESC);

CREATE OR REPLACE FUNCTION set_videos_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_videos_updated_at ON videos;
CREATE TRIGGER trg_videos_updated_at
    BEFORE UPDATE ON videos
    FOR EACH ROW
    EXECUTE FUNCTION set_videos_updated_at();

-- 3. Daily/weekly YouTube Analytics snapshots for self-optimization
CREATE TABLE IF NOT EXISTS analytics_daily (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    video_id             UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    snapshot_date        DATE NOT NULL,
    views                INTEGER NOT NULL DEFAULT 0,
    estimated_minutes    REAL NOT NULL DEFAULT 0,
    avg_view_duration_s  REAL NOT NULL DEFAULT 0,
    avg_pct_viewed       REAL NOT NULL DEFAULT 0,
    likes                INTEGER NOT NULL DEFAULT 0,
    comments             INTEGER NOT NULL DEFAULT 0,
    shares               INTEGER NOT NULL DEFAULT 0,
    subs_gained          INTEGER NOT NULL DEFAULT 0,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (video_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_analytics_snapshot_date
    ON analytics_daily (snapshot_date DESC);

-- 4. Adaptive prompt weights driven by weekly analytics
CREATE TABLE IF NOT EXISTS prompt_weights (
    id              SERIAL PRIMARY KEY,
    dimension       TEXT NOT NULL CHECK (dimension IN ('hook_style', 'sub_niche', 'hook_variant')),
    label           TEXT NOT NULL,
    weight          REAL NOT NULL DEFAULT 1.0,
    sample_count    INTEGER NOT NULL DEFAULT 0,
    avg_retention   REAL NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (dimension, label)
);

ALTER TABLE prompt_weights DROP CONSTRAINT IF EXISTS prompt_weights_dimension_check;
ALTER TABLE prompt_weights ADD CONSTRAINT prompt_weights_dimension_check
    CHECK (dimension IN ('hook_style', 'sub_niche', 'hook_variant'));

-- Seed initial weights prioritizing high-RPM US Business, Money & Consumer Tech
INSERT INTO prompt_weights (dimension, label, weight) VALUES
    ('hook_style', 'contrarian_myth', 1.3),
    ('hook_style', 'shock_metric', 1.3),
    ('hook_style', 'hidden_mechanism', 1.2),
    ('hook_style', 'costly_mistake', 1.2),
    ('hook_variant', 'price_shock', 1.2),
    ('hook_variant', 'receipt_zoom', 1.2),
    ('hook_variant', 'split_stack', 1.2),
    ('hook_variant', 'spotlight_stat', 1.2),
    ('sub_niche', 'us_business_money', 1.4),
    ('sub_niche', 'consumer_economics', 1.4),
    ('sub_niche', 'fintech_and_cards', 1.3),
    ('sub_niche', 'ai_business_models', 1.2),
    ('sub_niche', 'big_tech_money', 1.2),
    ('sub_niche', 'ai_architecture', 0.8),
    ('sub_niche', 'internet_infrastructure', 0.8),
    ('sub_niche', 'chip_hardware', 0.8)
ON CONFLICT (dimension, label) DO NOTHING;

-- 5. Daily YouTube Data API v3 quota ledger
CREATE TABLE IF NOT EXISTS quota_usage (
    usage_date    DATE PRIMARY KEY,
    units_used    INTEGER NOT NULL DEFAULT 0,
    uploads_count INTEGER NOT NULL DEFAULT 0,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
