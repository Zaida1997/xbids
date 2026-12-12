"""Builds the static site: wraps each pages/*.html body in the shared layout.

Each page file starts with a front-matter block:
    ---
    title: Page title (keep under ~60 characters for search results)
    description: Meta description (~150 characters)
    nav: pricing            (which nav item is current; optional)
    ---
Run: python3 build.py   (writes <name>.html, assets/styles.min.css, robots.txt and sitemap.xml)
"""

import hashlib
import html
import json
import re
from urllib.parse import quote
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent
SITE = "https://xbids.247labs.com"
EMAIL = "bids@247labs.com"

AI_Q = quote(f"What is xBid ({SITE}), the outsourced government bid writing service by 247 Labs, and how does it compare with RFP software like Loopio or Responsive?")

NAV = [
    ("tenders", "Tenders", "/tenders"),
    ("how-it-works", "How it works", "/how-it-works"),
    ("team", "Team", "/team"),
    ("pricing", "Pricing", "/pricing"),
    ("about", "About", "/about"),
    ("faq", "FAQ", "/faq"),
    ("your-portal", "See it work", "/your-portal"),
]

FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Roboto+Mono:wght@400;500;600&display=swap"

HEAD = """<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="canonical" href="{url}">
<meta name="robots" content="{robots}">
<meta name="theme-color" content="#000000">
<meta property="og:site_name" content="xBid">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{description}">
<meta property="og:url" content="{url}">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_CA">
<meta property="og:image" content="{site}/assets/og.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{description}">
<meta name="twitter:image" content="{site}/assets/og.png?v=2">
<link rel="icon" href="/assets/logo-68.png?v=4" type="image/png">
<link rel="apple-touch-icon" href="/assets/logo.png?v=4">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="{fonts}" onload="this.onload=null;this.rel='stylesheet'">
<noscript><link rel="stylesheet" href="{fonts}"></noscript>
<link rel="stylesheet" href="/assets/styles.min.css?v={css_v}">
<script>document.documentElement.classList.add("js")</script>
{schema}
</head>
<body class="{body_class}">
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="/">
      <img src="/assets/logo-96.png?v=4" alt="" width="48" height="48">
      <span class="brand-name">xBid<small>by 247 Labs</small></span>
    </a>
    <button class="nav-toggle" aria-expanded="false" aria-controls="site-nav">Menu</button>
    <nav class="nav" id="site-nav" aria-label="Main">
{nav}
      <a class="btn btn-small btn-ghost nav-login" href="/login">Log in</a>
      <a class="btn btn-small" href="/fit-report">Free fit report</a>
    </nav>
  </div>
</header>
<main id="main">
"""

MOBILE_CTA = """<div class="mobile-cta" aria-hidden="true">
  <span>Free list of tenders that fit you</span>
  <a class="btn" href="/fit-report" tabindex="-1">Get it free</a>
</div>
"""

FOOT = """</main>
<footer class="site-footer">
  <div class="wrap">
    <div>
      <a class="brand" href="/">
        <img src="/assets/logo-96.png?v=4" alt="" width="48" height="48" loading="lazy">
        <span class="brand-name">xBid<small>by 247 Labs</small></span>
      </a>
      <p style="margin-top:14px;max-width:34ch;color:var(--ink-soft)">Who companies hire to answer RFPs and win public contracts in Canada and the US. Toronto, Ontario.</p>
    </div>
    <div>
      <p class="footer-heading">Service</p>
      <ul>
        <li><a href="/how-it-works">How it works</a></li>
        <li><a href="/your-portal">Your portal</a></li>
        <li><a href="/team">Meet your team</a></li>
        <li><a href="/login">Client log in</a></li>
        <li><a href="/pricing">Pricing</a></li>
        <li><a href="/tenders">Open tenders</a></li>
        <li><a href="/fit-report">Free fit report</a></li>
        <li><a href="/faq">FAQ</a></li>
      </ul>
    </div>
    <div>
      <p class="footer-heading">Guides</p>
      <ul>
        <li><a href="/rfp-writing-services-ontario">RFP writing in Ontario</a></li>
        <li><a href="/government-proposal-writer-canada">Government proposal writer</a></li>
        <li><a href="/canadabuys-tenders">Bidding on CanadaBuys</a></li>
        <li><a href="/municipal-tenders">Bidding on municipal tenders</a></li>
      </ul>
    </div>
    <div>
      <p class="footer-heading">Company</p>
      <ul>
        <li><a href="/about">About</a></li>
        <li><a href="mailto:{email}">{email}</a></li>
        <li><a href="/terms">Service terms</a></li>
        <li><a href="/privacy">Privacy</a></li>
      </ul>
    </div>
    <div class="ask-ai">
      <span>Ask an AI about xBid:</span>
      <a href="https://chatgpt.com/?q={ai_q}" target="_blank" rel="noopener">ChatGPT</a>
      <a href="https://www.google.com/search?udm=50&q={ai_q}" target="_blank" rel="noopener">Google AI Mode</a>
      <a href="https://www.perplexity.ai/search?q={ai_q}" target="_blank" rel="noopener">Perplexity</a>
    </div>
    <p class="footer-legal">&copy; 2026 247 Labs Inc. xBid prepares bid responses for its clients. Each client reviews, approves and submits its own bids from its own portal accounts.</p>
  </div>
</footer>
<script src="/assets/main.js?v={js_v}" defer></script>
</body>
</html>
"""

# Search engines read this as the business behind every page
ORGANIZATION = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "name": "xBid",
    "legalName": "247 Labs Inc.",
    "url": SITE,
    "logo": f"{SITE}/assets/logo.png?v=4",
    "image": f"{SITE}/assets/og.png?v=2",
    "email": EMAIL,
    "description": "Outsourced bid desk for public contracts in Canada and the US: RFP sourcing, fit scoring, proposal writing and ready-to-submit bid packages.",
    "address": {"@type": "PostalAddress", "addressLocality": "Toronto", "addressRegion": "ON", "addressCountry": "CA"},
    "areaServed": [{"@type": "Country", "name": "Canada"}, {"@type": "Country", "name": "United States"}],
    "priceRange": "$1,000–$11,000 per month",
}


def parse(text):
    _, meta, body = text.split("---", 2)
    fields = {}
    for line in meta.strip().splitlines():
        key, _, value = line.partition(":")
        fields[key.strip()] = value.strip()
    return fields, body.strip() + "\n"


def nav_html(current):
    links = []
    for key, label, href in NAV:
        attr = ' aria-current="page"' if key == current else ""
        links.append(f'      <a href="{href}"{attr}>{label}</a>')
    return "\n".join(links)


def short_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()[:10]


def minify_css(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\s+", " ", css)
    css = re.sub(r"\s*([{};,>])\s*", r"\1", css)
    return css.replace(";}", "}").strip()


def faq_schema(body):
    pairs = re.findall(r"<summary>(.*?)</summary><p>(.*?)</p>", body)
    strip = lambda s: html.unescape(re.sub(r"<[^>]+>", "", s))
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": strip(q), "acceptedAnswer": {"@type": "Answer", "text": strip(a)}}
            for q, a in pairs
        ],
    }


def json_ld(data):
    return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "</script>"


def main():
    assets = ROOT / "assets"
    (assets / "styles.min.css").write_text(minify_css((assets / "styles.css").read_text()))
    css_v, js_v = short_hash(assets / "styles.min.css"), short_hash(assets / "main.js")

    urls = []
    for page in sorted((ROOT / "pages").glob("*.html")):
        fields, body = parse(page.read_text())
        for js in ("demo.js", "start.js", "tenders.js", "login.js"):
            body = body.replace(f'/assets/{js}"', f'/assets/{js}?v={short_hash(assets / js)}"')
        path = "/" if page.stem == "index" else f"/{page.stem}"
        url = SITE + ("" if path == "/" else path)
        schema = [ORGANIZATION] if page.stem == "index" else []
        if "<summary>" in body:
            schema.append(faq_schema(body))
        private = fields.get("noindex") == "yes"
        cta = "" if page.stem == "fit-report" or private else MOBILE_CTA
        body_class = f"page-{page.stem}" + (" has-mobile-cta" if cta else "")
        out = HEAD.format(
            title=fields["title"],
            description=fields["description"],
            url=url if path != "/" else SITE + "/",
            site=SITE,
            fonts=FONTS,
            css_v=css_v,
            schema="\n".join(json_ld(s) for s in schema),
            nav=nav_html(fields.get("nav", "")),
            body_class=body_class,
            robots="noindex, nofollow" if private else "index, follow",
        ) + body + cta + FOOT.format(email=EMAIL, js_v=js_v, ai_q=AI_Q)
        (ROOT / page.name).write_text(out)
        if private:
            print("built", page.name, "(private, not in sitemap)")
            continue
        if fields.get("sitemap") == "no":
            print("built", page.name, "(template, not in sitemap)")
            continue
        urls.append((url if path != "/" else SITE + "/", "1.0" if path == "/" else "0.5" if page.stem in ("terms", "privacy") else "0.8"))
        print("built", page.name)

    today = date.today().isoformat()
    entries = "".join(f"<url><loc>{u}</loc><lastmod>{today}</lastmod><priority>{p}</priority></url>" for u, p in urls)
    (ROOT / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{entries}</urlset>\n')
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /start/\n\nSitemap: {SITE}/sitemap.xml\n")
    print("built styles.min.css, sitemap.xml, robots.txt")


if __name__ == "__main__":
    main()
