// xBids: navigation, triage desk, plan finder, win fee calculator, fit report form.

const CONTACT_EMAIL = "bids@247labs.com";
const WIN_FEE_RATE = 0.01;
const WIN_FEE_CAP = 25000;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 0 });

// ---------- Mobile navigation ----------
const toggle = document.querySelector(".nav-toggle");
const nav = document.querySelector(".nav");
if (toggle && nav) {
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Close" : "Menu";
  });
}

// ---------- Scroll reveal ----------
const revealEls = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window && !reduceMotion) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        io.unobserve(entry.target);
      }
    });
  }, { rootMargin: "0px 0px -8% 0px" });
  revealEls.forEach((el, i) => {
    el.style.transitionDelay = `${(i % 4) * 70}ms`;
    io.observe(el);
  });
} else {
  revealEls.forEach((el) => el.classList.add("in"));
}

// Highlighter stroke under "skip"
document.querySelectorAll(".mark-draw").forEach((el) => {
  requestAnimationFrame(() => el.classList.add("drawn"));
});

// Align the report's margin notes with the rows they annotate
const report = document.querySelector(".report");
if (report) {
  const place = () => {
    const top = report.getBoundingClientRect().top;
    [["n1", "gap"], ["n2", "eval"]].forEach(([note, rowKey]) => {
      const row = report.querySelector(`[data-row="${rowKey}"]`);
      const el = report.querySelector(`.margin-note.${note}`);
      if (!row || !el) return;
      const r = row.getBoundingClientRect();
      report.style.setProperty(`--${note}-top`, `${r.top - top + r.height / 2 - el.offsetHeight / 2}px`);
    });
  };
  place();
  window.addEventListener("resize", place);
  document.fonts?.ready.then(place);
}

// ---------- Live triage desk (sample data) ----------
const TENDERS = [
  { src: "CanadaBuys", buyer: "Federal department", closes: 18, title: "Web application modernization and support services", score: 86, why: "Matches 3 recent projects · 70% technical weighting" },
  { src: "MERX", buyer: "Provincial agency", closes: 6, title: "Enterprise licence renewal and hardware refresh", score: 31, why: "Reseller authorization required · price-only award" },
  { src: "bids&tenders", buyer: "Ontario municipality", closes: 11, title: "Customer portal and online payments implementation", score: 78, why: "Budget published · no incumbent" },
  { src: "BidNet Direct", buyer: "US county", closes: 21, title: "Permitting and inspections software implementation", score: 72, why: "Remote delivery allowed · insurance to confirm" },
  { src: "BC Bid", buyer: "Health authority", closes: 9, title: "Clinical staffing and scheduling services", score: 24, why: "Staffing agency licence required · outside your services" },
  { src: "Bonfire", buyer: "University", closes: 15, title: "Student CRM implementation and integration", score: 81, why: "Two comparable CRM builds · integration-heavy scoring" },
  { src: "Alberta Purchasing", buyer: "Provincial ministry", closes: 13, title: "Application maintenance and support services", score: 74, why: "Support model matches yours · 3-year term" },
  { src: "SaskTenders", buyer: "Crown corporation", closes: 4, title: "Fleet telematics hardware supply", score: 18, why: "Hardware supply only · no services component" },
  { src: "CanadaBuys", buyer: "Federal agency", closes: 25, title: "Digital accessibility audit and remediation", score: 83, why: "WCAG work on file · bilingual reviewer available" },
  { src: "Biddingo", buyer: "School board", closes: 10, title: "Custodial services for 14 schools", score: 12, why: "Outside your services" },
];
const BID_AT = 60;

const desk = document.querySelector("#desk");
const feed = document.querySelector("#desk-feed");
if (desk && feed && !reduceMotion) {
  const counters = {
    scan: document.querySelector("#c-scan"),
    bid: document.querySelector("#c-bid"),
    skip: document.querySelector("#c-skip"),
  };
  const counts = { scan: 1512, bid: 0, skip: 0 };
  const MAX_ROWS = 4;
  let next = 0;
  let timer = null;
  let visible = true;

  const render = () => {
    counters.scan.textContent = money.format(counts.scan);
    counters.bid.textContent = counts.bid;
    counters.skip.textContent = counts.skip;
  };

  const row = (t) => {
    const li = document.createElement("li");
    li.className = "tender";
    if (t.score < BID_AT) li.style.setProperty("--tilt", "4deg");
    li.innerHTML = `
      <div class="tender-meta"><span></span><span></span><span class="closes"></span></div>
      <p class="tender-title"></p>
      <div class="meter"><div class="meter-track"><div class="meter-fill"></div></div><span class="meter-value">fit 0</span></div>
      <p class="tender-why"></p>
      <div class="stamp"></div>`;
    const meta = li.querySelectorAll(".tender-meta span");
    meta[0].textContent = t.src;
    meta[1].textContent = t.buyer;
    meta[2].textContent = `Closes in ${t.closes} days`;
    li.querySelector(".tender-title").textContent = t.title;
    li.querySelector(".tender-why").textContent = t.why;
    li.querySelector(".stamp").innerHTML = `${t.score >= BID_AT ? "BID" : "SKIP"}<small>fit ${t.score}</small>`;
    return li;
  };

  const score = (li, t) => {
    const fill = li.querySelector(".meter-fill");
    const value = li.querySelector(".meter-value");
    const verdict = t.score >= BID_AT ? "is-bid" : "is-skip";
    requestAnimationFrame(() => { fill.style.width = `${t.score}%`; });
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min((now - start) / 900, 1);
      value.textContent = `fit ${Math.round(t.score * (1 - Math.pow(1 - p, 3)))}`;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setTimeout(() => {
      li.classList.add(verdict, "stamped");
      counts[t.score >= BID_AT ? "bid" : "skip"] += 1;
      render();
    }, 1000);
  };

  const step = () => {
    const t = TENDERS[next % TENDERS.length];
    next += 1;
    counts.scan += 1 + Math.floor(Math.random() * 4);
    const li = row(t);
    li.classList.add("entering");
    feed.prepend(li);
    score(li, t);
    while (feed.children.length > MAX_ROWS + 1) feed.lastElementChild.remove();
    render();
  };

  const start = () => {
    if (timer || !visible || document.hidden) return;
    timer = setInterval(step, 2800);
  };
  const stop = () => { clearInterval(timer); timer = null; };

  // Swap the static sample for the live loop
  desk.classList.remove("static");
  feed.innerHTML = "";
  for (let i = 0; i < 3; i += 1) {
    const t = TENDERS[next++];
    const li = row(t);
    li.querySelector(".meter-fill").style.width = `${t.score}%`;
    li.querySelector(".meter-value").textContent = `fit ${t.score}`;
    li.classList.add(t.score >= BID_AT ? "is-bid" : "is-skip", "stamped");
    li.querySelector(".stamp").style.animationDuration = "0s";
    counts[t.score >= BID_AT ? "bid" : "skip"] += 1;
    feed.prepend(li);
  }
  render();
  setTimeout(step, 900);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      visible ? start() : stop();
    }).observe(desk);
  } else {
    start();
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
}

// ---------- Plan finder ----------
const finder = document.querySelector("#finder");
if (finder) {
  const range = finder.querySelector("#bids");
  const out = finder.querySelector("#bids-out");
  const planEl = finder.querySelector("#finder-plan");
  const detail = finder.querySelector("#finder-detail");
  const tiers = [...document.querySelectorAll(".tier[data-plan]")];

  const update = () => {
    const bids = Number(range.value);
    const pct = ((bids - range.min) / (range.max - range.min)) * 100;
    // End the dark fill at the thumb's centre: the 26px thumb travels the track minus its own width
    range.style.setProperty("--fill", `calc(${pct}% + ${(0.5 - pct / 100) * 26}px)`);
    out.textContent = bids;

    const match = tiers.find((t) => Number(t.dataset.rfps) >= bids);
    tiers.forEach((t) => {
      t.classList.toggle("recommended", t === match);
      t.querySelector(".rec-flag")?.remove();
      const flag = t.querySelector(".tier-flag");
      if (flag) flag.hidden = t === match;
      if (t === match) {
        const rec = document.createElement("span");
        rec.className = "tier-flag rec-flag";
        rec.textContent = "Fits your volume";
        t.prepend(rec);
      }
    });

    if (match) {
      planEl.textContent = match.querySelector(".tier-name").textContent;
      detail.textContent = `${bids} of ${match.dataset.rfps} RFPs a month`;
    } else {
      planEl.textContent = "Custom";
      detail.textContent = `${bids} RFPs a month · let's talk`;
    }
  };

  range.addEventListener("input", update);
  update();
}

// ---------- Win fee calculator ----------
const calcInput = document.querySelector("#contract-value");
const calcOut = document.querySelector("#win-fee");
if (calcInput && calcOut) {
  const months = document.querySelector("#win-months");
  const update = () => {
    const value = Number(calcInput.value.replace(/[^0-9.]/g, "")) || 0;
    const fee = Math.min(value * WIN_FEE_RATE, WIN_FEE_CAP);
    calcOut.textContent = "$" + money.format(fee);
    if (months) {
      months.textContent = value > 0 ? `You keep $${money.format(value - fee)} of the contract.` : "";
    }
  };
  calcInput.addEventListener("input", update);
  calcInput.addEventListener("blur", () => {
    const value = Number(calcInput.value.replace(/[^0-9.]/g, "")) || 0;
    calcInput.value = money.format(value);
  });
  update();
}

// ---------- Mobile sticky CTA ----------
const mobileCta = document.querySelector(".mobile-cta");
if (mobileCta) {
  const footer = document.querySelector(".site-footer");
  const onScroll = () => {
    const nearFooter = footer && footer.getBoundingClientRect().top < window.innerHeight;
    mobileCta.classList.toggle("show", window.scrollY > 520 && !nearFooter);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

// ---------- Fit report form ----------
const form = document.querySelector("#fit-form");
if (form) {
  const status = form.querySelector(".form-status");
  const button = form.querySelector("button[type=submit]");
  const label = button.textContent;

  // Arriving from /tenders with a specific tender in mind
  const qs = new URLSearchParams(location.search);
  const tender = qs.get("tender");
  // Arriving from a preview board: carry the company and industry over
  const co = (qs.get("co") || "").slice(0, 60), ind = qs.get("ind") || "";
  if (co && form.elements.company && !form.elements.company.value) form.elements.company.value = co;
  if (ind && form.elements.industry && [...form.elements.industry.options].some((o) => o.value === ind)) form.elements.industry.value = ind;
  if (tender && form.elements.services && !form.elements.services.value) form.elements.services.value = "I want to bid on: " + tender.slice(0, 600);

  // Turnstile callbacks: clear the "complete the check" message once it passes
  window.onCaptchaPass = () => {
    if (status.dataset.captcha) { status.textContent = ""; status.className = "form-status"; delete status.dataset.captcha; }
  };
  window.onCaptchaExpire = () => window.turnstile?.reset();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = Object.fromEntries(new FormData(form).entries());
    if (form.querySelector(".cf-turnstile") && !data["cf-turnstile-response"]) {
      status.className = "form-status err";
      status.dataset.captcha = "1";
      status.textContent = "Complete the security check above, then send your request.";
      return;
    }
    button.disabled = true;
    button.textContent = "Sending…";
    status.className = "form-status";
    status.textContent = "";

    try {
      const res = await fetch("/api/fit-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.status === 403) {
        window.turnstile?.reset();
        status.className = "form-status err";
        status.textContent = "The security check expired. Complete it again, then resend.";
        button.disabled = false;
        button.textContent = label;
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      form.reset();
      window.turnstile?.reset();
      status.className = "form-status ok";
      status.textContent = "Request sent. Your fit report arrives by email within 2 business days.";
      button.textContent = "Request sent";
    } catch {
      const body = Object.entries(data).map(([k, v]) => `${k}: ${v}`).join("\n");
      const href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Fit report request: " + (data.company || ""))}&body=${encodeURIComponent(body)}`;
      status.className = "form-status err";
      status.innerHTML = `The form couldn't send. <a href="${href}">Email your request instead</a> and it will be handled the same way.`;
      button.disabled = false;
      button.textContent = label;
    }
  });
}

// Crew: live statuses, personalized to the visitor's company name
(() => {
  const items = [...document.querySelectorAll(".crew-status[data-status]")];
  if (!items.length) return;
  const input = document.getElementById("crew-co");
  const title = document.querySelector("[data-co-title]");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let co = "";
  const fill = (s) => co ? s.replaceAll("{co}", co) : s.replaceAll("{co}'s", "your").replaceAll("{co}", "you");
  // Industry: guessed on the server from the name (and a web search when configured); chips let the visitor correct it
  let industry = "", industries = [], lookupT, lookupN = 0;
  const indBox = document.getElementById("crew-ind");
  const setPortalHref = () => {
    window.xbRememberCompany?.(co, industry);
    const pb = document.getElementById("crew-portal");
    if (pb) pb.href = `/preview?co=${encodeURIComponent(co)}${industry ? `&ind=${encodeURIComponent(industry)}` : ""}`;
  };
  const drawChips = (guessed) => {
    if (!indBox) return;
    indBox.hidden = !co || !industries.length;
    document.getElementById("crew-ind-name").textContent = industry || "";
    document.getElementById("crew-ind-msg").textContent = industry ? (guessed ? "Looks like you're in" : "Showing tenders for") : "Which industry are you in?";
    document.getElementById("crew-ind-tail").textContent = industry ? (guessed ? ". Not right? Pick yours:" : ".") : "";
    const box = document.getElementById("crew-ind-chips");
    box.replaceChildren(...industries.map((name) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip" + (name === industry ? " on" : ""); b.textContent = name;
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(name === industry));
      b.addEventListener("click", () => { industry = name; drawChips(false); setPortalHref(); });
      return b;
    }));
  };
  const lookupIndustry = (name) => {
    clearTimeout(lookupT);
    if (name.length < 2) { industry = ""; drawChips(true); return; }
    const n = ++lookupN;
    lookupT = setTimeout(async () => {
      if (indBox && industries.length) { indBox.hidden = false; document.getElementById("crew-ind-msg").textContent = "Checking what you do"; document.getElementById("crew-ind-name").textContent = ""; document.getElementById("crew-ind-tail").textContent = "..."; }
      const r = await fetch(`/api/industry?co=${encodeURIComponent(name)}`).then((x) => x.json()).catch(() => null);
      if (n !== lookupN || !r) return;
      industries = r.industries || industries;
      industry = r.industry || "";
      drawChips(true); setPortalHref();
    }, 650);
  };
  // No name yet: the portal button sends them back up to type it
  document.getElementById("crew-portal")?.addEventListener("click", (e) => {
    if (co) return;
    e.preventDefault();
    input?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    input?.focus({ preventScroll: true });
    input?.closest(".crew-gate")?.classList.remove("nudge");
    void input?.offsetWidth;
    input?.closest(".crew-gate")?.classList.add("nudge");
  });
  const state = items.map((el) => ({ el, lines: JSON.parse(el.dataset.status), i: 0, text: el.querySelector(".crew-text") }));
  const show = (s) => { s.text.textContent = fill(s.lines[s.i]); };
  if (input) {
    let flashT;
    input.addEventListener("input", () => {
      co = input.value.trim().replace(/\s+/g, " ");
      title.textContent = co || "your company";
      document.querySelector(".crew")?.classList.toggle("named", !!co);
      const pb = document.getElementById("crew-portal");
      lookupIndustry(co);
      if (pb) {
        setPortalHref();
        document.getElementById("crew-portal-co").textContent = !co ? "your" : /s$/i.test(co) ? `${co}'` : `${co}'s`;
      }
      state.forEach(show);
      clearTimeout(flashT);
      document.querySelectorAll(".crew-agent").forEach((a) => a.classList.add("flash"));
      flashT = setTimeout(() => document.querySelectorAll(".crew-agent.flash").forEach((a) => a.classList.remove("flash")), 500);
    });
  }
  if (still) return;
  state.forEach((s, n) => {
    setTimeout(() => setInterval(() => {
      s.text.classList.add("out");
      setTimeout(() => { s.i = (s.i + 1) % s.lines.length; show(s); s.text.classList.remove("out"); }, 300);
    }, 3600), 600 + n * 450);
  });
})();

// ---------- Bid race: the bid moves along the team as you scroll ----------
(() => {
  const race = document.getElementById("bid-race");
  if (!race) return;
  const track = race.querySelector(".race-track");
  const steps = [...track.children];
  const caption = race.querySelector(".race-caption");
  const lines = [
    "Scout spots a matching tender before your coffee.",
    "Quinn scores it 82 out of 100: worth bidding.",
    "Zaid reads Quinn's call and says go.",
    "Rhea maps every mandatory requirement. No gaps.",
    "Wren drafts every section from your real projects.",
    "Iris checks every claim against your evidence.",
    "You read it and approve. We press submit.",
  ];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    steps.forEach((s) => s.classList.add("on"));
    race.classList.add("done");
    caption.textContent = "Found, scored, approved, written, checked and submitted.";
    return;
  }
  let last = -2;
  const update = () => {
    const r = race.getBoundingClientRect();
    const vh = innerHeight;
    const prog = Math.min(1, Math.max(0, (vh * 0.8 - r.top) / (vh * 0.8 + r.height * 0.15)));
    const idx = Math.min(steps.length - 1, Math.floor(prog * (steps.length + 0.6)) - 0);
    const at = prog <= 0.02 ? -1 : idx;
    if (at === last) return;
    last = at;
    steps.forEach((s, i) => { s.classList.toggle("on", i <= at); s.classList.toggle("now", i === at); });
    track.style.setProperty("--p", at < 0 ? 0 : at / (steps.length - 1));
    race.classList.toggle("done", at === steps.length - 1);
    caption.textContent = at < 0 ? "Scroll down and follow the bid." : lines[at];
  };
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
})();

// ---------- What's it worth calculator ----------
(() => {
  const box = document.getElementById("worth");
  if (!box) return;
  const $ = (id) => document.getElementById(id);
  const bids = $("w-bids"), size = $("w-size"), rate = $("w-rate");
  const rates = [[1, 10], [1, 7], [1, 5], [1, 4], [1, 3]];
  const money = (v) => v >= 1e6 ? "$" + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M" : "$" + Math.round(v / 1e3) + "K";
  const valueOf = (s) => { const lo = Math.log(25e3), hi = Math.log(5e6); const v = Math.exp(lo + (hi - lo) * s / 100); const step = v < 1e5 ? 5e3 : v < 1e6 ? 25e3 : 1e5; return Math.round(v / step) * step; };
  const plan = (n) => n <= 5 ? ["Starter", 3500] : n <= 10 ? ["Growth", 6500] : n <= 20 ? ["Scale", 11000] : ["Custom", n * 550];
  const big = $("w-months");
  const run = () => {
    const n = +bids.value, v = valueOf(+size.value), [a, b] = rates[+rate.value];
    const [name, monthly] = plan(n);
    const yearBids = n * 12, wins = yearBids * a / b, won = wins * v;
    const cost = monthly * 12 + wins * Math.min(v * 0.01, 25000);
    $("w-bids-out").textContent = n;
    $("w-size-out").textContent = money(v);
    $("w-rate-out").textContent = `${a} in ${b}`;
    $("w-plan").textContent = name;
    document.querySelectorAll(".tier[data-plan]").forEach((tier) => {
      const hit = tier.querySelector(".tier-name")?.textContent.trim() === name;
      tier.classList.toggle("recommended", hit);
      tier.querySelector(".rec-flag")?.remove();
      const flag = tier.querySelector(".tier-flag");
      if (flag) flag.hidden = hit;
      if (hit) { const rec = document.createElement("span"); rec.className = "tier-flag rec-flag"; rec.textContent = "Fits your volume"; tier.prepend(rec); }
    });
    const ratio = won / cost;
    big.textContent = "$" + (ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1).replace(/\.0$/, ""));
    $("w-year-bids").textContent = yearBids;
    $("w-wins").textContent = "~" + (wins < 10 ? wins.toFixed(1).replace(/\.0$/, "") : Math.round(wins));
    $("w-won").textContent = money(won);
    $("w-cost").textContent = money(cost);
    [bids, size, rate].forEach((el) => { const pct = (el.value - el.min) / (el.max - el.min) * 100; el.style.setProperty("--fill", `calc(${pct}% + ${(0.5 - pct / 100) * 26}px)`); });
    big.classList.add("bump"); clearTimeout(run.t); run.t = setTimeout(() => big.classList.remove("bump"), 180);
  };
  [bids, size, rate].forEach((el) => el.addEventListener("input", run));
  run();
})();


// Zaid's chat, site-wide: 15 seconds after a visitor types their company name on the home page,
// on whatever page they are on. Closing it hides it for that company for the rest of the visit.
(() => {
  const KEY = "xb_co";
  const BOOK = "https://bookings.cloud.microsoft/book/ScheduleacallwithAzwar@247labs.com/?ismsaljsauthenabled=true";
  const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } };
  const write = (v) => { try { v ? sessionStorage.setItem(KEY, JSON.stringify(v)) : sessionStorage.removeItem(KEY); } catch {} };
  let timer = null;

  window.xbRememberCompany = (co, ind) => {
    co = String(co || "").trim();
    const prev = read();
    if (!co) { write(null); clearTimeout(timer); return; }
    const same = prev && prev.co.toLowerCase() === co.toLowerCase();
    write({ co, ind: ind || "", at: same ? prev.at : Date.now(), shown: same ? prev.shown : false, closed: same ? prev.closed : false });
    schedule();
  };

  const lower = (s) => s.replace(/^IT /, "IT ").replace(/(?<!^)\b[A-Z][a-z]/g, (m) => m.toLowerCase()).replace(/^([A-Z])([a-z])/, (m, a, b) => a.toLowerCase() + b);
  const skip = () => /^\/(fit-report|login|portal|preview)/.test(location.pathname);

  function schedule() {
    clearTimeout(timer);
    const s = read();
    if (!s || s.closed || skip()) return;
    if (s.shown) { show(s, true); return; }
    timer = setTimeout(() => {
      const now = read();
      if (!now || now.closed || now.co !== s.co) return;
      show(now, false);
    }, Math.max(0, s.at + 15000 - Date.now()));
  }

  const h = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k === "text" ? (n.textContent = v) : k.startsWith("on") ? n.addEventListener(k.slice(2), v) : n.setAttribute(k, v);
    n.append(...kids.filter(Boolean));
    return n;
  };

  async function show(s, instant) {
    if (document.getElementById("xb-chat")) return;
    let count = 0;
    if (s.ind) count = (await fetch(`/api/industry?ind=${encodeURIComponent(s.ind)}`).then((r) => r.json()).catch(() => ({}))).count || 0;
    const portal = `/preview?co=${encodeURIComponent(s.co)}${s.ind ? `&ind=${encodeURIComponent(s.ind)}` : ""}`;
    const lines = [
      "Hi, I'm Zaid. I run the bid desk here.",
      count ? `I found ${count.toLocaleString("en-CA")} open ${lower(s.ind)} tenders that may fit ${s.co}.` : `I can pull the open tenders that may fit ${s.co}.`,
      "Book a meeting with me and I'll get you started.",
    ];
    const msgs = h("div", { class: "xbc-msgs" });
    const typing = h("div", { class: "xbc-typing", "aria-hidden": "true" }, h("i"), h("i"), h("i"));
    const status = h("p", { class: "xbc-status", role: "status" });
    const text = h("textarea", { rows: "3", maxlength: "2000", placeholder: "Write to Zaid", "aria-label": "Your message" });
    const email = h("input", { type: "email", placeholder: "Your work email, so Zaid can reply", "aria-label": "Your email", autocomplete: "email" });
    const hp = h("input", { class: "xbc-hp", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" });
    const send = h("button", { class: "btn btn-red", type: "submit", text: "Send to Zaid" });
    const form = h("form", { class: "xbc-reply", hidden: "" }, text, email, hp, send, status);
    const actions = h("div", { class: "xbc-actions", hidden: "" },
      h("button", { class: "btn btn-ghost", type: "button", text: "Reply", onclick: () => { actions.hidden = true; form.hidden = false; text.focus(); } }),
      h("a", { class: "btn btn-red", href: BOOK, target: "_blank", rel: "noopener noreferrer", text: "Book a meeting" }));
    const box = h("aside", { id: "xb-chat", class: "xbc", "aria-label": "Message from Zaid", "aria-live": "polite" },
      h("div", { class: "xbc-head" },
        h("img", { src: "/assets/team/zaid-asmal.jpg", alt: "", width: "40", height: "40" }),
        h("div", {}, h("b", { text: "Zaid Asmal" }), h("small", { text: "Director of Bid Strategy, xBids" })),
        h("button", { class: "xbc-x", type: "button", "aria-label": "Close", text: "×", onclick: () => { box.remove(); const v = read(); if (v) write({ ...v, closed: true }); } })),
      h("div", { class: "xbc-body" }, msgs, typing, form),
      h("a", { class: "xbc-portal", href: portal, text: `View ${/s$/i.test(s.co) ? `${s.co}'` : `${s.co}'s`} portal →` }),
      actions);
    document.body.append(box);
    const v = read(); if (v) write({ ...v, shown: true });
    const say = (t, me) => msgs.append(h("p", { class: me ? "me" : "", text: t }));
    if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) { typing.hidden = true; lines.forEach((l) => say(l)); actions.hidden = false; }
    else {
      let i = 0;
      const next = () => { typing.hidden = false; setTimeout(() => { typing.hidden = true; say(lines[i++]); i < lines.length ? setTimeout(next, 450) : (actions.hidden = false); }, i ? 1200 : 900); };
      next();
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!text.value.trim() || !email.value.trim() || !email.checkValidity()) { status.className = "xbc-status bad"; status.textContent = "Add a message and your work email."; return; }
      send.disabled = true; status.className = "xbc-status"; status.textContent = "Sending...";
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text.value.trim(), email: email.value.trim(), company: s.co, industry: s.ind, company_url_2: hp.value }) }).catch(() => null);
      send.disabled = false;
      if (r && r.ok) {
        form.hidden = true; say(text.value.trim(), true);
        typing.hidden = false;
        setTimeout(() => { typing.hidden = true; say(`Thanks, got it. I'll reply to ${email.value.trim()} within one business day.`); }, 1100);
      } else { status.className = "xbc-status bad"; status.textContent = "Couldn't send. Please try again in a moment."; }
    });
  }

  schedule();
})();

// Your-portal page: remember the company, then open their preview board
// Same industry checker as the home page: /api/industry guesses it as they type, chips let them correct it
document.querySelectorAll("form.pt-co").forEach((f) => {
  const input = f.querySelector("input[name=co]");
  const hid = Object.assign(document.createElement("input"), { type: "hidden", name: "ind", disabled: true });
  const box = document.createElement("div");
  box.className = "crew-ind pt-ind"; box.hidden = true; box.setAttribute("aria-live", "polite");
  const q = document.createElement("p"); q.className = "crew-ind-q";
  const chips = document.createElement("div"); chips.className = "crew-ind-chips"; chips.setAttribute("role", "radiogroup"); chips.setAttribute("aria-label", "Your industry");
  box.append(q, chips); f.append(hid, box);
  let industry = "", industries = [], t, n = 0, pending = null;
  const clean = () => input.value.trim().replace(/\s+/g, " ").slice(0, 40);
  const say = (msg, name, tail) => { const bold = document.createElement("b"); bold.textContent = name; q.replaceChildren(msg + " ", bold, tail); };
  const draw = (guessed) => {
    hid.value = industry; hid.disabled = !industry;
    box.hidden = !clean() || !industries.length;
    if (industry) say(guessed ? "Looks like you're in" : "Showing tenders for", industry, guessed ? ". Not right? Pick yours:" : ".");
    else say("Which industry are you in?", "", "");
    chips.replaceChildren(...industries.map((name) => {
      const c = document.createElement("button");
      c.type = "button"; c.className = "chip" + (name === industry ? " on" : ""); c.textContent = name;
      c.setAttribute("role", "radio"); c.setAttribute("aria-checked", String(name === industry));
      c.addEventListener("click", () => { industry = name; draw(false); });
      return c;
    }));
  };
  const check = (name) => {
    const k = ++n;
    box.hidden = false; say("Checking what you do", "", "..."); chips.replaceChildren();
    pending = fetch(`/api/industry?co=${encodeURIComponent(name)}`).then((x) => x.json()).catch(() => null).then((r) => {
      if (k !== n) return;
      pending = null;
      if (r) { industries = r.industries || industries; industry = r.industry || ""; }
      draw(true);
    });
    return pending;
  };
  input.addEventListener("input", () => {
    clearTimeout(t); n++; pending = null; industry = ""; hid.disabled = true;
    const name = clean();
    if (name.length < 2) { box.hidden = true; return; }
    t = setTimeout(() => check(name), 650);
  });
  let go = false;
  f.addEventListener("submit", async (e) => {
    const co = clean();
    if (!co) { e.preventDefault(); input.focus(); return; }
    if (go) return;
    // Enter pressed before the check came back: finish it first, so the board opens in the right industry
    if (!industry && co.length >= 2) {
      e.preventDefault();
      clearTimeout(t);
      await (pending || check(co));
      go = true;
    }
    input.value = co;
    window.xbRememberCompany?.(co, industry);
    if (go) f.submit();
  });
});

// Security padlock: open at first, closes as the visitor scrolls down to it, then stays shut
(() => {
  const lock = document.querySelector(".vault-lock");
  if (!lock || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let done = false, queued = false;
  const set = (p) => {
    // first 60% of the scroll swings the shackle over the body, the rest drops it in
    lock.style.setProperty("--swing", String(Math.max(0, 1 - p / 0.6)));
    lock.style.setProperty("--lift", String(p < 0.6 ? 1 : Math.max(0, 1 - (p - 0.6) / 0.4)));
  };
  const update = () => {
    queued = false;
    if (done) return;
    const r = lock.getBoundingClientRect(), vh = innerHeight;
    const p = Math.min(1, Math.max(0, (vh * 0.9 - r.top) / (vh * 0.45)));
    set(p);
    if (p >= 1) { done = true; lock.classList.add("locked"); removeEventListener("scroll", onScroll); }
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  set(0);
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  update();
})();
