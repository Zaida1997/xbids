// /tenders: loads the live feed from /api/tenders once, then filters and pages it in the browser.
(() => {
  const list = document.getElementById("tender-list");
  if (!list) return;
  const form = document.getElementById("tender-filters");
  const count = document.getElementById("tender-count");
  const more = document.getElementById("tender-more");
  const PAGE = 30;
  const DAY = 86_400_000;

  const REGIONS = {
    AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia",
    NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon",
  };
  const fmt = new Intl.NumberFormat("en-CA");
  const dateFmt = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" });

  let all = [];
  let shown = [];
  let limit = PAGE;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const daysLeft = (t) => Math.max(0, Math.ceil((t.closesAt - Date.now()) / DAY));
  const approx = (t) => (t.approx ? "about " : "");
  const place = (t) => {
    const region = t.country === "US" ? t.region || "United States" : REGIONS[t.region] || (t.region === "CA" ? "Canada-wide" : "Canada");
    return [t.city, region].filter(Boolean).join(", ");
  };

  function card(t) {
    const li = el("li", "tender-card");
    const left = daysLeft(t);
    const top = el("div", "tc-top");
    top.append(el("span", "tc-cat", t.category), el("span", "tc-days" + (left <= 7 ? " soon" : ""), left <= 1 ? "Closes within a day" : `${approx(t)}${left} days left`));
    const title = el("a", "tc-title", t.title);
    title.href = t.slug ? "/tenders/" + t.slug : t.url;
    const meta = el("p", "tc-meta");
    meta.append(el("span", "", t.buyer || "Buyer named on notice"), el("span", "", place(t)));
    const facts = el("p", "tc-facts");
    facts.append(el("span", "", (t.approx ? "Closes about " : "Closes ") + dateFmt.format(t.closesAt)));
    if (t.ref) facts.append(el("span", "", "Ref " + t.ref));
    facts.append(el("span", "", t.source));
    const actions = el("div", "tc-actions");
    const view = el("a", "tc-link", "View notice ↗");
    view.href = t.url;
    view.target = "_blank";
    view.rel = "noopener";
    const ask = el("a", "tc-link tc-ask", "Get this bid written →");
    ask.href = "/fit-report?tender=" + encodeURIComponent(`${t.title}${t.buyer ? " (" + t.buyer + ")" : ""}${t.ref ? ", ref " + t.ref : ""}: ${t.url}`);
    actions.append(view, ask);
    li.append(top, title, meta, facts, actions);
    return li;
  }

  function apply() {
    const q = form.q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const cat = form.cat.value;
    const region = form.region.value;
    const close = form.close.value;
    const now = Date.now();
    shown = all.filter((t) => {
      if (cat && t.category !== cat) return false;
      if (region === "US" ? t.country !== "US" : region === "CA-all" ? t.country !== "CA" : region && t.region !== region) return false;
      if (close) {
        const days = (t.closesAt - now) / DAY;
        if (close === "31+" ? days <= 30 : days > Number(close)) return false;
      }
      return q.every((word) => t.haystack.includes(word));
    });
    limit = PAGE;
    render();
    const params = new URLSearchParams([...new FormData(form)].filter(([, v]) => v));
    history.replaceState(null, "", params.size ? "?" + params : location.pathname);
  }

  function render() {
    list.replaceChildren(...shown.slice(0, limit).map(card));
    count.textContent = shown.length
      ? `Showing ${fmt.format(Math.min(limit, shown.length))} of ${fmt.format(shown.length)} open tenders`
      : "No open tenders match. Try a broader search or another trade.";
    more.hidden = limit >= shown.length;
  }

  function ago(iso) {
    const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (mins < 60) return `${Math.max(1, mins)} min ago`;
    const hours = Math.round(mins / 60);
    return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  }

  async function load() {
    try {
      const res = await fetch("/api/tenders");
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      all = data.tenders.map(([title, buyer, city, region, country, ref, closes, url, source, category, approx, slug]) => ({
        title, buyer, city, region, country, ref, url, source, category, approx, slug,
        closesAt: Date.parse(closes),
        haystack: [title, buyer, city, REGIONS[region] || region, ref, category].join(" ").toLowerCase(),
      })).filter((t) => t.closesAt > Date.now());

      const cats = [...new Set(all.map((t) => t.category))].sort();
      form.cat.append(...cats.map((c) => new Option(`${c} (${fmt.format(all.filter((t) => t.category === c).length)})`, c)));
      const ca = el("optgroup");
      ca.label = "Canada";
      ca.append(new Option("All of Canada", "CA-all"), new Option("Canada-wide (federal)", "CA"));
      Object.entries(REGIONS).forEach(([code, name]) => { if (all.some((t) => t.region === code)) ca.append(new Option(name, code)); });
      const us = el("optgroup");
      us.label = "United States";
      us.append(new Option("All US states", "US"));
      form.region.append(ca, us);

      document.getElementById("stat-open").textContent = fmt.format(all.length);
      document.getElementById("stat-week").textContent = fmt.format(all.filter((t) => t.closesAt - Date.now() <= 7 * DAY).length);
      document.getElementById("stat-updated").textContent = ago(data.updatedAt);

      const params = new URLSearchParams(location.search);
      for (const [key, value] of params) if (form.elements[key]) form.elements[key].value = value;
      apply();
    } catch {
      count.textContent = "The tender list didn't load. Refresh the page to try again.";
    }
  }

  let timer;
  form.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(apply, 150); });
  more.addEventListener("click", () => { limit += PAGE; render(); });
  load();
})();
