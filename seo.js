// Server-rendered tender pages so search engines can index the live feed:
//   /tenders                                   first listings, counts and browse links in the HTML
//   /tenders/<slug>                            one page per open tender
//   /tenders/in/<region>                       open tenders in a province, state or Canada-wide
//   /tenders/trade/<trade>[/in/<region>]       open tenders by trade, optionally in one region
//   /sitemap.xml                               static pages plus every page above
// Only facts from the public feed are shown (title, buyer, place, dates, reference, source, link),
// never the source portal's own description text.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { openTenders, PROVINCES, STATES } from "./tenders.js";

// build.py writes a placeholder domain; SITE_URL (e.g. https://xbids.ca) swaps in the live one at serve time
const PLACEHOLDER = "https://xbids.247labs.com";
export const fixSite = (text) => {
  const live = (process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^/\s]+$/.test(live) ? text.split(PLACEHOLDER).join(live) : text;
};

const LANDING_MIN = 3; // fewer open tenders than this and a landing page stays out of the sitemap
const INDEX_LIMIT = 60;
const LIST_LIMIT = 200;
const DAY = 86_400_000;

const slugify = (s) => s.toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtNum = new Intl.NumberFormat("en-CA");
const fmtDate = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Toronto" });

// Region code -> name and URL slug. "CA" is a federal, Canada-wide notice.
const REGIONS = new Map([["CA", { name: "Canada-wide (federal)", short: "Canada-wide", country: "CA" }]]);
const seenNames = new Set();
for (const [name, code] of Object.entries(PROVINCES)) if (!REGIONS.has(code) && !seenNames.has(code)) { REGIONS.set(code, { name, short: name, country: "CA" }); seenNames.add(code); }
for (const [name, code] of Object.entries(STATES)) if (!REGIONS.has(code)) REGIONS.set(code, { name, short: name, country: "US" });
for (const r of REGIONS.values()) r.slug = slugify(r.short);
const REGION_BY_SLUG = new Map([...REGIONS].map(([code, r]) => [r.slug, { code, ...r }]));

const TRADE_INTRO = {
  "IT & Software": "Software, websites, cloud, cybersecurity, data and IT services contracts",
  "Construction": "Construction, infrastructure, roads, water and building works",
  "Cleaning & Janitorial": "Janitorial, custodial and building cleaning contracts",
  "Landscaping & Snow": "Landscaping, grounds, tree care and winter maintenance contracts",
  "Security": "Security guard, patrol and alarm monitoring services",
  "Environmental": "Environmental assessment, remediation, monitoring and climate work",
  "Engineering & Architecture": "Engineering, architecture, design, inspection and study contracts",
  "Facility Maintenance & HVAC": "HVAC, mechanical, electrical, fire protection and building maintenance",
  "Consulting & Professional": "Consulting, advisory, training, research and professional services",
  "Goods & Equipment": "Supply and delivery of goods, vehicles, equipment and materials",
  "Other Services": "Other public-sector service contracts",
};

const place = (t) => {
  const r = REGIONS.get(t.region);
  const region = t.country === "US" ? (r?.name || "United States") : (r?.short || "Canada");
  return [t.city, region].filter(Boolean).join(", ");
};
const daysLeft = (t) => Math.max(0, Math.ceil((Date.parse(t.closes) - Date.now()) / DAY));
const closesText = (t) => `${t.approx ? "Closes about " : "Closes "}${fmtDate.format(new Date(t.closes))}`;
const askHref = (t) => "/fit-report?tender=" + encodeURIComponent(`${t.title}${t.buyer ? " (" + t.buyer + ")" : ""}${t.ref ? ", ref " + t.ref : ""}: ${t.url}`);
const tradePath = (cat) => `/tenders/trade/${slugify(cat)}`;
const regionPath = (code) => `/tenders/in/${REGIONS.get(code).slug}`;

function card(t) {
  const left = daysLeft(t);
  return `<li class="tender-card">
  <div class="tc-top"><span class="tc-cat">${esc(t.category)}</span><span class="tc-days${left <= 7 ? " soon" : ""}">${left <= 1 ? "Closes within a day" : `${t.approx ? "about " : ""}${left} days left`}</span></div>
  <a class="tc-title" href="/tenders/${esc(t.slug)}">${esc(t.title)}</a>
  <p class="tc-meta"><span>${esc(t.buyer || "Buyer named on notice")}</span><span>${esc(place(t))}</span></p>
  <p class="tc-facts"><span>${esc(closesText(t))}</span>${t.ref ? `<span>Ref ${esc(t.ref)}</span>` : ""}<span>${esc(t.source)}</span></p>
  <div class="tc-actions"><a class="tc-link" href="${esc(t.url)}" target="_blank" rel="noopener nofollow">View notice ↗</a><a class="tc-link tc-ask" href="${esc(askHref(t))}">Get this bid written →</a></div>
</li>`;
}

const counts = (list, key) => {
  const m = new Map();
  for (const t of list) if (t[key]) m.set(t[key], (m.get(t[key]) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

function browseBlock(tenders, { region, trade } = {}) {
  const regionLinks = counts(trade ? tenders.filter((t) => t.category === trade) : tenders, "region")
    .filter(([code, n]) => REGIONS.has(code) && n >= LANDING_MIN && code !== region)
    .map(([code, n]) => `<li><a href="${trade ? `${tradePath(trade)}/in/${REGIONS.get(code).slug}` : regionPath(code)}">${esc(REGIONS.get(code).short)}</a> <span>${fmtNum.format(n)}</span></li>`);
  const tradeLinks = counts(region ? tenders.filter((t) => t.region === region) : tenders, "category")
    .filter(([cat, n]) => n >= LANDING_MIN && cat !== trade)
    .map(([cat, n]) => `<li><a href="${region ? `${tradePath(cat)}/in/${REGIONS.get(region).slug}` : tradePath(cat)}">${esc(cat)}</a> <span>${fmtNum.format(n)}</span></li>`);
  if (!regionLinks.length && !tradeLinks.length) return "";
  return `<nav class="seo-browse" aria-label="Browse tenders">
  ${tradeLinks.length ? `<div><h2>${region ? `More trades in ${esc(REGIONS.get(region).short)}` : "Browse by trade"}</h2><ul>${tradeLinks.join("")}</ul></div>` : ""}
  ${regionLinks.length ? `<div><h2>${trade ? `${esc(trade)} in other places` : "Browse by province or state"}</h2><ul>${regionLinks.join("")}</ul></div>` : ""}
</nav>`;
}

const ctaBlock = `<aside class="tender-cta"><p><strong>Found a tender you want?</strong> We write the full proposal under your company name, you review it, and you submit it from your own portal account.</p><a class="btn btn-small" href="/fit-report">Talk to us <span class="arrow" aria-hidden="true">→</span></a></aside>`;
const noteBlock = `<p class="form-small tender-note">Listings come from the public feeds of CanadaBuys, bids&amp;tenders and Biddingo. Always check the official notice for the current closing date, addenda and documents.</p>`;

const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
const breadcrumbs = (origin, items) => jsonLd({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: origin + path })),
});
const crumbHtml = (items) => `<nav class="seo-crumbs" aria-label="Breadcrumb">${items.map(([name, path], i) => i === items.length - 1 ? `<span aria-current="page">${esc(name)}</span>` : `<a href="${path}">${esc(name)}</a>`).join(" › ")}</nav>`;

// ---------- page shell ----------
let shellCache = null;
async function shell(root) {
  if (!shellCache) {
    const html = fixSite(await readFile(join(root, "tender-shell.html"), "utf8"));
    const origin = (html.match(/rel="canonical" href="(https?:\/\/[^/"]+)/) || [])[1] || "";
    shellCache = { html, origin };
  }
  return shellCache;
}

async function renderShell(root, { path, title, desc, head, body, robots }) {
  const { html, origin } = await shell(root);
  let out = html
    .replace(/https?:\/\/[^"\s]+\/tender-shell/g, () => origin + path)
    .replace(/__TITLE__/g, () => esc(title))
    .replace(/__DESC__/g, () => esc(desc))
    .replace("__HEAD__", () => head)
    .replace("__BODY__", () => body);
  if (robots) out = out.replace(/<meta name="robots" content="[^"]*">/, () => `<meta name="robots" content="${robots}">`);
  return out;
}

const trimTitle = (s, max) => (s.length <= max ? s : s.slice(0, max - 1).replace(/\s+\S*$/, "") + "…");

// ---------- /tenders ----------
export async function renderIndex(root) {
  const { tenders, updatedAt } = await openTenders();
  let html = fixSite(await readFile(join(root, "tenders.html"), "utf8"));
  if (!tenders.length) return html;
  const week = tenders.filter((t) => Date.parse(t.closes) - Date.now() <= 7 * DAY).length;
  const mins = updatedAt ? Math.max(1, Math.round((Date.now() - Date.parse(updatedAt)) / 60000)) : null;
  html = html
    .replace('<dd id="stat-open">…</dd>', `<dd id="stat-open">${fmtNum.format(tenders.length)}</dd>`)
    .replace('<dd id="stat-week">…</dd>', `<dd id="stat-week">${fmtNum.format(week)}</dd>`)
    .replace('<dd id="stat-updated">…</dd>', `<dd id="stat-updated">${mins == null ? "…" : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`}</dd>`)
    .replace('Loading open tenders…', `Showing ${Math.min(INDEX_LIMIT, tenders.length)} of ${fmtNum.format(tenders.length)} open tenders`)
    .replace('<ol class="tender-list" id="tender-list"></ol>', () => `<ol class="tender-list" id="tender-list">${tenders.slice(0, INDEX_LIMIT).map(card).join("")}</ol>`)
    .replace('<p class="form-small tender-note">', () => `${browseBlock(tenders)}\n    <p class="form-small tender-note">`);
  return html;
}

// ---------- /tenders/... ----------
export async function renderTenderPath(root, pathname) {
  const path = pathname.replace(/\/+$/, "");
  const { tenders } = await openTenders();
  const { origin } = await shell(root);

  // /tenders/trade/<trade>[/in/<region>]
  let m = path.match(/^\/tenders\/trade\/([a-z0-9-]+)(?:\/in\/([a-z0-9-]+))?$/);
  if (m) {
    const trade = [...new Set(tenders.map((t) => t.category))].find((c) => slugify(c) === m[1]);
    const region = m[2] ? REGION_BY_SLUG.get(m[2]) : null;
    if (!trade || (m[2] && !region)) return null;
    const list = tenders.filter((t) => t.category === trade && (!region || t.region === region.code));
    if (!list.length) return null;
    return landing(root, origin, { path, list, all: tenders, trade, region });
  }
  // /tenders/in/<region>
  m = path.match(/^\/tenders\/in\/([a-z0-9-]+)$/);
  if (m) {
    const region = REGION_BY_SLUG.get(m[1]);
    if (!region) return null;
    const list = tenders.filter((t) => t.region === region.code);
    if (!list.length) return null;
    return landing(root, origin, { path, list, all: tenders, region });
  }
  // /tenders/<slug>
  m = path.match(/^\/tenders\/([a-z0-9-]+)$/);
  if (m) {
    const t = tenders.find((x) => x.slug === m[1]);
    if (!t) return null;
    return detail(root, origin, t, tenders);
  }
  return null;
}

async function detail(root, origin, t, all) {
  const path = `/tenders/${t.slug}`;
  const regionName = REGIONS.get(t.region)?.short;
  const crumbs = [["Tenders", "/tenders"]];
  if (regionName) crumbs.push([regionName, regionPath(t.region)]);
  crumbs.push([trimTitle(t.title, 60), path]);
  const related = all.filter((x) => x !== t && x.category === t.category && x.region === t.region).slice(0, 8);
  if (related.length < 8) related.push(...all.filter((x) => x !== t && x.category === t.category && x.region !== t.region).slice(0, 8 - related.length));
  const left = daysLeft(t);
  const where = place(t);
  const title = trimTitle(`${t.title} | ${t.buyer || where} tender`, 70);
  const desc = `Open ${t.category.toLowerCase()} tender${t.buyer ? ` from ${t.buyer}` : ""} in ${where}. ${closesText(t)}${t.ref ? `, ref ${t.ref}` : ""}. See the official notice, or have xBids write a ready-to-submit bid.`;

  const head = `    ${crumbHtml(crumbs)}
    <p class="eyebrow">Open tender · ${esc(t.category)}</p>
    <h1 class="seo-h1">${esc(t.title)}</h1>
    <p class="lede">${esc(t.buyer || "Buyer named on the notice")} · ${esc(where)}</p>
    <div class="actions">
      <a class="btn" href="${esc(askHref(t))}">Get this bid written <span class="arrow" aria-hidden="true">→</span></a>
      <a class="btn btn-ghost" href="${esc(t.url)}" target="_blank" rel="noopener nofollow">View the official notice ↗</a>
    </div>`;

  const body = `    <dl class="seo-facts">
      <div><dt>Closes</dt><dd>${esc(fmtDate.format(new Date(t.closes)))}${t.approx ? " (approximate)" : ""}<small>${left <= 1 ? "within a day" : `${t.approx ? "about " : ""}${left} days left`}</small></dd></div>
      <div><dt>Buyer</dt><dd>${esc(t.buyer || "Named on the notice")}</dd></div>
      <div><dt>Location</dt><dd>${esc(where)}</dd></div>
      <div><dt>Trade</dt><dd><a href="${tradePath(t.category)}">${esc(t.category)}</a></dd></div>
      ${t.ref ? `<div><dt>Reference</dt><dd>${esc(t.ref)}</dd></div>` : ""}
      <div><dt>Posted on</dt><dd>${esc(t.source)}</dd></div>
    </dl>
    <div class="seo-pitch">
      <h2>Want to bid on this?</h2>
      <p>xBids reads the full solicitation, checks every mandatory requirement against your experience, and tells you whether it's worth bidding. If it is, we write the complete proposal under your company name, you review it, and you submit it from your own portal account before the deadline.</p>
      <p><a href="${esc(askHref(t))}">Get a free fit check on this tender →</a></p>
    </div>
    ${related.length ? `<h2 class="seo-related-h">Similar open tenders</h2><ol class="tender-list">${related.map(card).join("")}</ol>` : ""}
    ${browseBlock(all, { region: t.region, trade: t.category })}
    ${noteBlock}
    ${breadcrumbs(origin, crumbs)}`;
  return renderShell(root, { path, title, desc, head, body });
}

async function landing(root, origin, { path, list, all, trade, region }) {
  const where = region ? (region.code === "CA" ? "Canada (federal)" : region.short) : "Canada and the US";
  const subject = trade ? `${trade} tenders` : "government tenders";
  const h1 = `Open ${subject} in ${where}`;
  const crumbs = [["Tenders", "/tenders"]];
  if (trade) crumbs.push([trade, tradePath(trade)]);
  if (region) crumbs.push([region.short, path]);
  const introTrade = trade ? `${TRADE_INTRO[trade] || trade} from public buyers` : "Open RFPs, RFQs and tenders from public buyers";
  const introWhere = region ? (region.code === "CA" ? "across Canada, posted by federal departments and agencies" : region.country === "US" ? `in ${region.name}, posted by state and local governments` : `in ${region.name}: provincial ministries, municipalities, school boards, hospitals and agencies`) : "in Canada and the US";
  const shown = list.slice(0, LIST_LIMIT);
  const soon = list.filter((t) => daysLeft(t) <= 7).length;

  const head = `    ${crumbHtml(crumbs)}
    <p class="eyebrow">Live tender list · updated every few hours</p>
    <h1 class="seo-h1">${esc(h1)}</h1>
    <p class="lede">${esc(introTrade)} ${esc(introWhere)}. ${fmtNum.format(list.length)} open now, ${fmtNum.format(soon)} closing within 7 days. Each one links to the official notice.</p>
    <div class="actions">
      <a class="btn" href="/fit-report">Get matched tenders free <span class="arrow" aria-hidden="true">→</span></a>
      <a class="btn btn-ghost" href="/tenders">Search all tenders</a>
    </div>`;

  const body = `    ${ctaBlock}
    <p class="tender-count">Showing ${fmtNum.format(shown.length)} of ${fmtNum.format(list.length)} open tenders, soonest closing first</p>
    <ol class="tender-list">${shown.map(card).join("")}</ol>
    ${browseBlock(all, { region: region?.code, trade })}
    ${noteBlock}
    ${breadcrumbs(origin, crumbs)}
    ${jsonLd({ "@context": "https://schema.org", "@type": "ItemList", name: h1, numberOfItems: list.length, itemListElement: shown.slice(0, 50).map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${origin}/tenders/${t.slug}`, name: t.title })) })}`;
  const desc = `${fmtNum.format(list.length)} open ${subject.toLowerCase().replace("government ", "public ")} in ${where}, updated every few hours from CanadaBuys, bids&tenders and Biddingo. See each notice, or have xBids write the bid.`;
  return renderShell(root, { path, title: `${h1} | xBids`, desc, head, body });
}

// ---------- 404 for closed or unknown tenders ----------
export async function renderGone(root, pathname) {
  const head = `    <p class="eyebrow">Tender not found</p>
    <h1 class="seo-h1">This tender has closed or is no longer listed.</h1>
    <p class="lede">Tenders drop off the list once they close. Search the open ones, or tell us what you sell and we'll send you the ones that fit.</p>
    <div class="actions"><a class="btn" href="/tenders">Search open tenders</a><a class="btn btn-ghost" href="/fit-report">Get matched tenders free</a></div>`;
  return renderShell(root, { path: pathname, title: "Tender not found | xBids", desc: "This tender has closed or is no longer listed.", head, body: "", robots: "noindex, follow" });
}

// ---------- /sitemap.xml ----------
export async function renderSitemap(root) {
  const base = fixSite(await readFile(join(root, "sitemap.xml"), "utf8"));
  const { tenders } = await openTenders();
  const { origin } = await shell(root);
  const today = new Date().toISOString().slice(0, 10);
  const urls = new Set();
  for (const [code, n] of counts(tenders, "region")) if (REGIONS.has(code) && n >= LANDING_MIN) urls.add(regionPath(code));
  for (const [cat, n] of counts(tenders, "category")) {
    if (n < LANDING_MIN) continue;
    urls.add(tradePath(cat));
    for (const [code, k] of counts(tenders.filter((t) => t.category === cat), "region")) if (REGIONS.has(code) && k >= LANDING_MIN) urls.add(`${tradePath(cat)}/in/${REGIONS.get(code).slug}`);
  }
  for (const t of tenders) urls.add(`/tenders/${t.slug}`);
  const extra = [...urls].map((u) => `<url><loc>${origin}${u}</loc><lastmod>${today}</lastmod><priority>${u.startsWith("/tenders/in/") || u.startsWith("/tenders/trade/") ? "0.7" : "0.5"}</priority></url>`).join("");
  return base.replace("</urlset>", () => `${extra}</urlset>`);
}
