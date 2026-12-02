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
  watchLink.href = data.watchUrl;
  watchLink.textContent = data.watchLabel;

  const sourceLink = root.querySelector("[data-field='sourceLink']");
  sourceLink.href = data.sourceUrl;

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

document.addEventListener("DOMContentLoaded", () => {
  const tabs = Array.from(document.querySelectorAll(".slip-tab[data-exhibit]"));
  if (!tabs.length) return;

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      renderReceipt(tab.dataset.exhibit);
    });
  });

  renderReceipt("cards");
});
