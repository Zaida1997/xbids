// Industry checker for the home page preview: company name -> one of the tender feed's categories.
// 1. Keyword guess from the name (free, instant).
// 2. If the name says nothing, one Google search, classified the same way: ScraperAPI (SCRAPERAPI_KEY) or serper.dev (SERPER_API_KEY).
// Results are cached for a day and lookups are rate-limited per visitor, so a busy day costs a few hundred searches at most.

export const INDUSTRIES = [
  "Construction", "Engineering & Architecture", "IT & Software", "Consulting & Professional",
  "Facility Maintenance & HVAC", "Cleaning & Janitorial", "Landscaping & Snow", "Environmental",
  "Security", "Goods & Equipment", "Other Services",
];

const WORDS = {
  "Construction": ["construction", "constructors", "contracting", "contractor", "contractors", "builders", "building", "paving", "asphalt", "concrete", "excavation", "excavating", "roofing", "renovation", "renovations", "general contractor", "civil", "infrastructure", "demolition", "masonry", "drywall", "framing", "plumbing", "electrical", "electric", "mechanical contractor", "road", "bridges", "sewer", "watermain"],
  "Engineering & Architecture": ["engineering", "engineers", "engineer", "architect", "architects", "architecture", "design-build", "surveying", "surveyors", "geotechnical", "structural", "planning", "urban design"],
  "IT & Software": ["software", "tech", "technologies", "technology", "digital", "it services", "cloud", "cyber", "cybersecurity", "data", "web", "app", "apps", "saas", "systems", "computing", "ai", "analytics", "development", "labs", "networks", "telecom"],
  "Consulting & Professional": ["consulting", "consultants", "consultancy", "advisory", "advisors", "partners", "group", "management", "strategy", "accounting", "legal", "law", "lawyers", "audit", "hr", "staffing", "recruitment", "training", "communications", "marketing", "research", "translation"],
  "Facility Maintenance & HVAC": ["hvac", "heating", "cooling", "air conditioning", "refrigeration", "facilities", "facility", "maintenance", "property services", "boiler", "mechanical", "elevator", "fire protection", "sprinkler"],
  "Cleaning & Janitorial": ["cleaning", "cleaners", "janitorial", "custodial", "maid", "sanitation", "window cleaning", "pressure washing"],
  "Landscaping & Snow": ["landscaping", "landscape", "lawn", "snow", "tree", "arborist", "gardening", "grounds", "turf", "irrigation", "horticulture"],
  "Environmental": ["environmental", "enviro", "waste", "recycling", "remediation", "water treatment", "wastewater", "ecology", "ecological", "sustainability", "energy", "solar", "climate", "hazardous"],
  "Security": ["security", "guard", "guards", "protection services", "alarm", "surveillance", "cctv", "patrol", "investigations", "locksmith"],
  "Goods & Equipment": ["supply", "supplies", "equipment", "distribution", "distributors", "wholesale", "manufacturing", "manufacturer", "industrial", "trading", "imports", "furniture", "uniforms", "vehicles", "fleet", "printing"],
  "Other Services": ["services", "solutions", "logistics", "transport", "transportation", "courier", "moving", "catering", "food", "events", "health", "medical", "dental", "care", "education", "media", "photography", "video"],
};
const ESC = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATTERNS = Object.entries(WORDS).map(([cat, words]) => [cat, words.map((w) => new RegExp(`\\b${ESC(w)}\\b`, "gi"))]);

// Score every category on a piece of text; weight multiplies each hit
function score(text, weight, into) {
  for (const [cat, res] of PATTERNS) for (const re of res) {
    const hits = (text.match(re) || []).length;
    if (hits) into[cat] = (into[cat] || 0) + hits * weight * (cat === "Other Services" ? 0.5 : 1);
  }
  return into;
}
const best = (scores) => Object.entries(scores).sort((a, b) => b[1] - a[1])[0] || null;

const cache = new Map(); // lower-cased name -> {industry, source, at}
const hits = new Map(); // ip -> {count, until}
const DAY = 86_400_000;

async function searchSerper(name) {
  const key = process.env.SERPER_API_KEY;
  if (!key) return null;
  const r = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": key, "Content-Type": "application/json" },
    body: JSON.stringify({ q: `"${name}" company`, gl: "ca", num: 6 }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json().catch(() => null);
  if (!d) return null;
  const kg = d.knowledgeGraph || {};
  const scores = {};
  score(`${kg.type || ""} ${kg.description || ""}`, 3, scores);
  for (const o of (d.organic || []).slice(0, 6)) score(`${o.title || ""} ${o.snippet || ""}`, 1, scores);
  return best(scores);
}

// ScraperAPI's structured Google search: the business card's subtitle ("Construction company in Toronto") is the best signal
async function searchScraperApi(name) {
  const key = process.env.SCRAPERAPI_KEY;
  if (!key) return null;
  const qs = new URLSearchParams({ api_key: key, query: `"${name}" company`, country_code: "ca" });
  const r = await fetch(`https://api.scraperapi.com/structured/google/search?${qs}`, { signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json().catch(() => null);
  if (!d) return null;
  const kg = d.knowledge_graph || {};
  const scores = {};
  score(`${kg.title || ""} ${kg.subtitle || ""} ${kg.type || ""} ${kg.description || ""}`, 3, scores);
  for (const o of (d.organic_results || []).slice(0, 6)) score(`${o.title || ""} ${o.snippet || ""}`, 1, scores);
  return best(scores);
}

// Returns {industry, source: "name" | "search" | "none"}
export async function guessIndustry(name, ip) {
  const clean = String(name || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (clean.length < 2) return { industry: null, source: "none" };
  const k = clean.toLowerCase();
  const cached = cache.get(k);
  if (cached && Date.now() - cached.at < DAY) return { industry: cached.industry, source: cached.source };

  const fromName = best(score(clean, 3, {}));
  let result = { industry: null, source: "none" };
  if (fromName && fromName[0] !== "Other Services") result = { industry: fromName[0], source: "name" };
  else {
    const h = hits.get(ip);
    const limited = h && h.until > Date.now() && h.count >= 15;
    if (!limited) {
      hits.set(ip, h && h.until > Date.now() ? { ...h, count: h.count + 1 } : { count: 1, until: Date.now() + 3_600_000 });
      const found = (await searchScraperApi(clean)) || (await searchSerper(clean));
      if (found) result = { industry: found[0], source: "search" };
    }
    if (!result.industry && fromName) result = { industry: fromName[0], source: "name" };
  }
  if (cache.size > 5000) cache.clear();
  cache.set(k, { ...result, at: Date.now() });
  return result;
}

// Sample cards for the later lanes, so the preview reads like the visitor's trade
export const SAMPLES = {
  "Construction": ["Road resurfacing, 4.2 km arterial", "Community centre addition and renovation", "Sidewalk replacement program", "Fire hall construction"],
  "Engineering & Architecture": ["Bridge condition assessments, 18 structures", "Library expansion design services", "Stormwater master plan update", "Arena retrofit design"],
  "IT & Software": ["Customer portal and online payments", "Records management system replacement", "Website redesign and hosting", "Permit software implementation"],
  "Consulting & Professional": ["Service delivery review", "Strategic plan 2027 to 2031", "Organizational review, public works", "Asset management plan"],
  "Facility Maintenance & HVAC": ["HVAC preventive maintenance, 9 sites", "Boiler replacement, city hall", "Building automation upgrades", "Rooftop unit replacements"],
  "Cleaning & Janitorial": ["Custodial services, community centres", "Janitorial services, 14 facilities", "Window cleaning, hospital campus", "Transit station cleaning"],
  "Landscaping & Snow": ["Winter maintenance, municipal lots", "Grounds maintenance, 12 parks", "Tree planting program", "Sports field maintenance"],
  "Environmental": ["Phase II environmental site assessment", "Curbside waste collection", "Landfill monitoring services", "Climate action plan"],
  "Security": ["Security guard services, civic centre", "Access control upgrades", "Mobile patrol services", "CCTV system replacement"],
  "Goods & Equipment": ["Supply of road salt, 3 years", "Office furniture supply", "Supply of fleet vehicles", "Uniform supply and service"],
  "Other Services": ["Courier and mail services", "Event management services", "Printing services, 3 years", "Translation services roster"],
};
