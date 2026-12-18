"""Deterministic title+thumbnail packaging linter, spoken hook scorer, and outlier ranker."""

from __future__ import annotations

import re
import statistics
from typing import Any

DESKTOP_TITLE_CUTOFF = 60
MOBILE_TITLE_CUTOFF = 40
HARD_TITLE_LIMIT = 100

VAGUE_HYPE_WORDS = frozenset(
    {
        "amazing",
        "incredible",
        "insane",
        "crazy",
        "huge",
        "massive",
        "ultimate",
        "best",
        "powerful",
        "secret",
        "revolutionary",
        "mindblowing",
        "epic",
        "perfect",
        "complete",
        "everything",
        "biggest",
    }
)

FILLER_SPEECH_WORDS = frozenset(
    {
        "basically",
        "actually",
        "literally",
        "just",
        "really",
        "very",
        "kind",
        "sort",
        "guys",
        "hey",
        "welcome",
        "today",
        "video",
        "subscribe",
        "channel",
    }
)

PACKAGING_STOP_WORDS = frozenset(
    {
        "the",
        "a",
        "an",
        "of",
        "for",
        "to",
        "in",
        "on",
        "and",
        "or",
        "is",
        "are",
        "with",
        "your",
        "you",
        "my",
        "this",
        "that",
        "it",
        "how",
        "what",
        "why",
        "its",
        "their",
    }
)

_CONCRETE_NUM_RE = re.compile(
    r"(?:\$\d[\d,.]*(?:\s?[TBMK]\b|thousand|million|billion|trillion)?|\b\d[\d,.]*\s?(?:%|x|ms|s|m|h|k|b|t|years?|months?|weeks?|days?|hours?|seconds?)?\b)",
    re.IGNORECASE,
)
_YOU_RE = re.compile(r"\b(?:you|your|you're|youre|yourself)\b", re.IGNORECASE)
_STAKES_RE = re.compile(
    r"\b(?:lose|lost|wasting|waste|quit|fail|broke|cost|costs|costing|pay|paying|paid|tax|taxes|fee|fees|markup|overpay|overcharging|risk|before|stop|never|die|dying|dead|bill|bills|trap)\b",
    re.IGNORECASE,
)
_CURIOSITY_RE = re.compile(
    r"\b(?:why|how|what|which|until|before|but|nobody|almost|except|reason|secretly|actually|hides?|hidden|invisible)\b",
    re.IGNORECASE,
)
_SELF_CLOSING_RE = re.compile(r"\b(?:because|so that|which means|therefore)\b", re.IGNORECASE)

HOOK_FORMULA_SPECS: tuple[dict[str, Any], ...] = (
    {
        "id": "the-statistic",
        "name": "The Statistic",
        "match": (r"\b\d+(?:\.\d+)?\s?%", r"\b\d+\s+(?:out of|in)\s+\d+\b", r"\$\d[\d,.]*(?:[TBMK]|billion|million|trillion)?\b"),
    },
    {
        "id": "someone-elses-result",
        "name": "Someone Else's Result",
        "match": (r"\bthis\s+(?:channel|company|brand|store|firm)\b", r"\bwent from\b.*\bto\b", r"\bin\s+(?:one|two|three|\d+)\s+(?:day|week|month|year)s?\b"),
    },
    {
        "id": "the-mistake",
        "name": "The Mistake",
        "match": (r"\byou(?:'re| are)\s+(?:probably\s+|still\s+)?(?:doing|making|paying|losing)\b", r"\bthe\s+(?:mistake|reason)\s+(?:everyone|most people|shoppers|nobody)\b", r"\bstop\s+(?:doing|paying|buying|trusting)\b"),
    },
    {
        "id": "contrarian-flip",
        "name": "Contrarian Flip",
        "match": (r"\beveryone\s+(?:says|thinks|assumes|believes)\b", r"\bis\s+(?:actually\s+)?wrong\b", r"\bnobody\s+(?:tells|talks about)\b"),
    },
    {
        "id": "the-reveal",
        "name": "The Reveal",
        "match": (r"\b(?:i'm|i am)\s+going to show you\b", r"\bhere(?:'s| is)\s+(?:the|exactly|why)\b", r"\bon receipt\b"),
    },
    {
        "id": "the-superlative",
        "name": "The Superlative",
        "match": (r"\bthe\s+(?:best|worst|fastest|easiest|biggest|most expensive|only)\b", r"\bnumber one\b"),
    },
    {
        "id": "the-clock",
        "name": "The Clock",
        "match": (r"\bin\s+(?:the next\s+)?\d+\s+(?:ms|seconds|minutes|hours|days)\b", r"\bevery\s+\d+\s+(?:seconds|minutes)\b", r"\bunder\s+\d+\b"),
    },
    {
        "id": "the-question",
        "name": "The Question",
        "match": (r"^(?:why|how|what|when|should|can|do|does|is|who)\b", r"\?\s*$"),
    },
    {
        "id": "the-before-after",
        "name": "Before and After",
        "match": (r"\bbefore\b.*\bafter\b", r"\bthis was\b.*\bthis is\b", r"\bused to\b"),
    },
    {
        "id": "the-warning",
        "name": "The Warning",
        "match": (r"\bdo not\b", r"\bdon'?t\s+(?:buy|pay|sign|tap|swipe|trust)\b", r"\bbefore you\b", r"\bnever trust\b"),
    },
    {
        "id": "the-list",
        "name": "The List",
        "match": (r"^\d+\s+\w+", r"\b(?:here are|these are)\s+\d+\b"),
    },
    {
        "id": "the-receipt",
        "name": "The Receipt",
        "match": (r"\breceipts?\b", r"\bproof\b", r"\bline item\b", r"\bbill\b"),
    },
    {
        "id": "the-insider",
        "name": "The Insider",
        "match": (r"\b(?:nobody|almost nobody|most shoppers|most buyers|most people)\s+(?:knows?|sees?|notices?|checks?)\b", r"\bhidden\b", r"\bsecretly\b", r"\bquietly\b"),
    },
    {
        "id": "the-impossible",
        "name": "The Impossible Claim",
        "match": (r"\bwithout\b", r"\bnever\b", r"\bzero\b", r"\bfree\b"),
    },
    {
        "id": "the-comparison",
        "name": "The Comparison",
        "match": (r"\bvs\.?\b", r"\bversus\b", r"\bfor a \$\d+\b"),
    },
    {
        "id": "the-origin",
        "name": "The Origin",
        "match": (r"\bthe\s+(?:real\s+)?reason\b", r"\bwhich explains why\b", r"\btrick behind\b"),
    },
)

_HOOK_FIX_HINTS: dict[str, str] = {
    "SPECIFICITY": "swap a vague adjective for a dollar figure, %, or named company",
    "ADDRESS": "pull viewer stakes ('you'/'your' or shopper action) into the first 6 words",
    "STAKES": "name the exact dollar cost, hidden fee, or loss the viewer absorbs",
    "CURIOSITY": "open an unanswered gap without resolving it via 'because'/'which means'",
    "BREVITY": "tighten to 5-10 words (Shorts) or 10-19 words (Deep Dive)",
}


def _toks(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", (text or "").lower())


def classify_hook_formula(title_or_hook: str) -> str:
    """Classify a title or opening line against recognizable YouTube hook formulas."""
    text = (title_or_hook or "").strip()
    if not text:
        return "Unclassified"
    scored: list[tuple[int, str]] = []
    for spec in HOOK_FORMULA_SPECS:
        hits = sum(1 for pat in spec["match"] if re.search(pat, text, re.IGNORECASE))
        if hits:
            scored.append((hits, str(spec["name"])))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return scored[0][1] if scored else "Unclassified"


def lint_packaging_pair(
    title: str,
    *,
    thumbnail_hook: str | None = None,
    thumbnail_stat: str | None = None,
    mode: str = "short",
) -> dict[str, Any]:
    """Lint title + thumbnail hook as a combined click surface (truncation, overlap, specificity)."""
    t = re.sub(r"\s+", " ", (title or "").strip())
    n = len(t)
    desktop_limit = 72 if mode == "longform" else DESKTOP_TITLE_CUTOFF
    issues: list[tuple[str, str]] = []
    good: list[str] = []

    if n > HARD_TITLE_LIMIT:
        issues.append(("length", f"{n} chars exceeds hard limit ({HARD_TITLE_LIMIT})"))
    elif n > desktop_limit:
        issues.append(("length", f"{n} chars exceeds {desktop_limit}-char desktop cutoff"))
    else:
        good.append(f"{n} chars fits desktop width")

    mobile_preview = t[:MOBILE_TITLE_CUTOFF].rsplit(" ", 1)[0] if n > MOBILE_TITLE_CUTOFF else t
    mobile_tokens = [w for w in _toks(mobile_preview) if w not in PACKAGING_STOP_WORDS and len(w) > 1]
    if n > MOBILE_TITLE_CUTOFF and len(mobile_tokens) < 2:
        issues.append(("mobile", f'mobile 40-char slice "{mobile_preview}..." drops core subject'))

    front_meaningful = [w for w in _toks(t)[:3] if w not in PACKAGING_STOP_WORDS]
    if not front_meaningful:
        issues.append(("front-load", "first 3 title words are pure filler; front-load brand or dollar hook"))

    caps = [w for w in t.split() if len(w) > 2 and w.isupper()]
    if len(caps) > 2:
        issues.append(("shouting", f"{len(caps)} ALL-CAPS words reads spammy (max 2)"))

    vague = sorted({w for w in _toks(t) if w in VAGUE_HYPE_WORDS})
    has_number = bool(_CONCRETE_NUM_RE.search(t))
    if vague and not has_number:
        issues.append(("vague", f"uses vague hype ({', '.join(vague)}) with no concrete number"))
    if has_number:
        good.append("carries concrete metric")
    else:
        issues.append(("no-number", "title lacks concrete dollar figure, %, date, or count"))

    if "?" in t:
        good.append("open question hook")

    clean_thumb = re.sub(r"\s+", " ", (thumbnail_hook or "").strip())
    if clean_thumb:
        t_words = set(_toks(t)) - PACKAGING_STOP_WORDS
        h_words = set(_toks(clean_thumb)) - PACKAGING_STOP_WORDS
        shared = sorted(t_words & h_words)
        if shared:
            issues.append(
                ("duplicate", f"thumbnail_hook repeats title word(s): {', '.join(shared)}")
            )
        else:
            good.append("thumbnail complements title without echoing words")
        if len(clean_thumb.split()) > 4:
            issues.append(("thumb-length", f"thumbnail_hook has {len(clean_thumb.split())} words (keep <= 4)"))

    clean_stat = re.sub(r"\s+", " ", (thumbnail_stat or "").strip())
    if clean_stat and len(clean_stat) > 10:
        issues.append(("stat-length", f"thumbnail_stat '{clean_stat}' exceeds poster width"))

    score = max(0, min(100, 100 - 14 * len(issues) + 4 * len(good)))
    return {
        "title": t,
        "chars": n,
        "score": score,
        "issues": [f"{k}: {msg}" for k, msg in issues],
        "good": good,
        "mobile_preview": mobile_preview,
    }


def score_spoken_hook(narration: str, *, mode: str = "short") -> dict[str, Any]:
    """Score Scene 0 spoken cold open across 5 retention dimensions using weakest-link weighting."""
    text = re.sub(r"\s+", " ", (narration or "").strip())
    word_list = _toks(text)
    if not word_list:
        return {
            "properties": {k: 0 for k in _HOOK_FIX_HINTS},
            "verdict": 0,
            "band": "WEAK",
            "formula": "Unclassified",
            "weakest": "BREVITY",
            "fix": _HOOK_FIX_HINTS["BREVITY"],
            "self_closing": False,
        }

    nums = len(_CONCRETE_NUM_RE.findall(text))
    vague = sum(1 for w in word_list if w in VAGUE_HYPE_WORDS)
    filler = sum(1 for w in word_list if w in FILLER_SPEECH_WORDS)
    proper_nouns = sum(1 for w in text.split()[1:] if w[:1].isupper())
    specificity = max(0, min(100, 34 + nums * 22 + min(18, 6 * proper_nouns) - vague * 14 - filler * 8))

    you_hits = len(_YOU_RE.findall(text))
    first_six = " ".join(text.split()[:6])
    address = max(0, min(100, 28 + you_hits * 22 + (28 if _YOU_RE.search(first_six) else 0)))

    stake_hits = len(_STAKES_RE.findall(text))
    stakes = max(0, min(100, 24 + stake_hits * 24 + (14 if nums else 0)))

    cur_hits = len(_CURIOSITY_RE.findall(text))
    q_bonus = 16 if text.endswith("?") else 0
    self_closing = bool(_SELF_CLOSING_RE.search(text))
    curiosity = max(0, min(100, 28 + cur_hits * 18 + q_bonus - (22 if self_closing else 0)))

    wc = len(text.split())
    if mode == "longform":
        if 10 <= wc <= 19:
            brevity = 100
        elif wc < 10:
            brevity = max(35, 100 - (10 - wc) * 10)
        else:
            brevity = max(15, 100 - (wc - 19) * 8)
    else:
        if 5 <= wc <= 10:
            brevity = 100
        elif wc < 5:
            brevity = max(30, 100 - (5 - wc) * 16)
        else:
            brevity = max(15, 100 - (wc - 10) * 12)

    parts = {
        "SPECIFICITY": specificity,
        "ADDRESS": address,
        "STAKES": stakes,
        "CURIOSITY": curiosity,
        "BREVITY": brevity,
    }
    vals = list(parts.values())
    verdict = round(0.6 * (sum(vals) / len(vals)) + 0.4 * min(vals))
    band = "STRONG" if verdict >= 72 else "WORKABLE" if verdict >= 55 else "WEAK"
    weakest = min(parts, key=lambda k: parts[k])
    return {
        "properties": parts,
        "verdict": verdict,
        "band": band,
        "formula": classify_hook_formula(text),
        "weakest": weakest,
        "fix": _HOOK_FIX_HINTS[weakest],
        "self_closing": self_closing,
    }


def score_candidate_bundle(cand: Any, *, mode: str = "short") -> dict[str, Any]:
    """Combine packaging score and spoken hook score into one deterministic tie-break ranker."""
    pkg = lint_packaging_pair(
        str(getattr(cand, "title", "")),
        thumbnail_hook=getattr(cand, "thumbnail_hook", None),
        thumbnail_stat=getattr(cand, "thumbnail_stat", None),
        mode=mode,
    )
    hook = score_spoken_hook(str(getattr(cand, "narration", "")), mode=mode)
    vals_txt = f"{getattr(cand, 'left_value', '')}{getattr(cand, 'right_value', '')}"
    numeric_bonus = 8 if any(ch.isdigit() for ch in vals_txt) else -10
    total = max(0, min(100, round(0.55 * pkg["score"] + 0.45 * hook["verdict"] + numeric_bonus)))
    return {
        "total": total,
        "packaging": pkg,
        "hook": hook,
    }


def rank_media_outliers(
    videos: list[dict[str, Any]],
    *,
    min_multiple: float = 1.5,
    min_channel_videos: int = 4,
) -> dict[str, Any]:
    """Score public videos by multiple over each channel's own median views."""
    by_channel: dict[str, list[dict[str, Any]]] = {}
    for row in videos:
        ch = str(row.get("channel") or "?").strip() or "?"
        by_channel.setdefault(ch, []).append(row)

    outliers: list[dict[str, Any]] = []
    skipped_thin: list[dict[str, Any]] = []
    formula_counts: dict[str, int] = {}

    for ch, vids in by_channel.items():
        if len(vids) < min_channel_videos:
            skipped_thin.append({"channel": ch, "count": len(vids)})
            continue
        views_list = [float(v.get("views") or 0) for v in vids]
        median_views = statistics.median(views_list) if views_list else 0.0
        if median_views <= 0:
            continue
        for v in vids:
            v_views = int(v.get("views") or 0)
            mult = v_views / median_views
            if mult < min_multiple:
                continue
            title = str(v.get("title") or "").strip()
            formula = classify_hook_formula(title)
            formula_counts[formula] = formula_counts.get(formula, 0) + 1
            outliers.append(
                {
                    "channel": ch,
                    "title": title,
                    "views": v_views,
                    "median": int(round(median_views)),
                    "multiple": round(mult, 2),
                    "formula": formula,
                    "url": str(v.get("url") or ""),
                    "duration": v.get("duration"),
                }
            )

    outliers.sort(key=lambda r: (-r["multiple"], -r["views"]))
    return {
        "total_scanned": len(videos),
        "channels_scanned": len(by_channel),
        "outliers": outliers,
        "formula_counts": dict(sorted(formula_counts.items(), key=lambda kv: (-kv[1], kv[0]))),
        "skipped_thin_channels": skipped_thin,
    }
