# Running xBids on Replit

The site runs on Node.js 18 or newer and has no npm dependencies.

- Replit run workflow: `PORT=5000 npm start`
- Local run: `npm start` (serves on port 3000 unless `PORT` is set)
- Rebuild generated HTML after editing source pages: `npm run build`

The fit-report form needs `TURNSTILE_SECRET_KEY` and `FORM_WEBHOOK_URL` to accept and deliver submissions. The website itself runs without these settings.
