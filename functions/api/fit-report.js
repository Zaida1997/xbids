// Cloudflare Pages Function: receives fit report requests from /fit-report.
// Set in the Pages project settings:
//   TURNSTILE_SECRET_KEY  Cloudflare Turnstile secret (required; requests without a valid token are rejected)
//   FORM_WEBHOOK_URL      where to forward each request (for example a CRM, Zapier, or Make)

const REQUIRED = ["name", "email", "company", "industry"];
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function onRequestPost({ request, env }) {
  let data;
  try {
    data = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request body" }, 400);
  }

  const token = data["cf-turnstile-response"];
  delete data["cf-turnstile-response"];
  if (!env.TURNSTILE_SECRET_KEY) return json({ ok: false, error: "Captcha not configured" }, 500);
  if (!token) return json({ ok: false, error: "Security check missing" }, 403);

  const check = await fetch(SITEVERIFY, {
    method: "POST",
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET_KEY,
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") || "",
    }),
  }).then((res) => res.json()).catch(() => ({ success: false }));
  if (!check.success) return json({ ok: false, error: "Security check failed" }, 403);

  const missing = REQUIRED.filter((key) => !String(data[key] || "").trim());
  if (missing.length) return json({ ok: false, error: `Missing: ${missing.join(", ")}` }, 400);

  const lead = {
    ...data,
    source: "xbids.247labs.com fit report",
    received_at: new Date().toISOString(),
  };

  // Without a delivery target the lead would be lost, so fail and let the page offer the email fallback
  console.log("fit-report", JSON.stringify(lead));
  if (!env.FORM_WEBHOOK_URL) return json({ ok: false, error: "Form delivery not configured" }, 503);

  // _subject and _replyto are read by Formspree; other webhooks ignore them
  const res = await fetch(env.FORM_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ _subject: `Fit report request: ${lead.company}`, _replyto: lead.email, ...lead }),
  });
  if (!res.ok) return json({ ok: false, error: "Forwarding failed" }, 502);

  return json({ ok: true });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
