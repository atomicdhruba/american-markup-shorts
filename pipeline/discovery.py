"""Grounded US Business, Fintech & Consumer Tech topic discovery with US-RPM ranking."""

from __future__ import annotations

import hashlib
import re
from html import unescape
from typing import Iterable

import feedparser
import httpx

from .models import TopicCandidate

# Live-verified HTTP 200 US business, consumer economics, fintech & tech feeds
CURATED_US_FEEDS: list[tuple[str, str]] = [
    ("CNBC Business", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147"),
    ("CNBC Tech", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910"),
    ("CNBC Finance", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664"),
    ("NPR Business", "https://feeds.npr.org/1006/rss.xml"),
    ("NPR Planet Money", "https://feeds.npr.org/510289/podcast.xml"),
    ("Fast Company", "https://www.fastcompany.com/latest/rss"),
    ("MarketWatch Top", "https://feeds.content.dowjones.io/public/rss/mw_topstories"),
]

# High-RPM US Consumer Economics, Fintech & Tech Business evergreen bank
EVERGREEN_BANK: list[TopicCandidate] = [
    TopicCandidate(
        slug="evergreen-costco-membership-model",
        title="Why Costco Doesn't Care About Making Profit on Groceries",
        source_name="US Business Case Bank",
        source_url="https://investor.costco.com/",
        summary=(
            "Costco caps markups around 14-15% and keeps its $1.50 hot dog combo unchanged "
            "because high-margin annual membership fees and over 90% renewal rates generate "
            "the majority of its operating profit."
        ),
        keywords=["costco", "membership", "retail", "pricing", "profit"],
    ),
    TopicCandidate(
        slug="evergreen-starbucks-stored-float-bank",
        title="How Starbucks Quietly Operates Like a Billion-Dollar Bank",
        source_name="US Business Case Bank",
        source_url="https://investor.starbucks.com/",
        summary=(
            "Customers load over $1 billion onto Starbucks gift cards and app balances, giving "
            "the company an interest-free cash float plus millions in unredeemed breakage revenue "
            "before anyone even buys coffee."
        ),
        keywords=["starbucks", "gift", "cards", "float", "fintech"],
    ),
    TopicCandidate(
        slug="evergreen-credit-card-interchange-fees",
        title="Who Actually Pays for Your 2% Cash Back Credit Card Rewards",
        source_name="US Business Case Bank",
        source_url="https://www.federalreserve.gov/",
        summary=(
            "Every time a US shopper swipes a rewards card, merchants pay roughly 1.5% to 3.5% in "
            "interchange fees—costs retailers bake into everyday prices for both card and cash buyers."
        ),
        keywords=["credit", "card", "rewards", "interchange", "fees"],
    ),
    TopicCandidate(
        slug="evergreen-stripe-fraud-40ms",
        title="How Stripe Blocks Credit Card Fraud in Under 40 Milliseconds",
        source_name="US Business Case Bank",
        source_url="https://stripe.com/guides/payment-fraud-radar",
        summary=(
            "Stripe Radar evaluates hundreds of signals across billions of US and global card "
            "transactions using gradient-boosted trees and embeddings before checkout lags."
        ),
        keywords=["stripe", "fraud", "payments", "cards", "fintech"],
    ),
    TopicCandidate(
        slug="evergreen-airline-overbooking-math",
        title="Why US Airlines Intentionally Sell More Tickets Than Seats",
        source_name="US Business Case Bank",
        source_url="https://www.transportation.gov/individuals/aviation-consumer-protection/bumping-oversales",
        summary=(
            "Airlines use historical no-show probability models to overbook flights by a few seats "
            "and auction travel vouchers when too many passengers show up, protecting thin margins."
        ),
        keywords=["airlines", "overbooking", "pricing", "tickets", "margin"],
    ),
]

US_HIGH_RPM_TERMS = {
    "us", "u.s.", "america", "american", "americans", "costco", "walmart", "amazon",
    "apple", "netflix", "uber", "airbnb", "starbucks", "chase", "visa", "mastercard",
    "stripe", "openai", "nvidia", "tesla", "boeing", "delta", "united", "fed",
    "credit", "card", "bank", "fee", "fees", "price", "prices", "pricing",
    "subscription", "profit", "revenue", "billion", "million", "dollar", "dollars",
    "ai", "fintech", "retail", "consumer", "mortgage", "insurance", "rent",
}

LOW_US_FIT_TERMS = {
    "cricket", "bollywood", "rupee", "lakh", "crore", "kernel", "rust", "linux",
    "compiler", "kubernetes", "debian",
}

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "how", "why",
    "what", "when", "your", "about", "over", "under", "after", "before", "new",
    "ai", "tech", "says", "will", "more", "than",
}


def _clean_html(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw or "")
    text = unescape(re.sub(r"\s+", " ", text)).strip()
    return text[:1200]


def _slugify(text: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:80]
    digest = hashlib.sha1(text.encode("utf-8")).hexdigest()[:6]
    return f"{base}-{digest}"


def _tokenize(text: str) -> set[str]:
    words = set(re.findall(r"[a-z0-9]{3,}", text.lower()))
    return words - STOPWORDS


def score_us_money_appeal(candidate: TopicCandidate) -> float:
    """Rank topics higher when they combine US brands/consumers with money mechanics."""
    blob = f"{candidate.title} {candidate.summary}".lower()
    tokens = set(re.findall(r"[a-z0-9.$]+", blob))
    score = 0.0

    score += 2.0 * len(tokens & US_HIGH_RPM_TERMS)
    score -= 4.0 * len(tokens & LOW_US_FIT_TERMS)

    if re.search(r"\$\s?\d+", blob):
        score += 3.5
    if re.search(r"\b\d+(\.\d+)?%\b", blob):
        score += 2.0
    if any(w in blob for w in ("why ", "how ", "secret", "cost", "actually", "loses", "makes")):
        score += 1.5
    return score


def is_similar_to_recent(candidate: TopicCandidate, recent_rows: Iterable[dict]) -> bool:
    """Reject candidates with >=45% Jaccard keyword overlap against recent stories."""
    cand_tokens = _tokenize(f"{candidate.title} {' '.join(candidate.keywords)}")
    if not cand_tokens:
        return False
    for row in recent_rows:
        if row.get("slug") == candidate.slug:
            return True
        prev_tokens = _tokenize(f"{row.get('title', '')} {' '.join(row.get('keywords') or [])}")
        if not prev_tokens:
            continue
        union = cand_tokens | prev_tokens
        if union and (len(cand_tokens & prev_tokens) / len(union)) >= 0.45:
            return True
    return False


def fetch_candidate_topics(max_per_feed: int = 8) -> list[TopicCandidate]:
    """Fetch fresh US business/tech stories sorted by US consumer & RPM appeal."""
    candidates: list[TopicCandidate] = []
    headers = {"User-Agent": "Mozilla/5.0 (compatible; C1USStudio/1.0)"}
    with httpx.Client(timeout=12.0, follow_redirects=True, headers=headers) as client:
        for source_name, url in CURATED_US_FEEDS:
            try:
                resp = client.get(url)
                resp.raise_for_status()
                parsed = feedparser.parse(resp.text)
                for entry in parsed.entries[:max_per_feed]:
                    title = _clean_html(getattr(entry, "title", ""))
                    link = getattr(entry, "link", "").strip()
                    summary = _clean_html(getattr(entry, "summary", "") or getattr(entry, "description", ""))
                    if len(title) < 12 or not link:
                        continue
                    if not summary:
                        summary = title
                    keywords = sorted(_tokenize(title))[:8]
                    candidates.append(
                        TopicCandidate(
                            slug=_slugify(title),
                            title=title,
                            source_name=source_name,
                            source_url=link,
                            summary=summary,
                            keywords=keywords,
                        )
                    )
            except Exception as exc:
                print(f"[discovery] Warning: feed {source_name} skipped ({exc})")

    candidates.extend(EVERGREEN_BANK)
    candidates.sort(key=score_us_money_appeal, reverse=True)
    return candidates
