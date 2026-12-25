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
    ("AP Business", "https://feedx.net/rss/ap.xml"),
    ("TechCrunch", "https://techcrunch.com/feed/"),
    ("Ars Technica TechPolicy", "https://feeds.arstechnica.com/arstechnica/tech-policy"),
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
        slug="evergreen-mcdonalds-app-pricing",
        title="Why Fast-Food Drive-Thrus Charge Up to 30% More Than Their App",
        source_name="US Business Case Bank",
        source_url="https://corporate.mcdonalds.com/",
        summary=(
            "Fast-food chains use app-only $1 deals and digital coupons to lure repeat buyers into "
            "first-party tracking while non-app drive-thru customers pay inflated menu board prices."
        ),
        keywords=["fast food", "app", "pricing", "markup", "checkout"],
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
    TopicCandidate(
        slug="evergreen-netflix-churn-price-hikes",
        title="Why Netflix Keeps Raising Prices and Nobody Cancels",
        source_name="US Business Case Bank",
        source_url="https://ir.netflix.net/",
        summary=(
            "Netflix raises US subscription prices every 12-18 months but retains over 95% of "
            "subscribers because switching costs and exclusive content create deep lock-in."
        ),
        keywords=["netflix", "subscription", "pricing", "churn", "streaming"],
    ),
    TopicCandidate(
        slug="evergreen-amazon-prime-flywheel",
        title="How Amazon Uses $139 Prime Memberships to Lock In $600B in Sales",
        source_name="US Business Case Bank",
        source_url="https://ir.aboutamazon.com/",
        summary=(
            "Amazon Prime members spend roughly 2.5x more per year than non-members because free "
            "shipping eliminates purchase hesitation and drives habitual buying."
        ),
        keywords=["amazon", "prime", "membership", "ecommerce", "spending"],
    ),
    TopicCandidate(
        slug="evergreen-uber-surge-pricing-algorithm",
        title="How Uber Surge Pricing Actually Decides What You Pay",
        source_name="US Business Case Bank",
        source_url="https://investor.uber.com/",
        summary=(
            "Uber's real-time surge multiplier uses demand-supply elasticity models per city zone, "
            "adjusting prices every 30 seconds to balance rider wait times with driver earnings."
        ),
        keywords=["uber", "surge", "pricing", "algorithm", "rideshare"],
    ),
    TopicCandidate(
        slug="evergreen-apple-services-margin-shift",
        title="Why Apple's Fastest Growing Revenue Isn't iPhones",
        source_name="US Business Case Bank",
        source_url="https://investor.apple.com/",
        summary=(
            "Apple Services (App Store, iCloud, Apple Music, Apple Pay) generates over $85B/year "
            "at roughly 72% gross margin compared to 36% for hardware."
        ),
        keywords=["apple", "services", "revenue", "margin", "subscription"],
    ),
    TopicCandidate(
        slug="evergreen-visa-network-economics",
        title="Visa Processes $14 Trillion But Never Lends a Dollar",
        source_name="US Business Case Bank",
        source_url="https://investor.visa.com/",
        summary=(
            "Visa operates a pure payment network that earns fractions of a cent per transaction "
            "across billions of swipes without taking any lending or credit risk."
        ),
        keywords=["visa", "payments", "network", "transactions", "fintech"],
    ),
    TopicCandidate(
        slug="evergreen-nvidia-gpu-moat",
        title="Why Every AI Company Pays NVIDIA $30,000 Per Chip",
        source_name="US Business Case Bank",
        source_url="https://investor.nvidia.com/",
        summary=(
            "NVIDIA's CUDA ecosystem lock-in and 2-year GPU architecture lead mean AI labs pay "
            "premium prices because switching to AMD or custom silicon costs years of rewriting."
        ),
        keywords=["nvidia", "gpu", "ai", "chips", "moat"],
    ),
    TopicCandidate(
        slug="evergreen-walmart-everyday-low-price",
        title="How Walmart Keeps Prices Low While Paying for 4,700 US Stores",
        source_name="US Business Case Bank",
        source_url="https://corporate.walmart.com/",
        summary=(
            "Walmart's vendor negotiation leverage from controlling 25% of US grocery volume lets "
            "it squeeze supplier margins and pass savings through to shelf prices."
        ),
        keywords=["walmart", "retail", "pricing", "grocery", "supplier"],
    ),
    TopicCandidate(
        slug="evergreen-tesla-fsd-deferred-revenue",
        title="Tesla Collects $12,000 for Self-Driving That Doesn't Fully Exist Yet",
        source_name="US Business Case Bank",
        source_url="https://ir.tesla.com/",
        summary=(
            "Tesla books FSD purchases as deferred revenue and recognizes it over time as features "
            "ship, creating a multi-billion-dollar liability that doubles as a cash flow engine."
        ),
        keywords=["tesla", "fsd", "deferred", "revenue", "autopilot"],
    ),
    TopicCandidate(
        slug="evergreen-doordash-unit-economics",
        title="DoorDash Loses Money on Most Orders But Still Hit $8B Revenue",
        source_name="US Business Case Bank",
        source_url="https://ir.doordash.com/",
        summary=(
            "DoorDash subsidizes delivery costs with DashPass subscriptions, ad revenue from restaurants, "
            "and surge pricing during peak hours to offset negative per-order margins."
        ),
        keywords=["doordash", "delivery", "unit", "economics", "subscription"],
    ),
    TopicCandidate(
        slug="evergreen-chase-sapphire-acquisition-cost",
        title="Why Chase Pays $500+ to Get You the Sapphire Card",
        source_name="US Business Case Bank",
        source_url="https://www.jpmorganchase.com/",
        summary=(
            "JPMorgan spends over $500 in sign-up bonuses per Sapphire cardholder because premium "
            "card customers generate $1,200+ per year in interchange and interest revenue."
        ),
        keywords=["chase", "sapphire", "credit", "card", "acquisition"],
    ),
    TopicCandidate(
        slug="evergreen-self-checkout-tip-screens",
        title="Why Counter Screens Ask for a 20% Tip Before You Get Your Coffee",
        source_name="US Business Case Bank",
        source_url="https://www.consumerfinance.gov/",
        summary=(
            "Modern checkout tablets default to 18%-25% pre-selected tip prompts even at self-serve "
            "counters, turning social friction into a quiet wage subsidy paid straight by shoppers."
        ),
        keywords=["tipping", "coffee", "checkout", "fees", "consumer"],
    ),
    TopicCandidate(
        slug="evergreen-airbnb-trust-system",
        title="How Airbnb Convinced Strangers to Sleep in Each Other's Homes",
        source_name="US Business Case Bank",
        source_url="https://investors.airbnb.com/",
        summary=(
            "Airbnb's review system, identity verification, and $1M host guarantee together create "
            "enough trust to unlock 7.7 million listings worldwide that hotels cannot replicate."
        ),
        keywords=["airbnb", "trust", "reviews", "platform", "hospitality"],
    ),
    TopicCandidate(
        slug="evergreen-insurance-float-warren-buffett",
        title="How Insurance Companies Make Billions Before Paying Any Claims",
        source_name="US Business Case Bank",
        source_url="https://www.berkshirehathaway.com/",
        summary=(
            "Insurance float — premiums collected before claims are paid — gives companies like "
            "Berkshire Hathaway billions in interest-free capital to invest in stocks and bonds."
        ),
        keywords=["insurance", "float", "buffett", "investing", "capital"],
    ),
    TopicCandidate(
        slug="evergreen-pharmacy-benefit-manager",
        title="The Hidden Middlemen Making Your Prescriptions Cost More",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary=(
            "PBMs like CVS Caremark, Express Scripts, and OptumRx negotiate drug prices between "
            "pharma companies and insurers, keeping spread rebates that inflate consumer costs."
        ),
        keywords=["pbm", "pharmacy", "drugs", "pricing", "healthcare"],
    ),
    TopicCandidate(
        slug="evergreen-spotify-royalty-math",
        title="Why Spotify Pays Artists $0.003 Per Stream and Still Loses Money",
        source_name="US Business Case Bank",
        source_url="https://investors.spotify.com/",
        summary=(
            "Spotify pays roughly 70% of revenue to rights holders but its per-stream payout is tiny "
            "because the pool is divided by billions of monthly streams across millions of tracks."
        ),
        keywords=["spotify", "royalty", "streaming", "music", "economics"],
    ),
    TopicCandidate(
        slug="evergreen-openai-compute-cost",
        title="How Much It Actually Costs OpenAI Every Time You Ask ChatGPT a Question",
        source_name="US Business Case Bank",
        source_url="https://openai.com/",
        summary=(
            "Each ChatGPT query costs OpenAI roughly $0.01-0.07 in GPU compute depending on model "
            "size and response length, burning through hundreds of millions per month in inference costs."
        ),
        keywords=["openai", "chatgpt", "compute", "cost", "ai"],
    ),
    TopicCandidate(
        slug="evergreen-boeing-737-max-cost",
        title="The $20 Billion Mistake Boeing Made to Save $1 Per Plane",
        source_name="US Business Case Bank",
        source_url="https://www.boeing.com/company/investor-relations",
        summary=(
            "Boeing chose to retrofit the 737 airframe with larger engines and software patches rather "
            "than design a new plane, saving development costs but creating the MCAS crisis."
        ),
        keywords=["boeing", "737", "max", "aviation", "engineering"],
    ),
    TopicCandidate(
        slug="evergreen-tipping-point-economics",
        title="Why American Tipping Culture Costs Diners 20% More Than Europe",
        source_name="US Business Case Bank",
        source_url="https://www.dol.gov/agencies/whd/minimum-wage/tipped",
        summary=(
            "The US federal tipped minimum wage of $2.13/hr forces restaurants to shift labor costs "
            "to diners via tipping, while European restaurants build wages into menu prices."
        ),
        keywords=["tipping", "restaurant", "wages", "pricing", "labor"],
    ),
    TopicCandidate(
        slug="evergreen-shrinkflation-hidden-price",
        title="How Brands Secretly Raise Prices by Making Products Smaller",
        source_name="US Business Case Bank",
        source_url="https://www.bls.gov/cpi/",
        summary=(
            "Shrinkflation reduces package sizes by 5-15% while keeping shelf prices unchanged, "
            "effectively raising unit prices without triggering consumer price sensitivity."
        ),
        keywords=["shrinkflation", "pricing", "consumer", "inflation", "retail"],
    ),
    TopicCandidate(
        slug="evergreen-hotel-resort-fees",
        title="Why US Hotels Hide $45 Per Night Behind Mandatory Resort Fees",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary=(
            "Hotels advertise artificially low base rates on booking sites, then tack on mandatory "
            "$35-$55 nightly resort or destination fees at checkout so comparison pages look cheaper."
        ),
        keywords=["hotel", "resort", "fees", "checkout", "markup"],
    ),
    TopicCandidate(
        slug="evergreen-concert-service-fees",
        title="Why a $100 Concert Ticket Costs $138 at Checkout",
        source_name="US Business Case Bank",
        source_url="https://www.justice.gov/",
        summary=(
            "Ticketing platforms add 25% to 35% in service, facility, and order processing fees "
            "that get split between venues, promoters, and ticketing companies while taking the blame."
        ),
        keywords=["ticket", "concert", "fees", "checkout", "pricing"],
    ),
    TopicCandidate(
        slug="evergreen-printer-ink-markup",
        title="Why a $79 Printer Needs $3,000-Per-Gallon Ink Cartridges",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary=(
            "Printer makers sell hardware at near-cost or a loss and lock cartridges with chips "
            "because replacement ink yields massive 60%+ gross margins over the printer's life."
        ),
        keywords=["printer", "ink", "markup", "hardware", "subscription"],
    ),
    TopicCandidate(
        slug="evergreen-gym-membership-math",
        title="How $15-a-Month Gyms Make Money When Nobody Shows Up",
        source_name="US Business Case Bank",
        source_url="https://investor.planetfitness.com/",
        summary=(
            "Budget US gyms sell thousands of low-friction monthly memberships knowing roughly "
            "two-thirds of members rarely visit, keeping capacity empty while collecting recurring dues."
        ),
        keywords=["gym", "membership", "subscription", "breakage", "pricing"],
    ),
    TopicCandidate(
        slug="evergreen-airport-water-markup",
        title="Why a $1 Bottle of Water Costs $6 Past Airport Security",
        source_name="US Business Case Bank",
        source_url="https://www.faa.gov/",
        summary=(
            "Once travelers pass TSA, captive concessions pay high airport rent and revenue-share "
            "fees, turning everyday snacks and bottled water into 300%+ markup items."
        ),
        keywords=["airport", "water", "markup", "travel", "pricing"],
    ),
    TopicCandidate(
        slug="evergreen-extended-warranty-margin",
        title="Why Cashiers Always Push the $40 Extended Protection Plan",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary=(
            "Modern electronics fail far less during the 2-year window than shoppers fear, letting "
            "retailers keep roughly 50% or more of extended warranty premiums as pure profit."
        ),
        keywords=["warranty", "retail", "checkout", "margin", "electronics"],
    ),
    TopicCandidate(
        slug="evergreen-bnpl-merchant-fees",
        title="How '0% Interest' Pay-in-4 Apps Still Make Billions",
        source_name="US Business Case Bank",
        source_url="https://www.consumerfinance.gov/",
        summary=(
            "Buy Now Pay Later apps charge merchants 4% to 6% per order—double standard card fees—"
            "because splitting checkout payments lifts average shopper cart sizes by 20% or more."
        ),
        keywords=["bnpl", "checkout", "fees", "fintech", "retail"],
    ),
    TopicCandidate(
        slug="evergreen-grocery-loyalty-pricing",
        title="Why Grocery Stores Charge 25% More Unless You Scan Their App",
        source_name="US Business Case Bank",
        source_url="https://www.ftc.gov/",
        summary=(
            "Digital-only loyalty discounts let supermarkets raise baseline shelf prices for casual "
            "shoppers while collecting purchase history data to sell targeted retail media ads."
        ),
        keywords=["grocery", "loyalty", "pricing", "receipt", "data"],
    ),
]

US_HIGH_RPM_TERMS = {
    "us", "u.s.", "america", "american", "americans", "costco", "walmart", "amazon",
    "apple", "netflix", "uber", "airbnb", "starbucks", "chase", "visa", "mastercard",
    "stripe", "openai", "nvidia", "tesla", "boeing", "delta", "united", "fed",
    "credit", "card", "bank", "fee", "fees", "price", "prices", "pricing",
    "subscription", "profit", "revenue", "billion", "million", "dollar", "dollars",
    "ai", "fintech", "retail", "consumer", "mortgage", "insurance", "rent",
    "receipt", "markup", "hidden", "junk", "resort", "ticket", "tipping",
    "shrinkflation", "grocery", "warranty", "hotel", "gym", "loyalty", "checkout",
    "bnpl", "cashback", "airport", "wallet", "mcdonalds", "baggage", "coffee",
    "water", "concert", "tip", "airline", "surcharge",
}

LOW_US_FIT_TERMS = {
    "cricket", "bollywood", "rupee", "lakh", "crore", "kernel", "rust", "linux",
    "compiler", "kubernetes", "debian", "donor", "donation", "nonprofit",
    "charity", "philanthropy", "humanitarian", "aid", "grant", "grants",
    "earthquake", "earthquakes", "wildfire", "tornado", "hurricane", "flooding",
    "moneyist", "horoscope", "murder", "homicide", "divorce", "wedding",
    "blue-collar", "career", "careers", "resumes", "hiring", "psychedelic",
    "celebrity", "celebrities", "dunesday", "movie",
}

PERSONAL_ADVICE_LETTER_RE = re.compile(
    r"\b(?:moneyist|my\s+(?:son|daughter|wife|husband|mother|father|nephew|niece)|"
    r"i\s+just\s+sold|i\s+put\s+\$[\d,]+|should\s+we\s+protect|we\s+inherited)\b",
    flags=re.IGNORECASE,
)

DRY_CORPORATE_TERMS = {
    "treasury", "yield", "appoints", "board", "ebitda", "dividend", "guidance",
    "parliament", "senate", "macroeconomic", "basis", "auction", "bidding",
    "advertisers", "supplier", "suppliers", "procurement", "logistics",
    "acquirer", "compliance", "regulatory", "arbitrage",
}

FAMOUS_CONSUMER_BRANDS = {
    "costco", "mcdonald", "mcdonalds", "starbucks", "walmart", "target", "amazon",
    "apple", "iphone", "netflix", "uber", "doordash", "airbnb", "visa",
    "mastercard", "chase", "tesla", "nvidia", "disney", "spotify", "delta",
    "united", "ticketmaster", "chipotle", "nike", "google", "microsoft",
}

OBSCURE_ENFORCEMENT_TERMS = {
    "restitution", "enforcement", "allegations", "defendant", "defendants",
    "injunction", "consent", "redress", "ftc", "cfpb", "sec",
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
    has_famous_brand = bool(tokens & FAMOUS_CONSUMER_BRANDS)
    if has_famous_brand:
        score += 4.0 * len(tokens & FAMOUS_CONSUMER_BRANDS)
    score -= 4.0 * len(tokens & LOW_US_FIT_TERMS)
    score -= 2.5 * len(tokens & DRY_CORPORATE_TERMS)
    if (tokens & OBSCURE_ENFORCEMENT_TERMS) and not has_famous_brand:
        score -= 5.0 * len(tokens & OBSCURE_ENFORCEMENT_TERMS)
    if PERSONAL_ADVICE_LETTER_RE.search(blob):
        score -= 10.0

    dollar_hits = re.findall(r"\$\s?\d+", blob)
    pct_hit = re.search(r"\b\d+(\.\d+)?%\b", blob)
    if dollar_hits:
        score += 3.5
    if pct_hit:
        score += 2.0
    if len(dollar_hits) >= 2 or (dollar_hits and pct_hit):
        score += 3.0
    if any(w in blob for w in ("why ", "how ", "secret", "cost", "actually", "loses", "makes", "hidden", "markup")):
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
    headers = {"User-Agent": "AmericanMarkupStudio/1.0 (contact@americanmarkup.site)"}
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


_STRIP_BLOCKS_RE = re.compile(
    r"<(?:script|style|noscript|svg|header|footer|nav|aside)[^>]*>.*?</(?:script|style|noscript|svg|header|footer|nav|aside)>",
    flags=re.IGNORECASE | re.DOTALL,
)
_P_TAG_RE = re.compile(r"<p\b[^>]*>(.*?)</p>", flags=re.IGNORECASE | re.DOTALL)
_BOILERPLATE_RE = re.compile(
    r"\b(?:cookie|privacy policy|terms of use|subscribe now|sign up for our newsletter|all rights reserved|advertisement|skip to content)\b",
    flags=re.IGNORECASE,
)


def _extract_clean_article_text(html_body: str, max_chars: int = 2400) -> str:
    """Extract readable article paragraphs from HTML while discarding chrome/scripts."""
    cleaned_html = _STRIP_BLOCKS_RE.sub(" ", html_body or "")
    paragraphs: list[str] = []
    for raw_p in _P_TAG_RE.findall(cleaned_html):
        txt = unescape(re.sub(r"<[^>]+>", " ", raw_p))
        txt = re.sub(r"\s+", " ", txt).strip()
        if len(txt) < 45 or _BOILERPLATE_RE.search(txt):
            continue
        paragraphs.append(txt)
        if sum(len(p) + 1 for p in paragraphs) >= max_chars:
            break

    if not paragraphs:
        fallback = unescape(re.sub(r"<[^>]+>", " ", cleaned_html))
        fallback = re.sub(r"\s+", " ", fallback).strip()
        if len(fallback) >= 120 and not _BOILERPLATE_RE.search(fallback[:200]):
            return fallback[:max_chars]
        return ""
    return "\n".join(paragraphs)[:max_chars]


def enrich_topic_context(topic: TopicCandidate, *, timeout_s: float = 5.0) -> TopicCandidate:
    """Best-effort fetch of source page prose to ground scripts with real figures and mechanisms."""
    if topic.research_context.strip():
        return topic
    url = (topic.source_url or "").strip()
    if not url.startswith("https://"):
        return topic
    low_url = url.lower()
    if any(host in low_url for host in ("example.com", "example.org", "localhost", "127.0.0.1")):
        return topic

    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; AmericanMarkupResearch/1.0)",
        "Accept": "text/html,application/xhtml+xml,text/plain",
    }
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=True, headers=headers) as client:
            resp = client.get(url)
            if resp.status_code != 200:
                return topic
            ctype = (resp.headers.get("content-type") or "").lower()
            if ctype and not any(t in ctype for t in ("text/html", "text/plain", "application/xhtml")):
                return topic
            excerpt = _extract_clean_article_text(resp.text)
            if len(excerpt) < 120:
                return topic
            return topic.model_copy(update={"research_context": excerpt})
    except Exception:
        return topic


def format_topic_brief(topic: TopicCandidate) -> str:
    """Format topic summary plus optional enriched article facts for LLM prompts."""
    lines = [
        f"Title: {topic.title}",
        f"Source: {topic.source_name} ({topic.source_url})",
        f"Summary: {topic.summary}",
    ]
    if topic.research_context.strip():
        lines.append(f"Verified Source Excerpt:\n{topic.research_context.strip()}")
    return "\n".join(lines)
