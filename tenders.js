// Live open-tenders feed for /tenders. Pulls three public sources (no logins), normalizes them
// into one list, and refreshes every few hours in memory:
//   CanadaBuys   open tender notices CSV (federal + many broader public sector buyers)
//   bids&tenders public opportunity list (Canadian municipalities, *.bidsandtenders.ca)
//   Biddingo     public search API (Canada + US; buyer name is masked on the free tier)
// Every record links to the official notice. Nothing here logs in or registers on a portal.

import { createHash } from "node:crypto";

const REFRESH_MS = 6 * 60 * 60 * 1000;
const UA = "Mozilla/5.0 (compatible; xBid/1.0; +https://xbids.247labs.com/tenders)";
const CANADABUYS_CSV = "https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv";
const BT_LIST = "https://opportunities.bidsandtenders.com/bid-opportunities/Embed?status=Open&pageSize=50&page=";
const BIDDINGO_API = "https://api.biddingo.com/restapi/v2/noauthorize/bids?statuses=1&sort=postedDate:desc&limit=500&offset=";
// Public bid page; the old index.main?toPage=... links now 404
const BIDDINGO_DETAIL = "https://www.biddingo.com/dashboard/bid";

export const PROVINCES = {
  "Alberta": "AB", "British Columbia": "BC", "Manitoba": "MB", "New Brunswick": "NB", "Newfoundland and Labrador": "NL",
  "Nova Scotia": "NS", "Northwest Territories": "NT", "Nunavut": "NU", "Ontario": "ON", "Prince Edward Island": "PE",
  "Quebec": "QC", "Québec": "QC", "Saskatchewan": "SK", "Yukon": "YT",
};
export const STATES = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA", Colorado: "CO", Connecticut: "CT", Delaware: "DE",
  "District of Columbia": "DC", Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA",
  Kansas: "KS", Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI", Minnesota: "MN",
  Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
  "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK", Oregon: "OR",
  Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT",
  Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI", Wyoming: "WY",
};
// bids&tenders only gives the buyer's time zone; good enough to place a municipality in its province
const TZ_PROVINCE = {
  "America/St_Johns": "NL", "America/Halifax": "NS", "America/Moncton": "NB", "America/Toronto": "ON", "America/Winnipeg": "MB",
  "America/Regina": "SK", "America/Edmonton": "AB", "America/Vancouver": "BC", "America/Whitehorse": "YT",
};
const BIDDINGO_TZ = { PT: "-08:00", MT: "-07:00", CT: "-06:00", ET: "-05:00", AT: "-04:00", NT: "-03:30" };

// First match wins, so the specific trades sit above the broad buckets
const CATEGORIES = [
  ["IT & Software", /\b(software|saas|website|web site|web portal|cyber|it services|information technology|i\.t\.|network|cloud|data (analytics|management|platform)|database|erp|crm|application development|digital|microsoft|server|computer|telecom|wi-?fi|gis|artificial intelligence|ai\b|cctv|access control|systems? integration|managed services|help ?desk|penetration test|privacy impact|platform|observability|scada|it infrastructure|telephony|licensing solution|software solution|technology|tracking system|forecasting system|dispatch tool|supervisory control|public address system|management system|information system|portal)/i],
  ["Construction", /\b(sewer|catch ?basin|culvert|watermain|ditching|storm ?(water|line)|wet well|siphon|pumping station)/i],
  ["Cleaning & Janitorial", /\b(janitor|custodial|caretak|entretien ménager|window (washing|cleaning)|carpet cleaning|(building|office|facility|facilities|commercial|general|daily|interior) cleaning|cleaning services)/i],
  ["Landscaping & Snow", /\b(landscap|grass|mowing|turf|tree (removal|pruning|planting|maintenance|services)|forestry|snow|salting|winter (control|maintenance)|de-?icing|vegetation|horticult|irrigation|park maintenance|déneigement)/i],
  ["Security", /\b(security guard|security services|patrol|guard services|commissionaire|alarm monitoring)/i],
  ["Environmental", /\b(environmental|contaminat|remediation|site assessment|esa\b|phase (i|ii|one|two)\b|hazardous material|designated substance|asbestos|mould|indoor air|ecolog|wildlife|species at risk|wetland|groundwater|landfill monitoring|waste audit|climate|water quality|monitoring program|spill|biolog|fisheries|archaeolog|landfill gas|leachate|pfas|caribou|recycling program)/i],
  ["Engineering & Architecture", /\b(engineering|engineer|architect|design services|geotechnical|structural|building condition|condition assessment|heritage|surveying|survey services|feasibility study|master plan|traffic study|hydrogeolog|inspection services|commissioning|contract administration)/i],
  ["Facility Maintenance & HVAC", /\b(hvac|mechanical maintenance|elevator|boiler|chiller|plumbing|electrical maintenance|fire (alarm|protection|sprinkler)|pest control|generator|roof(ing)? (maintenance|repair)|facility maintenance|building maintenance|refrigeration|ventilation)/i],
  ["Consulting & Professional", /\b(consult|advisory|strategic plan|review of|evaluation|audit(?!orium)|study|training|facilitat|engagement|research|communications|marketing|translation|legal|actuar|appraisal|recruit|staffing|human resources|hr |competency|benefits|escrow|insurance|planning services|management services|professional services)/i],
  ["Construction", /\b(construction|reconstruction|general contract|carpentry|re-?roof|refurbish|re-?pipe|pipe|reservoir|pump(ing)? station|lift station|dam\b|marina|wharf|dock|fencing|playground|lighting|resurfacing|grading|drainage|renovation|rehabilitation|replacement|install|paving|asphalt|road|bridge|watermain|sewer|culvert|demolition|roofing|concrete|retrofit|upgrade|expansion|building|works)/i],
  ["Goods & Equipment", /\b(supply and deliver|supply & deliver|supply of|purchase of|equipment|machine|vehicle|truck|furniture|uniform|parts|materials|chemicals|fuel|tires|licen[cs]e|hardware|printing|food)/i],
];
// Notices that announce a sole-source award rather than invite bids
const NOT_OPEN = /advance contract award|\bACAN\b|^NOI\b|notice of (proposed procurement|intent)/i;
const CANADABUYS_CATEGORY = { "*CNST": "Construction", "*GD": "Goods & Equipment" };
const BIDDINGO_TYPE = { C: "Construction", G: "Goods & Equipment" };

function categorize(text, fallback) {
  for (const [name, re] of CATEGORIES) if (re.test(text)) return name;
  return fallback || "Other Services";
}

// Small RFC 4180 parser: quoted fields may hold commas and newlines
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const decode = (s) => String(s || "")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/\s+/g, " ").trim();

async function get(url, type = "text") {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: type === "json" ? "application/json" : "*/*" }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return type === "json" ? res.json() : res.text();
}

async function fromCanadaBuys() {
  const rows = parseCsv((await get(CANADABUYS_CSV)).replace(/^﻿/, ""));
  const head = rows.shift();
  const col = (row, name) => row[head.findIndex((h) => h.startsWith(name))] || "";
  const out = [];
  for (const row of rows) {
    if (row.length < head.length / 2) continue;
    const method = col(row, "procurementMethod-methodeApprovisionnement-eng");
    if (!/^Competitive/.test(method)) continue;
    const title = decode(col(row, "title-titre-eng"));
    if (NOT_OPEN.test(title)) continue;
    const closes = col(row, "tenderClosingDate");
    const url = col(row, "noticeURL-URLavis-eng");
    if (!title || !closes || !url) continue;
    const delivery = col(row, "regionsOfDelivery-regionsLivraison-eng");
    const province = PROVINCES[col(row, "contractingEntityAddressProvince-entiteContractanteAdresseProvince-eng")] || "";
    const cat = col(row, "procurementCategory-categorieApprovisionnement").trim();
    out.push({
      title,
      buyer: decode(col(row, "contractingEntityName-nomEntitContractante-eng")),
      city: decode(col(row, "contractingEntityAddressCity-entiteContractanteAdresseVille-eng")),
      region: /^\*?(Canada|National)/i.test(delivery.trim()) ? "CA" : province,
      country: "CA",
      ref: col(row, "solicitationNumber-numeroSollicitation") || col(row, "referenceNumber-numeroReference"),
      // CanadaBuys closing times are Eastern unless stated
      closes: closes.length === 19 ? closes + "-05:00" : closes,
      url,
      source: "CanadaBuys",
      category: categorize(title + " " + col(row, "gsinDescription-nibsDescription-eng") + " " + col(row, "unspscDescription-eng"), CANADABUYS_CATEGORY[cat]),
    });
  }
  return out;
}

async function fromBidsAndTenders() {
  const out = [];
  for (let page = 0; page < 40; page++) {
    const html = await get(BT_LIST + page);
    const rows = html.split('<tr class="bt-row">').slice(1);
    if (!rows.length) break;
    for (const row of rows) {
      const url = (row.match(/href="(https:\/\/[^"]+bidsandtenders\.ca\/[^"]+)"/) || [])[1];
      if (!url) continue; // .net buyers are US and are covered elsewhere
      const name = decode((row.match(/bt-bid-name">([\s\S]*?)<\/td>/) || [])[1]).replace(/<span class="bt-fee-marker"[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      const dates = [...row.matchAll(/data-utc="([^"]+)"/g)].map((m) => m[1]);
      const tz = (row.match(/data-source-tz="([^"]+)"/) || [])[1];
      const closes = dates[1] && dates[1].replace(/\.\d+Z$/, "Z");
      if (!name || !closes || NOT_OPEN.test(name)) continue;
      const split = name.match(/^([A-Z0-9][\w./-]*\d[\w./-]*)\s+-\s+(.+)$/);
      out.push({
        title: split ? split[2] : name,
        buyer: decode((row.match(/bt-cell--org">([\s\S]*?)<\/td>/) || [])[1]),
        city: "",
        region: TZ_PROVINCE[tz] || "",
        country: "CA",
        ref: split ? split[1] : "",
        closes,
        url,
        source: "bids&tenders",
        category: categorize(name),
      });
    }
    if (rows.length < 50) break;
  }
  return out;
}

async function fromBiddingo() {
  const out = [];
  // offset is a page index, not a row offset
  for (let page = 0; page < 20; page++) {
    const data = await get(BIDDINGO_API + page, "json");
    const bids = data.bidInfoList || [];
    for (const b of bids) {
      if (!b.tenderName || !b.biddingoTenderId || NOT_OPEN.test(b.tenderName)) continue;
      const country = b.country === "Canada" ? "CA" : b.country === "United States" ? "US" : "";
      if (!country) continue;
      let closes = "";
      if (b.tenderClosingDate) closes = b.tenderClosingDate.replace(" ", "T").replace(/\.\d+$/, "") + (BIDDINGO_TZ[b.tenderClosingDateTimeZone] || "-05:00");
      // Free listings only give days left: assume 2 pm local on that day and mark it approximate
      const approx = !b.tenderClosingDate;
      if (approx && Number.isFinite(b.daysleft)) {
        const day = new Date(Date.now() - 5 * 3_600_000 + b.daysleft * 86_400_000).toISOString().slice(0, 10);
        closes = `${day}T14:00:00${BIDDINGO_TZ[b.tenderClosingDateTimeZone] || "-05:00"}`;
      }
      if (!closes) continue;
      const masked = (v) => (!v || /^O(XO)+X?$/.test(v) ? "" : v);
      out.push({
        title: decode(b.tenderName),
        buyer: masked(b.buyerName),
        city: b.city || "",
        region: (country === "CA" ? PROVINCES[b.province] : STATES[b.province]) || "",
        country,
        ref: masked(b.tenderNumber),
        closes,
        url: `${BIDDINGO_DETAIL}/${b.buyerSysId || 1}/${b.buyerOrgId}/${b.biddingoTenderId}/verification`,
        source: "Biddingo",
        category: categorize(b.tenderName, BIDDINGO_TYPE[b.bidType]),
        approx,
      });
    }
    if (bids.length < 500 || (page + 1) * 500 >= (data.bidCount || 0)) break;
  }
  return out;
}

const SOURCES = { canadabuys: fromCanadaBuys, bidsandtenders: fromBidsAndTenders, biddingo: fromBiddingo };
const state = { tenders: [], sources: {}, lastGood: {}, updatedAt: null, body: null, loading: null };
const RETRY_MS = 15 * 60 * 1000;

// Stable page address for a tender: readable title words plus a short hash of its official URL
export function slugFor(t) {
  const words = t.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const cut = words.length > 70 ? words.slice(0, 70).replace(/-[^-]*$/, "") : words;
  return `${cut || "tender"}-${createHash("sha1").update(t.url).digest("hex").slice(0, 6)}`;
}

// Same tender is often cross-posted; keep the copy with a named buyer
const key = (t) => t.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const score = (t) => (t.buyer ? 2 : 0) + (t.approx ? 0 : 1);

async function refresh() {
  const results = await Promise.allSettled(Object.entries(SOURCES).map(async ([name, fn]) => [name, await fn()]));
  const now = Date.now();
  const merged = new Map();
  const sources = {};
  let failed = false;
  for (const [i, r] of results.entries()) {
    const name = Object.keys(SOURCES)[i];
    let list;
    if (r.status === "fulfilled" && r.value[1].length) {
      list = state.lastGood[name] = r.value[1];
    } else {
      // A source that fails or comes back empty keeps its last good list, and we retry soon
      failed = true;
      console.error("tenders source failed", name, r.reason?.message || r.reason || "empty");
      list = state.lastGood[name];
      if (!list) continue;
    }
    sources[name] = list.length;
    for (const t of list) {
      if (!(Date.parse(t.closes) > now)) continue;
      // Same title closing within 3 days of another copy is the same tender
      let k = key(t);
      const prev = merged.get(k);
      if (prev && Math.abs(Date.parse(prev.closes) - Date.parse(t.closes)) > 3 * 86_400_000) k += "|" + t.closes.slice(0, 10);
      const kept = merged.get(k);
      if (!kept || score(t) > score(kept)) merged.set(k, t);
    }
  }
  // A failed refresh keeps the last good list rather than emptying the page
  if (!merged.size && state.tenders.length) return;
  state.tenders = [...merged.values()].sort((a, b) => a.closes.localeCompare(b.closes));
  for (const t of state.tenders) t.slug = slugFor(t);
  state.sources = sources;
  state.updatedAt = new Date().toISOString();
  state.body = JSON.stringify({ updatedAt: state.updatedAt, sources, count: state.tenders.length, tenders: state.tenders.map((t) => [t.title, t.buyer, t.city, t.region, t.country, t.ref, t.closes, t.url, t.source, t.category, t.approx ? 1 : 0, t.slug]) });
  console.log(`tenders refreshed: ${state.tenders.length} open`, JSON.stringify(sources));
  if (failed) setTimeout(load, RETRY_MS);
}

function load() {
  if (!state.loading) state.loading = refresh().catch((err) => console.error("tenders refresh", err)).finally(() => { state.loading = null; });
  return state.loading;
}

export function startTenders() {
  load();
  setInterval(load, REFRESH_MS).unref();
}

// JSON body for /api/tenders; waits for the first load on a cold start
export async function tendersJson() {
  if (!state.body) await load();
  if (state.body && Date.now() - Date.parse(state.updatedAt) > REFRESH_MS) load();
  return state.body;
}

// Open tenders for server-rendered pages; waits for the first load on a cold start
export async function openTenders() {
  if (!state.body) await load();
  const now = Date.now();
  return { tenders: state.tenders.filter((t) => Date.parse(t.closes) > now), updatedAt: state.updatedAt };
}
