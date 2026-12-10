# xBids website (by 247 Labs)

The 247 Labs bid desk site.
X-style theme: white and black, #1d9bf0 accent (red #f4212e kept for "skip"), Inter + Roboto Mono, pill buttons.

## Run locally

    node server.js            # http://localhost:3000 (set PORT to change)


## Edit

- Page content: `pages/*.html`. Styles: `assets/styles.css` (theme tokens in `:root`, X overrides at the end).
- Shared header, footer, site URL and contact email: top of `build.py` (`SITE`, `EMAIL`).
- Rebuild after any edit: `python3 build.py` (writes the root `*.html`, `styles.min.css`, sitemap, robots).
- `portal.html` (client bid portal) is standalone and not built; edit it directly.
- Logo: `assets/logo.png`, `logo-96.png`, `logo-68.png`. Share image: `assets/og.png` (1200x630).

## Placeholders to confirm before launch

- Domain `xbids.247labs.com` (`SITE` in `build.py`, plus `tenders.js` user-agent and `functions/api/fit-report.js`).
- Contact email `bids@247labs.com` (every page, `assets/main.js`, `assets/start.js`).

## Fit report form

- Posts to `functions/api/fit-report.js` (Cloudflare Pages Function) or `server.js` when self-hosted.
  Set `FORM_WEBHOOK_URL` to forward requests (a CRM, Zapier or Make).
- Protected by Cloudflare Turnstile. Add a Turnstile widget for the xBids domain, put its **site key**
  in `pages/fit-report.html` (replacing the test key `1x00000000000000000000AA`) and rebuild, then set
  the **secret key** as `TURNSTILE_SECRET_KEY`. Without the secret the endpoint refuses every request.
  If the endpoint fails, the form falls back to the contact email.

## Going live (Cloudflare Pages, free)

1. Create a Cloudflare Pages project and upload this folder (or connect a Git repo). No build command; output directory is the root.
2. Add the xBids domain as a custom domain on the project and point its DNS record at Cloudflare.

## Tender pages for search engines

`seo.js` renders the live feed as plain HTML on the server, so Google can index it:

- `/tenders`: the first 60 listings, live counts and browse links are in the HTML; the search still runs in the browser.
- `/tenders/<slug>`: one page per open tender (title, buyer, place, closing date, reference, source, link to the official notice). Closed or unknown tenders return a 404 page marked noindex.
- `/tenders/in/<province-or-state>` and `/tenders/trade/<trade>[/in/<place>]`: landing pages built from the same feed.
- `/sitemap.xml`: the static pages plus every page above with 3 or more open tenders, rebuilt from the feed.

Only facts from the public feeds are shown, never a portal's own description text. Page layout comes from `pages/tender-shell.html` (built by `build.py`, not served on its own).

After launch, add the site to Google Search Console and submit `/sitemap.xml`. Set `SITE` in `build.py` to the real domain first.

## Client log in and bid boards

The **Log in** button opens `/login`. A client enters their 8-digit company code, is sent to their own board at `/portal/<slug>`, and signs in there with their password (sessions last 14 days). Wrong codes and passwords are rate-limited.

Add a client:

```bash
node scripts/new-portal.mjs "Company Name"
```

It prints the company code and a generated password to send the client, and writes `portal/<slug>.auth.json` and `portal/<slug>.board.json`. Put cards on the board by editing the board file (lanes: New matches, In progress, Your review, Submitted, Results), then restart the server. Client files are git-ignored. On Replit, run the script in the Shell, since those files never come from GitHub.

Demo board: code `1020 3040`, password `demo` (made-up tenders, safe to show).

## Going live checklist

- **SITE_URL**: set it in the host's secrets to the live address (for example `https://xbids.ca`). Every canonical link, the sitemap and robots.txt switch to it automatically.
- **FORM_WEBHOOK_URL**: set it to a GoHighLevel inbound webhook (or Zapier or Make) so fit report requests land as leads. Requests are also saved to `leads/fit-reports.jsonl` and printed in the server log, so none are lost before it's set. On hosts that wipe files on redeploy, the webhook is the only lasting copy.
- After launch, add the site to Google Search Console and submit `/sitemap.xml`.

## Industry checker (home page)

Typing a company name on the home page guesses its industry and the "View portal" preview fills New matches with real open tenders in that industry.
- Name keywords are checked first (free).
- If `SCRAPERAPI_KEY` (or `SERPER_API_KEY`) is set in Replit Secrets, names with no industry words get one Google search (cached a day, 15 lookups per visitor per hour). ScraperAPI's Google search uses about 25 credits a lookup, so 5,000 free credits is roughly 200 lookups a month.
- Without the key it still works: visitors pick their industry from the chips.

