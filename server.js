// Node server for any Node 18+ host. No dependencies.
// Serves the built pages and assets with compression and caching, redirects old
// .html addresses to clean URLs, and takes fit report requests (saved and forwarded).
//
// Environment (host environment variables):
//   PORT                  set by the host
//   FORM_WEBHOOK_URL      where each fit report request and prospect intake is forwarded (GoHighLevel, Zapier, Make).
//                         Fit report requests are also saved to leads/fit-reports.jsonl either way.
//   SITE_URL              the live address, e.g. https://xbids.ca; replaces the placeholder domain in pages and the sitemap

import { createServer } from "node:http";
import { appendFile, mkdir, readFile, readdir, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync, constants as zlib } from "node:zlib";
import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { startTenders, tendersJson, openTenders } from "./tenders.js";
import { INDUSTRIES, SAMPLES, guessIndustry } from "./industry.js";
import { fixSite, renderIndex, renderTenderPath, renderGone, renderSitemap } from "./seo.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const PAGES = new Set(["team", "your-portal", "login", "demo", "tenders", "pricing", "how-it-works", "fit-report", "about", "faq", "terms", "privacy", "rfp-writing-services-ontario", "government-proposal-writer-canada", "canadabuys-tenders", "municipal-tenders"]);
const ROOT_FILES = new Set(["robots.txt", "sitemap.xml"]);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".svg", ".txt", ".xml"]);
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

// Prospect intake links: /start/<token> renders start.html with intake/<token>.json embedded
const TOKEN = /^[a-z0-9]+-[a-f0-9]{6}$/;
const PRIVATE_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const INTAKE_FIELDS = ["first_tender", "legal_name", "website", "head_office", "team_size", "contact_name", "contact_title", "contact_email", "contact_phone", "services", "public_work", "vehicles", "certs", "references", "people", "insurance", "signatory", "notes"];

async function loadIntake(token) {
  if (!TOKEN.test(token)) return null;
  const raw = await readFile(join(ROOT, "intake", `${token}.json`), "utf8").catch(() => null);
  return raw && JSON.parse(raw);
}

// Compressed bodies are cached in memory; the site is small and files only change on redeploy
const cache = new Map();

// Map a URL path to a file we are willing to serve, or to a redirect for old .html addresses
function resolve(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/\\/g, "/");
  if (clean.includes("..")) return null;
  if (clean === "/") return { file: "index.html" };
  if (clean === "/index.html") return { redirect: "/" };
  const name = clean.replace(/^\//, "").replace(/\/$/, "");
  if (name.endsWith(".html") && PAGES.has(name.slice(0, -5))) return { redirect: "/" + name.slice(0, -5) };
  if (PAGES.has(name)) return { file: `${name}.html` };
  if (ROOT_FILES.has(name)) return { file: name };
  if (clean.startsWith("/assets/")) return { file: clean.slice(1) };
  return null;
}

async function load(file, encoding) {
  const key = `${file}|${encoding}`;
  if (cache.has(key)) return cache.get(key);
  let raw = await readFile(join(ROOT, file));
  if ([".html", ".xml", ".txt"].includes(extname(file))) raw = Buffer.from(fixSite(raw.toString("utf8")));
  let body = raw;
  if (encoding === "br") body = brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } });
  else if (encoding === "gzip") body = gzipSync(raw, { level: 9 });
  cache.set(key, body);
  return body;
}

async function serveFile(req, res, file, query) {
  const ext = extname(file);
  const accept = String(req.headers["accept-encoding"] || "");
  const encoding = !COMPRESSIBLE.has(ext) ? null : /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : null;
  const body = await load(file, encoding);
  const versioned = file.startsWith("assets/") && query.has("v");
  const headers = {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    // Versioned assets (?v=hash, added by build.py) never change; everything else revalidates
    "Cache-Control": versioned ? "public, max-age=31536000, immutable" : file.startsWith("assets/") ? "public, max-age=86400" : "public, max-age=0, must-revalidate",
    Vary: "Accept-Encoding",
    ...SECURITY_HEADERS,
  };
  if (encoding) headers["Content-Encoding"] = encoding;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

// /api/fit-report: every request is saved to leads/fit-reports.jsonl and logged, then forwarded to
// FORM_WEBHOOK_URL when it is set (GoHighLevel, Zapier, Make). A hidden field and a per-address limit stop bots.
const leadLimits = new Map(); // ip -> {count, until}
async function handleFitReport(req, res) {
  const reply = (status, body) => res.writeHead(status, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify(body));
  const raw = await readBody(req, 50_000);
  if (raw === null) return reply(413, { ok: false });
  let data;
  try { data = JSON.parse(raw); } catch { return reply(400, { ok: false, error: "Invalid request" }); }
  if (String(data.company_url_2 || "").trim()) return reply(200, { ok: true }); // bot
  const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "";
  const seen = leadLimits.get(ip);
  const fresh = seen && seen.until > Date.now() ? seen : { count: 0, until: Date.now() + 3_600_000 };
  if (fresh.count >= 5) return reply(429, { ok: false, error: "Too many requests. Try again in an hour." });
  leadLimits.set(ip, { ...fresh, count: fresh.count + 1 });
  const fields = ["name", "email", "company", "website", "industry", "regions", "services", "contract_size", "bid_before", "tender", "interest"];
  const lead = Object.fromEntries(fields.map((k) => [k, String(data[k] || "").slice(0, 3000).trim()]));
  const missing = ["name", "email", "company", "industry"].filter((k) => !lead[k]);
  if (missing.length || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return reply(400, { ok: false, error: "Please fill in your name, work email, company and industry." });
  lead.source = "xBid fit report";
  lead.received_at = new Date().toISOString();
  console.log("fit-report", JSON.stringify(lead));
  let saved = false, forwarded = false;
  try {
    await mkdir(join(ROOT, "leads"), { recursive: true });
    await appendFile(join(ROOT, "leads", "fit-reports.jsonl"), JSON.stringify(lead) + "\n");
    saved = true;
  } catch (err) { console.error("lead save failed", err.message); }
  if (process.env.FORM_WEBHOOK_URL) {
    const r = await fetch(process.env.FORM_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ _subject: `Fit report request: ${lead.company}`, _replyto: lead.email, ...lead }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    forwarded = Boolean(r?.ok);
    if (!forwarded) console.error("lead webhook failed", r?.status);
  }
  return saved || forwarded ? reply(200, { ok: true }) : reply(502, { ok: false });
}

// POST /api/chat {email, message, company, industry}: a reply to Zaid from the preview board chat
async function handleChat(req, res) {
  const reply = (status, body) => res.writeHead(status, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify(body));
  const raw = await readBody(req, 10_000);
  if (raw === null) return reply(413, { ok: false });
  let data;
  try { data = JSON.parse(raw); } catch { return reply(400, { ok: false }); }
  if (String(data.company_url_2 || "").trim()) return reply(200, { ok: true }); // bot
  const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "";
  const seen = leadLimits.get(ip);
  const fresh = seen && seen.until > Date.now() ? seen : { count: 0, until: Date.now() + 3_600_000 };
  if (fresh.count >= 5) return reply(429, { ok: false, error: "Too many messages. Try again in an hour." });
  leadLimits.set(ip, { ...fresh, count: fresh.count + 1 });
  const lead = Object.fromEntries(["email", "message", "company", "industry"].map((k) => [k, String(data[k] || "").slice(0, 3000).trim()]));
  if (!lead.message || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return reply(400, { ok: false, error: "Add your email and a message." });
  lead.source = "xBid preview chat";
  lead.received_at = new Date().toISOString();
  console.log("chat", JSON.stringify(lead));
  let saved = false, forwarded = false;
  try {
    await mkdir(join(ROOT, "leads"), { recursive: true });
    await appendFile(join(ROOT, "leads", "chat.jsonl"), JSON.stringify(lead) + "\n");
    saved = true;
  } catch (err) { console.error("chat save failed", err.message); }
  if (process.env.FORM_WEBHOOK_URL) {
    const r = await fetch(process.env.FORM_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ _subject: `Chat reply to Zaid: ${lead.company || lead.email}`, _replyto: lead.email, ...lead }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    forwarded = Boolean(r?.ok);
  }
  return saved || forwarded ? reply(200, { ok: true }) : reply(502, { ok: false });
}

// bids&tenders gives only a per-buyer time zone, and it is often wrong: BC buyers (Metro Vancouver,
// Fraser Health) come back as America/Whitehorse, which tenders.js reads as Yukon; Alberta buyers come
// back as America/Regina (Saskatchewan); Government of Yukon comes back as America/Phoenix. So for
// bids&tenders we place the buyer by name or portal subdomain first, then trust only the time zones
// that point at one province. Anything still unclear gets no province and shows as "Canada".
const PLACE_HINTS = [
  ["YT", /\byukon\b|whitehorse|carcross|tagish|dawson city|watson lake|haines junction|kluane|teslin|vuntut|gwitchin|kwanlin|ta.an kw|champagne and aishihik|selkirk first nation|na-cho|tr.ond|little salmon|liard first nation/i],
  ["BC", /british columbia|\bb\.?c\.? (hydro|housing|transit|ferries)|vancouver|langley|lake country|fraser (health|valley)|interior health|island health|northern health|kelowna|abbotsford|chilliwack|surrey|burnaby|coquitlam|new westminster|maple ridge|pitt meadows|\bdelta\b|squamish|whistler|nanaimo|comox|campbell river|courtenay|city of victoria|capital regional district|saanich|prince george|kamloops|penticton|vernon|cranbrook|\bnelson\b|okanagan|kootenay|sunshine coast|powell river|port alberni|cowichan|metrovancouver|\bdnv\b|\bsd\d+\b|school district no/i],
  ["AB", /\balberta\b|calgary|edmonton|lethbridge|red deer|medicine hat|grande prairie|wood buffalo|\brmwb\b|fort mcmurray|okotoks|airdrie|canmore|st\.? albert|stalbert|strathcona county|parkland county|leduc|spruce grove|cold lake|flagstaff|countygp|lloydminster/i],
  ["SK", /saskatchewan|saskatoon|regina|moose jaw|prince albert|swift current|yorkton/i],
  ["MB", /manitoba|winnipeg|brandon|steinbach/i],
  ["NB", /new brunswick|nouveau-brunswick|moncton|saint john\b|saintjohn|fredericton|miramichi|dieppe|mount allison|\bmta\b/i],
  ["NS", /nova scotia|halifax|dartmouth|cape breton|\bchester\b|lunenburg|truro/i],
  ["PE", /prince edward island|charlottetown|summerside/i],
  ["NL", /newfoundland|labrador|st\.? john.?s|stjohns|nlhydro/i],
];
// Time zones (as tenders.js maps them) that bids&tenders also uses for buyers in other provinces
const AMBIGUOUS_TZ = new Set(["SK", "NS"]);
const PACIFIC_TZ = /^(America\/(Vancouver|Los_Angeles|Whitehorse)|US\/Pacific|Canada\/Pacific|PST|PDT|PT|Pacific( (Standard|Daylight) Time)?)$/i;

// Province code for a tender, or "" when it is genuinely unclear (the page then says "Canada")
function regionFor(t) {
  if (t.country !== "CA" || t.source !== "bids&tenders") return t.region || "";
  if (t.tz && PACIFIC_TZ.test(t.tz)) return "BC";
  const host = (String(t.url || "").match(/^https?:\/\/([^./]+)\./) || [])[1] || "";
  const text = `${t.buyer || ""} ${host}`;
  // Names only settle the provinces bids&tenders gets wrong (YT, the shared AB/SK and NS/NB time zones, or none)
  if (!t.region || t.region === "YT" || AMBIGUOUS_TZ.has(t.region)) for (const [code, re] of PLACE_HINTS) if (re.test(text)) return code;
  // America/Whitehorse on bids&tenders is the Pacific (BC) buyers; Yukon buyers are caught by name above
  if (t.region === "YT") return "BC";
  return AMBIGUOUS_TZ.has(t.region) ? "" : t.region || "";
}

// Fix regions in place on the shared tender objects, so seo.js pages and the preview board agree
const placed = new WeakSet();
async function placeTenders() {
  const { tenders } = await openTenders();
  for (const t of tenders) if (!placed.has(t)) { t.region = regionFor(t); placed.add(t); }
}

// Same fix for the /api/tenders JSON, whose rows are [title, buyer, city, region, country, ref, closes, url, source, ...]
let placedBody = { from: null, body: null };
function placeBody(body) {
  if (placedBody.from === body) return placedBody.body;
  let out = body;
  try {
    const data = JSON.parse(body);
    for (const r of data.tenders || []) r[3] = regionFor({ buyer: r[1], region: r[3], country: r[4], url: r[7], source: r[8] });
    out = JSON.stringify(data);
  } catch (err) { console.error("tender regions", err); }
  placedBody = { from: body, body: out };
  return out;
}

// /api/tenders: the merged live feed, compressed once per refresh
let tendersCache = { body: null, br: null, gzip: null };
async function serveTenders(req, res) {
  const feed = await tendersJson();
  if (!feed) { res.writeHead(503, { "Content-Type": "application/json" }).end('{"tenders":[]}'); return; }
  const body = placeBody(feed);
  if (tendersCache.body !== body) {
    const raw = Buffer.from(body);
    tendersCache = { body, br: brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 6 } }), gzip: gzipSync(raw, { level: 6 }), raw };
  }
  const accept = String(req.headers["accept-encoding"] || "");
  const encoding = /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : null;
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=900", Vary: "Accept-Encoding", ...SECURITY_HEADERS };
  if (encoding) headers["Content-Encoding"] = encoding;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : tendersCache[encoding || "raw"]);
}

// Server-rendered HTML or XML (tender pages, sitemap), compressed per request
function sendRendered(req, res, status, body, type, maxAge = 900) {
  const accept = String(req.headers["accept-encoding"] || "");
  const encoding = /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : null;
  const raw = Buffer.from(body);
  const out = encoding === "br" ? brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } }) : encoding === "gzip" ? gzipSync(raw, { level: 6 }) : raw;
  const headers = { "Content-Type": type, "Cache-Control": `public, max-age=${maxAge}`, Vary: "Accept-Encoding", ...SECURITY_HEADERS };
  if (encoding) headers["Content-Encoding"] = encoding;
  res.writeHead(status, headers);
  res.end(req.method === "HEAD" ? undefined : out);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function serveStart(req, res, token) {
  const intake = await loadIntake(token);
  if (!intake) { res.writeHead(302, { Location: "/" }).end(); return; }
  const page = await readFile(join(ROOT, "start.html"), "utf8");
  // Escape "<" so research text can never close the script tag
  const json = JSON.stringify(intake).replace(/</g, "\\u003c");
  const body = page.replace('<script id="intake-data" type="application/json">{}</script>', `<script id="intake-data" type="application/json">${json}</script>`);
  res.writeHead(200, { "Content-Type": TYPES[".html"], ...PRIVATE_HEADERS, ...SECURITY_HEADERS });
  res.end(req.method === "HEAD" ? undefined : body);
}

async function handleIntake(req, res) {
  const reply = (status, body) => res.writeHead(status, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify(body));
  const raw = await readBody(req, 60_000);
  if (raw === null) return reply(413, { ok: false });
  let data;
  try { data = JSON.parse(raw); } catch { return reply(400, { ok: false }); }
  const intake = await loadIntake(String(data.token || ""));
  if (!intake) return reply(404, { ok: false });
  // Bots fill the hidden field; pretend success so they move on
  if (String(data.company_url_2 || "").trim()) return reply(200, { ok: true });
  const answers = Object.fromEntries(INTAKE_FIELDS.map((key) => [key, String(data[key] || "").slice(0, 5000)]));
  if (!answers.contact_name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(answers.contact_email)) return reply(400, { ok: false });
  const lead = { ...answers, prospect: intake.company, board_id: intake.board_id, token: intake.token, source: "xbids.247labs.com intake link", received_at: new Date().toISOString() };
  console.log("intake", JSON.stringify(lead));
  if (!process.env.FORM_WEBHOOK_URL) return reply(503, { ok: false });
  const forwarded = await fetch(process.env.FORM_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ _subject: `Free proposal intake: ${intake.company}`, _replyto: answers.contact_email, ...lead }),
  }).catch(() => null);
  if (!forwarded?.ok) return reply(502, { ok: false });
  reply(200, { ok: true });
}

// Client portals: /portal/<slug> is a password-protected bid board.
// portal/<slug>.auth.json holds {code: "12345678", hash: "scrypt$<salt hex>$<key hex>"}; portal/<slug>.board.json holds the board.
// /login takes the 8-digit company code and returns that client's portal address; the password is still asked there.
// Create a client with: node scripts/new-portal.mjs "Company Name"
// Neither file is reachable through resolve(), so the board only leaves the server through the authed API.
const SLUG = /^[a-z0-9-]{3,40}$/;
const SESSION_DAYS = 14;
const failures = new Map(); // ip -> {count, until}

async function loadPortal(slug) {
  if (!SLUG.test(slug)) return null;
  const [auth, board] = await Promise.all(["auth", "board"].map((kind) => readFile(join(ROOT, "portal", `${slug}.${kind}.json`), "utf8").catch(() => null)));
  return auth && board ? { auth: JSON.parse(auth), board: JSON.parse(board) } : null;
}

// The session key derives from the password hash, so changing the password signs everyone out
const sessionKey = (slug, hash) => createHash("sha256").update(`${slug}|${hash}|${process.env.PORTAL_SECRET || ""}`).digest();
const sign = (slug, hash, exp) => createHmac("sha256", sessionKey(slug, hash)).update(`${slug}.${exp}`).digest("hex");
const cookieName = (slug) => `pv_portal_${slug.replace(/-/g, "_")}`;

function checkPassword(password, stored) {
  const [scheme, saltHex, keyHex] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const key = Buffer.from(keyHex, "hex");
  const test = scryptSync(String(password).slice(0, 200), Buffer.from(saltHex, "hex"), key.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(test, key);
}

function hasSession(req, slug, hash) {
  const cookies = Object.fromEntries(String(req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p.length === 2));
  const [exp, mac] = String(cookies[cookieName(slug)] || "").split(".");
  if (!exp || !mac || Number(exp) < Date.now()) return false;
  const expected = Buffer.from(sign(slug, hash, exp));
  const given = Buffer.from(mac);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function handlePortal(req, res, url) {
  const json = (status, body, extra = {}) => res.writeHead(status, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS, ...extra }).end(JSON.stringify(body));
  const page = url.pathname.match(/^\/portal\/([^/]+)\/?$/);
  const api = url.pathname.match(/^\/api\/portal\/([^/]+)\/(login|logout|board|request)$/);
  const slug = (page || api)[1];
  const portal = await loadPortal(slug);

  if (page) {
    if (!portal || (req.method !== "GET" && req.method !== "HEAD")) { res.writeHead(302, { Location: "/" }).end(); return; }
    const body = (await readFile(join(ROOT, "portal.html"), "utf8")).replace(/__SLUG__/g, slug).replace(/__CLIENT__/g, portal.board.client.replace(/[<>&"]/g, ""));
    res.writeHead(200, { "Content-Type": TYPES[".html"], ...PRIVATE_HEADERS, ...SECURITY_HEADERS });
    res.end(req.method === "HEAD" ? undefined : body);
    return;
  }
  if (!portal) return json(404, { ok: false });
  const action = api[2];
  const secure = (req.headers["x-forwarded-proto"] || "").includes("https") ? "; Secure" : "";

  if (action === "board") {
    if (req.method !== "GET") return json(405, { ok: false });
    if (!hasSession(req, slug, portal.auth.hash)) return json(401, { ok: false });
    return json(200, { ok: true, board: portal.board });
  }
  if (req.method !== "POST") return json(405, { ok: false });

  if (action === "logout") return json(200, { ok: true }, { "Set-Cookie": `${cookieName(slug)}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${secure}` });

  if (action === "login") {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "";
    const f = failures.get(ip);
    // Second counter per board: the caller controls X-Forwarded-For, so the per-address limit alone can be dodged
    const boardKey = `board:${slug}`;
    const bf = failures.get(boardKey);
    const boardLimit = slug === PREVIEW_SLUG ? Infinity : 20;
    if ((f && f.count >= 8 && f.until > Date.now()) || (bf && bf.count >= boardLimit && bf.until > Date.now())) return json(429, { ok: false, error: "Too many attempts. Try again in 15 minutes." });
    const raw = await readBody(req, 2_000);
    let password = "";
    try { password = JSON.parse(raw || "{}").password || ""; } catch {}
    if (!checkPassword(password, portal.auth.hash)) {
      const next = f && f.until > Date.now() ? f.count + 1 : 1;
      failures.set(ip, { count: next, until: Date.now() + 15 * 60_000 });
      failures.set(boardKey, { count: bf && bf.until > Date.now() ? bf.count + 1 : 1, until: Date.now() + 15 * 60_000 });
      return json(401, { ok: false, error: "That password didn't work." });
    }
    failures.delete(ip);
    const exp = Date.now() + SESSION_DAYS * 86_400_000;
    const cookie = `${cookieName(slug)}=${exp}.${sign(slug, portal.auth.hash, exp)}; Path=/; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; SameSite=Strict${secure}`;
    return json(200, { ok: true }, { "Set-Cookie": cookie });
  }

  // request: the client asks us to bid, pass or adds a note on a card; forwarded to the team inbox
  if (!hasSession(req, slug, portal.auth.hash)) return json(401, { ok: false });
  let data;
  try { data = JSON.parse((await readBody(req, 10_000)) || "{}"); } catch { return json(400, { ok: false }); }
  const card = portal.board.cards.find((c) => c.id === data.card);
  const kind = ["bid", "pass", "note"].includes(data.kind) ? data.kind : null;
  if (!card || !kind) return json(400, { ok: false });
  const label = { bid: "wants to bid", pass: "is passing on", note: "left a note on" }[kind];
  const message = { client: portal.board.client, card: card.id, tender: `${card.title} (${card.ref})`, buyer: card.buyer, closes: card.closesLabel, kind, note: String(data.note || "").slice(0, 3000), received_at: new Date().toISOString() };
  console.log("portal", JSON.stringify(message));
  if (!process.env.FORM_WEBHOOK_URL) return json(503, { ok: false });
  const forwarded = await fetch(process.env.FORM_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ _subject: `Portal: ${portal.board.client} ${label} ${card.title}`, ...message }),
  }).catch(() => null);
  if (!forwarded?.ok) return json(502, { ok: false });
  json(200, { ok: true });
}

// POST /api/portal-code {code}: 8-digit company code -> {portal: "/portal/<slug>"}
const codeFailures = new Map(); // ip -> {count, until}
async function handlePortalCode(req, res) {
  const json = (status, body) => res.writeHead(status, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify(body));
  const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "";
  const f = codeFailures.get(ip);
  if (f && f.count >= 10 && f.until > Date.now()) return json(429, { ok: false, error: "Too many attempts. Try again in 15 minutes." });
  let code = "";
  try { code = String(JSON.parse((await readBody(req, 1_000)) || "{}").code || ""); } catch {}
  if (!/^\d{8}$/.test(code)) return json(400, { ok: false, error: "Company codes are 8 digits." });
  const files = (await readdir(join(ROOT, "portal")).catch(() => [])).filter((n) => n.endsWith(".auth.json"));
  for (const name of files) {
    const auth = JSON.parse(await readFile(join(ROOT, "portal", name), "utf8").catch(() => "{}"));
    const given = Buffer.from(code), stored = Buffer.from(String(auth.code || ""));
    if (stored.length === given.length && timingSafeEqual(stored, given)) {
      codeFailures.delete(ip);
      return json(200, { ok: true, portal: `/portal/${name.slice(0, -".auth.json".length)}` });
    }
  }
  const next = f && f.until > Date.now() ? f.count + 1 : 1;
  codeFailures.set(ip, { count: next, until: Date.now() + 15 * 60_000 });
  return json(404, { ok: false, error: "We don't recognise that code. Check your welcome email, or email bids@247labs.com." });
}

// Public preview: /preview?co=Acme shows the demo board under the visitor's company name. No login, no real data.
const PREVIEW_SLUG = "northwind-facilities-demo";
const cleanCo = (s) => String(s || "").replace(/[^\p{L}\p{N} &.,'()-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
// New matches = real open tenders in the visitor's industry (soonest first, at least 3 days left).
// Later lanes stay labelled samples, retitled to the visitor's trade.
const closesFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const closesLabel = (iso) => {
  const p = Object.fromEntries(closesFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.month} ${p.day}, ${p.hour}:${p.minute} ${String(p.dayPeriod || "").replace(/\./g, "").toLowerCase()} ET`;
};
// picks: tenders named in an outreach email (?t=a,b,c: full slugs or their 6-character code), so the board shows exactly those; still-open ones only.
async function industryBoard(board, co, ind, picks = []) {
  await placeTenders();
  const { tenders } = await openTenders();
  const soon = Date.now() + 3 * 86_400_000;
  const now = Date.now();
  const picked = picks.map((s) => tenders.find((t) => t.slug === s || (/^[0-9a-f]{6}$/.test(s) && t.slug.endsWith(`-${s}`)))).filter((t) => t && Date.parse(t.closes) > now);
  const live = picked.length ? picked.slice(0, 8) : tenders.filter((t) => t.category === ind && Date.parse(t.closes) > soon).sort((a, b) => Date.parse(a.closes) - Date.parse(b.closes)).slice(0, 5);
  const real = live.map((t, i) => ({
    id: `live${i}`, lane: "scouted", live: true, top: i === 0,
    title: t.title, buyer: [t.buyer, t.region || (t.country === "CA" ? "Canada" : "")].filter(Boolean).join(", "), ref: t.ref || t.source,
    closes: t.closes, closesLabel: closesLabel(t.closes),
    type: `Open now on ${t.source}`, summary: `A real, open ${ind.toLowerCase()} tender from ${t.source}.`,
    brief: { buying: t.title, fit: [`In ${co}'s industry: ${ind}`], watch: ["We read the full documents before scoring it for you"], need: [] },
    url: t.url, ownerName: "Scout", owner: "scout", next: "Scout found it. Quinn scores it next.",
  }));
  const titles = SAMPLES[ind] || [];
  let n = 0;
  const samples = board.cards.filter((c) => c.lane !== "scouted").map((c) => ({ ...c, title: titles[n++] || c.title }));
  const total = tenders.filter((t) => t.category === ind).length;
  return {
    ...board, industry: ind, cards: [...real, ...samples],
    scanNote: `${total} ${ind} tenders are open right now. New matches shows real ones; the other lanes are samples of how ${/s$/i.test(co) ? `${co}'` : `${co}'s`} bids would move.`,
  };
}

async function handlePreview(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  const portal = await loadPortal(PREVIEW_SLUG);
  if (!portal) { res.writeHead(302, { Location: "/" }).end(); return; }
  const co = cleanCo(url.searchParams.get("co")) || "Your company";
  if (url.pathname === "/api/industry") {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "";
    const want = url.searchParams.get("ind");
    if (want) {
      const { tenders } = await openTenders();
      const count = INDUSTRIES.includes(want) ? tenders.filter((t) => t.category === want).length : 0;
      res.writeHead(200, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify({ ok: true, count }));
      return;
    }
    const r = await guessIndustry(url.searchParams.get("co"), ip);
    res.writeHead(200, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify({ ok: true, ...r, industries: INDUSTRIES }));
    return;
  }
  if (url.pathname === "/api/preview/board") {
    let ind = INDUSTRIES.includes(url.searchParams.get("ind")) ? url.searchParams.get("ind") : null;
    if (!ind) ind = (await guessIndustry(co, req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "").catch(() => null))?.industry || null;
    let board = { ...portal.board, client: co, scanNote: `A preview with sample tenders. Your real board fills with live tenders matched to ${co}, scored, written and tracked here.` };
    const picks = String(url.searchParams.get("t") || "").split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9-]{3,120}$/.test(x)).slice(0, 8);
    if (ind) board = await industryBoard(board, co, ind, picks);
    res.writeHead(200, { "Content-Type": "application/json", ...PRIVATE_HEADERS, ...SECURITY_HEADERS }).end(JSON.stringify({ ok: true, board }));
    return;
  }
  const body = (await readFile(join(ROOT, "portal.html"), "utf8")).replace(/__SLUG__/g, "preview").replace(/__CLIENT__/g, co.replace(/[<>&"]/g, ""));
  res.writeHead(200, { "Content-Type": TYPES[".html"], ...PRIVATE_HEADERS, ...SECURITY_HEADERS });
  res.end(req.method === "HEAD" ? undefined : body);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/preview" || url.pathname === "/api/preview/board" || url.pathname === "/api/industry") { await handlePreview(req, res, url); return; }

    if (/^\/(api\/)?portal\//.test(url.pathname)) { await handlePortal(req, res, url); return; }

    if (url.pathname === "/api/chat") {
      if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
      await handleChat(req, res);
      return;
    }
    if (url.pathname === "/api/fit-report") {
      if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
      await handleFitReport(req, res);
      return;
    }
    if (url.pathname === "/api/portal-code") {
      if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
      await handlePortalCode(req, res);
      return;
    }
    if (url.pathname === "/api/intake") {
      if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
      await handleIntake(req, res);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }

    if (url.pathname === "/api/tenders") { await serveTenders(req, res); return; }
    if (url.pathname === "/tenders" || url.pathname.startsWith("/tenders/") || url.pathname === "/sitemap.xml") await placeTenders();
    if (url.pathname === "/tenders" || url.pathname === "/tenders/") { sendRendered(req, res, 200, await renderIndex(ROOT), TYPES[".html"]); return; }
    if (url.pathname.startsWith("/tenders/")) {
      const page = await renderTenderPath(ROOT, url.pathname);
      if (page) sendRendered(req, res, 200, page, TYPES[".html"]);
      else sendRendered(req, res, 404, await renderGone(ROOT, url.pathname), TYPES[".html"], 300);
      return;
    }
    if (url.pathname === "/sitemap.xml") { sendRendered(req, res, 200, await renderSitemap(ROOT), TYPES[".xml"], 3600); return; }
    const start = url.pathname.match(/^\/start\/([^/]+)\/?$/);
    if (start) { await serveStart(req, res, start[1]); return; }

    const target = resolve(url.pathname);
    if (target?.redirect) {
      res.writeHead(301, { Location: target.redirect + url.search + url.hash, ...SECURITY_HEADERS }).end();
      return;
    }
    if (target?.file && (await stat(join(ROOT, target.file)).catch(() => null))?.isFile()) {
      await serveFile(req, res, target.file, url.searchParams);
      return;
    }
    res.writeHead(302, { Location: "/" }).end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
}).listen(PORT, "0.0.0.0", () => {
  console.log(`xBid on port ${PORT}`);
  startTenders();
});
