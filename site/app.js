const EXHIBITS = {
  cards: {
    code: "EXHIBIT 01 · FINTECH",
    source: "Federal Reserve / Merchant Filings",
    title: "Your 2% Cash Back Isn't Paid by the Bank",
    rows: [
      { label: "Advertised cardholder reward", val: "+2.0%", tone: "gain" },
      { label: "Merchant interchange swipe fee", val: "1.5% – 3.5%", tone: "cost" },
      { label: "Retail shelf markup passed to all", val: "Baked In", tone: "cost" },
    ],
    totalLabel: "Who subsidizes rewards",
    totalVal: "Cash & Debit Buyers",
    note:
      "Every US rewards swipe charges merchants 1.5% to 3.5%. Stores bake that processing fee into shelf prices across the board.",
    watchUrl: "https://www.youtube.com/watch?v=MYwAxvS-BjY",
    watchLabel: "Watch Live Short (35s)",
    sourceUrl: "https://www.federalreserve.gov/",
  },
  costco: {
    code: "EXHIBIT 02 · RETAIL",
    source: "Costco Wholesale Investor Filings",
    title: "The $1.50 Hot Dog Is a $65 Conversion Funnel",
    rows: [
      { label: "Hot dog + soda combo (since 1985)", val: "$1.50", tone: "cost" },
      { label: "Costco grocery markup cap", val: "14% – 15%", tone: "cost" },
      { label: "North America membership renewal", val: "> 90%", tone: "gain" },
    ],
    totalLabel: "Core operating profit engine",
    totalVal: "Annual Card Fees",
    note:
      "Costco intentionally runs razor-thin retail markups so shoppers justify the upfront subscription renewal every year.",
    watchUrl: "https://www.youtube.com/@americanmarkup",
    watchLabel: "View Channel Archive",
    sourceUrl: "https://investor.costco.com/",
  },
  airlines: {
    code: "EXHIBIT 03 · AVIATION",
    source: "US Dept. of Transportation",
    title: "Why Airlines Sell More Seats Than Exist",
    rows: [
      { label: "Unsold empty seat at takeoff", val: "$0", tone: "cost" },
      { label: "Modeled passenger no-show rate", val: "~5% – 8%", tone: "gain" },
      { label: "Voluntary travel voucher auction", val: "Variable", tone: "gain" },
    ],
    totalLabel: "Net margin strategy",
    totalVal: "100% Load Factor",
    note:
      "Over 90% of oversold bumps are resolved via voluntary app vouchers, letting carriers keep base fares lower.",
    watchUrl: "https://www.youtube.com/@americanmarkup",
    watchLabel: "View Channel Archive",
    sourceUrl: "https://www.transportation.gov/individuals/aviation-consumer-protection/bumping-oversales",
  },
};

const STATE = {
  items: [],
  filter: "all",
  query: "",
};

function safeHttpsUrl(url) {
  if (typeof url !== "string") return "https://americanmarkup.site/";
  const trimmed = url.trim();
  return trimmed.startsWith("https://") ? trimmed : "https://americanmarkup.site/";
}

function safeActionHref(url) {
  if (typeof url !== "string") return "https://americanmarkup.site/";
  const trimmed = url.trim();
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("mailto:")
  ) {
    return trimmed;
  }
  return "https://americanmarkup.site/";
}

function safeYouTubeId(id) {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  return /^[A-Za-z0-9_-]{6,16}$/.test(trimmed) ? trimmed : null;
}

function renderReceipt(key) {
  const data = EXHIBITS[key];
  if (!data) return;

  const root = document.getElementById("receipt-card");
  if (!root) return;

  root.querySelector("[data-field='code']").textContent = data.code;
  root.querySelector("[data-field='source']").textContent = data.source;
  root.querySelector("[data-field='title']").textContent = data.title;
  root.querySelector("[data-field='totalLabel']").textContent = data.totalLabel;
  root.querySelector("[data-field='totalVal']").textContent = data.totalVal;
  root.querySelector("[data-field='note']").textContent = data.note;

  const watchLink = root.querySelector("[data-field='watchLink']");
  watchLink.href = safeHttpsUrl(data.watchUrl);
  watchLink.textContent = data.watchLabel;

  const sourceLink = root.querySelector("[data-field='sourceLink']");
  sourceLink.href = safeHttpsUrl(data.sourceUrl);

  const list = root.querySelector("[data-field='rows']");
  list.replaceChildren(
    ...data.rows.map((row) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.className = "row-label";
      label.textContent = row.label;

      const val = document.createElement("span");
      val.className = `row-val ${row.tone === "gain" ? "row-val--gain" : "row-val--cost"}`;
      val.textContent = row.val;

      li.append(label, val);
      return li;
    })
  );
}

function buildNewsRow(item) {
  const tr = document.createElement("tr");
  tr.id = String(item.slug || "");

  const tdId = document.createElement("td");
  tdId.className = "ledger-id";
  tdId.textContent = String(item.issue_no || "EX-00");

  const dateSpan = document.createElement("span");
  dateSpan.className = "ledger-sub";
  dateSpan.textContent = String(item.published_at || "");
  tdId.append(dateSpan);

  const tdSubject = document.createElement("td");
  const titleSpan = document.createElement("span");
  titleSpan.className = "ledger-subject";
  titleSpan.textContent = String(item.headline || "");
  const dekSpan = document.createElement("span");
  dekSpan.className = "ledger-sub";
  dekSpan.textContent = String(item.dek || "");
  tdSubject.append(titleSpan, dekSpan);

  const tdCat = document.createElement("td");
  const pill = document.createElement("span");
  pill.className = "ledger-pill";
  pill.textContent = String(item.category || "US Business");
  tdCat.append(pill);
  if (item.format === "deep-dive") {
    const fmtBadge = document.createElement("span");
    fmtBadge.className = "ledger-pill ledger-pill--deep";
    fmtBadge.textContent = "Deep Dive";
    tdCat.append(fmtBadge);
  }
  const stat = document.createElement("span");
  stat.className = "ledger-sub stat-badge";
  stat.textContent = String(item.key_stat || "");
  tdCat.append(stat);

  const tdCitation = document.createElement("td");
  tdCitation.className = "mono";
  const srcLink = document.createElement("a");
  srcLink.href = safeHttpsUrl(item.source_url);
  srcLink.target = "_blank";
  srcLink.rel = "noopener noreferrer";
  srcLink.textContent = String(item.source_name || "Source");
  tdCitation.append(srcLink);

  const tdAction = document.createElement("td");
  const actionLink = document.createElement("a");
  actionLink.className = "ledger-link";
  actionLink.target = "_blank";
  actionLink.rel = "noopener noreferrer";

  const ytId = safeYouTubeId(item.youtube_video_id);
  if (ytId) {
    actionLink.href = `https://www.youtube.com/watch?v=${ytId}`;
    actionLink.textContent = item.format === "deep-dive" ? "Watch Deep Dive ↗" : "Watch Short ↗";
  } else {
    actionLink.href = safeHttpsUrl(item.source_url);
    actionLink.textContent = "Primary Source ↗";
  }
  tdAction.append(actionLink);

  tr.append(tdId, tdSubject, tdCat, tdCitation, tdAction);
  return tr;
}

function renderNewsWire() {
  const tbody = document.getElementById("news-wire-body");
  if (!tbody) return;

  const limitAttr = tbody.dataset.limit ? Number(tbody.dataset.limit) : 0;
  const query = STATE.query.toLowerCase();

  const matches = STATE.items.filter((item) => {
    const catOk = STATE.filter === "all" || item.category_slug === STATE.filter;
    if (!catOk) return false;
    if (!query) return true;
    const blob = `${item.headline || ""} ${item.dek || ""} ${item.source_name || ""} ${item.category || ""}`.toLowerCase();
    return blob.includes(query);
  });

  const shown = limitAttr > 0 && STATE.filter === "all" && !query ? matches.slice(0, limitAttr) : matches;

  if (!shown.length) {
    const emptyTr = document.createElement("tr");
    const emptyTd = document.createElement("td");
    emptyTd.colSpan = 5;
    emptyTd.className = "wire-empty";
    emptyTd.textContent = "No matching dispatches in this category.";
    emptyTr.append(emptyTd);
    tbody.replaceChildren(emptyTr);
    return;
  }

  tbody.replaceChildren(...shown.map(buildNewsRow));
}

function updateTicker(items) {
  const headlineEl = document.getElementById("ticker-headline");
  const statEl = document.getElementById("ticker-stat");
  if (!headlineEl || !items.length) return;

  const lead = items[0];
  headlineEl.textContent = String(lead.headline || "");
  if (statEl && lead.key_stat) {
    statEl.textContent = `[${String(lead.key_stat)} · ${String(lead.source_name || "Cited")}]`;
  }
}

async function initNewsWire() {
  const tbody = document.getElementById("news-wire-body");
  if (!tbody) return;

  const dataPath = tbody.dataset.src || "./data/news.json";
  try {
    const resp = await fetch(dataPath, { credentials: "omit" });
    if (!resp.ok) return;
    const payload = await resp.json();
    if (!payload || !Array.isArray(payload.items)) return;

    STATE.items = payload.items;
    updateTicker(STATE.items);
    renderNewsWire();
  } catch {
    // Keep server-rendered fallback rows intact if offline
  }

  document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      STATE.filter = btn.dataset.filter || "all";
      document.querySelectorAll(".filter-btn[data-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderNewsWire();
    });
  });

  const searchInput = document.getElementById("wire-search");
  if (searchInput) {
    searchInput.addEventListener("input", (evt) => {
      STATE.query = String(evt.target.value || "").trim();
      renderNewsWire();
    });
  }
}

async function initMonetizationDesk() {
  const host = document.getElementById("sponsor-desk");
  if (!host) return;
  try {
    const resp = await fetch("./data/monetization.json", { credentials: "omit" });
    if (!resp.ok) return;
    const cfg = await resp.json();
    const sp = cfg && cfg.sponsorship;
    if (!sp) return;
    const titleEl = host.querySelector("[data-monetize='sponsorTitle']");
    const descEl = host.querySelector("[data-monetize='sponsorDesc']");
    const listEl = host.querySelector("[data-monetize='sponsorPackages']");
    const ctaEl = host.querySelector("[data-monetize='sponsorCta']");
    if (titleEl && sp.headline) titleEl.textContent = String(sp.headline);
    if (descEl && sp.summary) descEl.textContent = String(sp.summary);
    if (ctaEl && sp.cta_url && sp.cta_label) {
      ctaEl.href = safeActionHref(sp.cta_url);
      ctaEl.textContent = String(sp.cta_label);
    }
    if (listEl && Array.isArray(sp.packages)) {
      listEl.replaceChildren(
        ...sp.packages.map((pkg) => {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = String(pkg.name || "");
          const span = document.createElement("span");
          span.textContent = ` — ${String(pkg.detail || "")}`;
          li.append(strong, span);
          return li;
        })
      );
    }
  } catch {
    // Keep static HTML fallback cleanly if offline
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const tabs = Array.from(document.querySelectorAll(".slip-tab[data-exhibit]"));
  if (tabs.length) {
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
        renderReceipt(tab.dataset.exhibit);
      });
    });
    renderReceipt("cards");
  }

  initNewsWire();
  initMonetizationDesk();
});
