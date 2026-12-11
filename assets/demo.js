// xBids live demo: builds a sample bid desk for GenPack Assembly Services.
// All tenders below are illustrative demo data, not live notices.
(function () {
  "use strict";

  const PROFILE = [
    "PCB assembly",
    "Testing",
    "Box build",
    "System integration",
    "Electronics manufacturing services",
    "Ontario, Canada",
    "Digital platform built with 247 Labs (2021)",
  ];

  const LANES = [
    { id: "matched", title: "Matched", hint: "Scored and waiting for your call" },
    { id: "go", title: "Go", hint: "You said bid; documents pulled" },
    { id: "writing", title: "Writing", hint: "We draft from your evidence" },
    { id: "review", title: "Your review", hint: "Ready for you to approve" },
    { id: "submitted", title: "Submitted", hint: "In evaluation with the buyer" },
    { id: "won", title: "Won", hint: "Awarded" },
    { id: "lost", title: "Closed out", hint: "Not awarded; lessons logged" },
  ];

  const day = 86400000;
  const inDays = (n) => new Date(Date.now() + n * day);

  const RFPS = [
    {
      lane: "matched", fit: 88, portal: "bids&tenders", buyer: "Ontario municipality", closes: 19, value: "$250K–$500K",
      title: "Printed circuit board assembly for traffic signal controllers",
      why: "Core PCB assembly work with functional testing, delivered in Ontario. Matches GenPack's main service line.",
      reqs: [["PCB assembly to buyer drawings", 1], ["Functional test of every unit", 1], ["Ontario-based production", 1], ["ISO 9001 certificate", 0]],
      next: "Your call: bid or skip. Recommended: bid.",
    },
    {
      lane: "matched", fit: 74, portal: "CanadaBuys", buyer: "Federal department", closes: 26, value: "$100K–$250K",
      title: "Cable harness and wire assembly standing offer",
      why: "Adjacent to box build and integration work. A standing offer gives repeat call-ups for three years.",
      reqs: [["Cable and harness assembly", 1], ["Security clearance for site staff", 2], ["Three-year price schedule", 1]],
      next: "Your call: bid or skip. Clearance needs confirming first.",
    },
    {
      lane: "go", fit: 91, portal: "MERX", buyer: "Regional transit authority", closes: 15, value: "$500K–$1M",
      title: "Box build and system integration for fare validator units",
      why: "Box build plus system integration plus testing: all three GenPack services in one contract.",
      reqs: [["Box build and final assembly", 1], ["System integration and burn-in", 1], ["Field failure analysis", 1], ["Two client references", 1]],
      next: "Documents and addenda downloaded. Drafting starts tomorrow.",
    },
    {
      lane: "writing", fit: 85, portal: "MERX", buyer: "Provincial agency", closes: 9, value: "$250K–$500K", progress: 60,
      title: "Electronic assembly and functional testing of environmental sensors",
      sources: [["GenPack capabilities profile", "strong"], ["Test procedure summary", "strong"], ["Traceability sample record", "requested"]],
      why: "Low-to-mid volume assembly with a test step on every unit, which suits GenPack's model.",
      reqs: [["Assembly of sensor boards", 1], ["Functional and calibration test", 1], ["Traceability records per unit", 1]],
      next: "Technical response 60% drafted. Pricing form next.",
    },
    {
      lane: "writing", fit: 79, portal: "bids&tenders", buyer: "Ontario police service", closes: 12, value: "$100K–$250K", progress: 35,
      title: "Rugged display enclosure assembly for emergency vehicles",
      sources: [["GenPack capabilities profile", "strong"], ["Box build project notes", "strong"], ["Vibration test records", "requested"]],
      why: "Box build of rugged units for vehicle installs. GenPack integrates the electronics into the enclosure.",
      reqs: [["Enclosure box build", 1], ["Vibration test evidence", 2], ["Delivery within 10 weeks", 1]],
      next: "Draft 35% done. Asking GenPack for vibration test records.",
    },
    {
      lane: "review", fit: 83, portal: "Bonfire", buyer: "Ontario hospital network", closes: 5, value: "$250K–$500K",
      title: "Contract manufacturing of equipment control boards",
      sources: [["GenPack capabilities profile", "strong"], ["Quality manual", "strong"], ["Insurance certificate", "strong"]],
      why: "Board assembly and testing for clinical equipment, a regulated buyer where documented process wins points.",
      reqs: [["Board assembly and test", 1], ["Quality manual", 1], ["Insurance certificate", 1], ["Signed forms", 1]],
      next: "Full proposal ready. Waiting for GenPack's approval to submit.",
    },
    {
      lane: "submitted", fit: 80, portal: "CanadaBuys", buyer: "Federal department", closes: -3, value: "$100K–$250K",
      title: "PCB repair, rework and refurbishment services",
      sources: [["GenPack capabilities profile", "strong"], ["Rework procedure", "strong"]],
      why: "Rework and repair use the same assembly and test bench as GenPack's production work.",
      reqs: [["Rework to IPC workmanship standard", 1], ["Repair turnaround under 15 days", 1], ["Monthly reporting", 1]],
      next: "Submitted on time. Evaluation results expected in about 4 weeks.",
    },
    {
      lane: "submitted", fit: 72, portal: "BidNet Direct", buyer: "US city transit agency", closes: -8, value: "$250K–$500K",
      title: "Battery management board assembly for an electric bus program",
      sources: [["GenPack capabilities profile", "strong"], ["Buy America statement", "strong"], ["US service contact", "requested"]],
      why: "US buyer, but assembly can be done in Canada. Buy America terms were checked before bidding.",
      reqs: [["Board assembly and test", 1], ["Buy America compliance statement", 1], ["US-based service contact", 2]],
      next: "Submitted. Clarification questions answered on day 2.",
    },
    {
      lane: "won", fit: 89, portal: "Bonfire", buyer: "Ontario university", closes: -34, value: "$100K–$250K",
      title: "Low-volume electronics assembly for research instruments",
      why: "Small batches, frequent design changes and close engineering contact: where a local EMS shop beats offshore.",
      reqs: [["Low-volume assembly", 1], ["Engineering change handling", 1], ["Local pickup and delivery", 1]],
      next: "Awarded. Contract signed; first purchase order received.",
    },
    {
      lane: "lost", fit: 61, portal: "MERX", buyer: "Provincial crown corporation", closes: -41, value: "$1M+",
      title: "High-volume smart meter communications module manufacturing",
      why: "A stretch bid on volume. The buyer weighted price at 70%.",
      reqs: [["High-volume production capacity", 0], ["Price-led evaluation", 0], ["Testing and traceability", 1]],
      next: "Lost on price to an offshore manufacturer. Lesson: skip price-led, high-volume awards.",
    },
  ];

  const STEPS = [
    "Reading the GenPack case study",
    "Building GenPack's service profile",
    "Scanning CanadaBuys, MERX, bids&tenders, Bonfire and BidNet",
    "Scoring 1,512 open tenders against the profile",
    "Moving 10 matches through the bid stages",
  ];

  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, reduce ? 0 : ms));
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmtDate = (d) => d.toLocaleDateString("en-CA", { month: "short", day: "numeric" });

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k);
    return n;
  }

  function dateLine(r) {
    if (r.closes >= 0) return `Closes ${fmtDate(inDays(r.closes))} · ${r.closes} days`;
    return `Closed ${fmtDate(inDays(r.closes))}`;
  }

  function card(r) {
    return el("button", { class: `demo-card lane-${r.lane}`, type: "button", onclick: () => openDetail(r) },
      el("div", { class: "demo-card-top" },
        el("span", { class: "demo-portal", text: r.portal }),
        r.live ? el("span", { class: "demo-fit demo-live", text: "Live" }) : el("span", { class: "demo-fit", text: `fit ${r.fit}` })),
      el("h3", { text: r.title }),
      el("p", { class: "demo-buyer", text: `${r.buyer} · ${r.value}` }),
      r.live ? el("p", { class: "demo-chips" }, el("span", { class: "ok", text: "Open now" })) : el("p", { class: "demo-chips" }, ...(() => { const c = { 1: 0, 2: 0, 0: 0 }; r.reqs.forEach(([, st]) => c[st]++);
        return [el("span", { class: "ok", text: `${c[1]} met` }), c[2] ? el("span", { class: "partial", text: `${c[2]} partial` }) : null, c[0] ? el("span", { class: "gap", text: `${c[0]} gap` }) : null].filter(Boolean); })()),
      r.progress ? el("div", { class: "demo-progress" }, el("span", { style: `width:${r.progress}%` })) : null,
      el("p", { class: "demo-date", text: dateLine(r) }));
  }

  function openDetail(r) {
    const who = window.__xbDemoWho || "GenPack";
    const lane = LANES.find((l) => l.id === r.lane);
    $("#demo-detail").replaceChildren(
      el("p", { class: "demo-stage", text: lane.title }),
      el("h2", { text: r.title }),
      el("p", { class: "demo-buyer", text: `${r.buyer} · ${r.portal} · ${r.value} · ${dateLine(r)}` }),
      r.live ? null : el("div", { class: "demo-meter" }, el("span", { style: `width:${r.fit}%` }), el("b", { text: `Fit ${r.fit}/100` })),
      el("h3", { text: `Why it fits ${who}` }),
      el("p", { text: r.why }),
      r.reqs.length ? el("h3", { text: "Compliance check" }) : null,
      el("ul", { class: "demo-reqs" }, r.reqs.map(([t, st]) => {
        const [cls, label] = st === 1 ? ["ok", "Met"] : st === 2 ? ["partial", "Partial"] : ["gap", "Gap"];
        return el("li", { class: cls }, el("span", { text: label }), t);
      })),
      r.sources ? el("h3", { text: "Drafted from" }) : null,
      r.sources ? el("ul", { class: "demo-reqs" }, r.sources.map(([t, st]) =>
        el("li", { class: st === "strong" ? "ok" : "partial" }, el("span", { text: st === "strong" ? "On file" : "Asked for" }), t))) : null,
      el("h3", { text: "Next step" }),
      el("p", { text: r.next }),
      r.live && r.url ? el("p", {}, el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", text: "Open the official notice ↗" })) : null,
      el("p", { class: "demo-disclaimer", text: r.live ? "Real open tender from the live feed." : "Illustrative demo tender." }));
    $("#demo-dialog").showModal();
  }

  async function run() {
    if (mine) await loadMine();
    const btn = $("#demo-run");
    btn.disabled = true;
    btn.firstChild.textContent = "Running… ";
    $("#demo-body").hidden = false;
    $("#demo-body").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });

    const steps = $("#demo-steps");
    steps.replaceChildren();
    for (const [i, s] of steps_().entries()) {
      const row = el("div", { class: "demo-step is-active" }, el("span", { class: "demo-dot" }), el("span", { text: s }));
      steps.append(row);
      await sleep(650);
      row.classList.replace("is-active", "is-done");
      if (i === 1) {
        $("#demo-profile").hidden = false;
        const tags = $("#demo-tags");
        for (const t of profile_()) { tags.append(el("li", { text: t })); await sleep(120); }
      }
    }

    const stats = $("#demo-stats");
    stats.hidden = false;
    stats.replaceChildren(
      ...stats_()
        .map(([n, l]) => el("div", {}, el("b", { text: n }), el("span", { text: l }))));

    const board = $("#demo-board");
    board.replaceChildren();
    for (const lane of LANES) {
      const items = rfps_().filter((r) => r.lane === lane.id);
      if (mine && !items.length) continue;
      const col = el("section", { class: `demo-lane lane-${lane.id}` },
        el("header", {}, el("h2", { text: lane.title }), el("span", { class: "demo-count", text: items.length })),
        el("p", { class: "demo-hint", text: lane.hint }));
      board.append(col);
      for (const r of items) {
        const c = card(r);
        c.classList.add("is-new");
        col.append(c);
        await sleep(160);
      }
    }

    btn.hidden = true;
    $("#demo-reset").hidden = false;
    if (mine) { $("#demo-cta").hidden = false; }
  }

  function reset() {
    $("#demo-body").hidden = true;
    ["#demo-profile", "#demo-stats"].forEach((s) => ($(s).hidden = true));
    $("#demo-tags").replaceChildren();
    $("#demo-board").replaceChildren();
    const btn = $("#demo-run");
    btn.hidden = false;
    btn.disabled = false;
    btn.firstChild.textContent = mine ? `Run the ${mine.co} demo ` : "Or watch it on a sample company ";
    $("#demo-cta").hidden = true;
    $("#demo-reset").hidden = true;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  // ---------- Your company: same run, with your name and real open tenders from your industry ----------
  let mine = null, mineData = null;
  const who_ = () => (mine ? mine.co : "GenPack");
  Object.defineProperty(window, "__xbDemoWho", { get: who_ });
  const lowerInd = (s) => s.replace(/^IT /, "IT\u00a0").replace(/(?<!^)\b[A-Z][a-z]/g, (m) => m.toLowerCase()).replace(/^([A-Z])([a-z])/, (m, a, b) => a.toLowerCase() + b);
  const steps_ = () => mine ? [
    `Setting up ${mine.co}'s profile`,
    `Matching ${mine.co} to ${lowerInd(mineData.ind)} work`,
    "Scanning CanadaBuys, bids&tenders and Biddingo",
    `Finding ${mineData.count.toLocaleString("en-CA")} open ${lowerInd(mineData.ind)} tenders`,
    "Moving matches through the bid stages",
  ] : STEPS;
  const profile_ = () => mine ? [mineData.ind, "Public sector buyers", "Canada and the US", "Your case studies and CVs go here"] : PROFILE;
  const rfps_ = () => (mine ? mineData.rfps : RFPS);
  const stats_ = () => (mine
    ? [["1,500+", "tenders scanned"], [mineData.count.toLocaleString("en-CA"), `open in ${lowerInd(mineData.ind)}`], [String(mineData.rfps.filter((r) => r.lane === "writing").length), "in progress"], [String(mineData.rfps.filter((r) => r.lane === "submitted").length), "submitted"], [String(mineData.rfps.filter((r) => r.lane === "won").length), "won"]]
    : [["1,512", "tenders scanned"], ["10", "matched to GenPack"], ["4", "in progress"], ["2", "submitted"], ["1", "won"]]
  );

  async function loadMine() {
    if (mineData && mineData.co === mine.co && mineData.ind === mine.ind) return;
    let ind = mine.ind;
    if (!ind) ind = (await fetch(`/api/industry?co=${encodeURIComponent(mine.co)}`).then((r) => r.json()).catch(() => ({}))).industry || "Other Services";
    const [board, count] = await Promise.all([
      fetch(`/api/preview/board?co=${encodeURIComponent(mine.co)}&ind=${encodeURIComponent(ind)}`).then((r) => r.json()).then((d) => d.board).catch(() => null),
      fetch(`/api/industry?ind=${encodeURIComponent(ind)}`).then((r) => r.json()).then((d) => d.count || 0).catch(() => 0),
    ]);
    const days = (iso) => Math.round((Date.parse(iso) - Date.now()) / day);
    const laneOf = { "to-submit": "writing", review: "review", submitted: "submitted", results: "won" };
    const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
    const rfps = (board?.cards || []).filter((c) => c.lane === "scouted" ? c.live : laneOf[c.lane]).slice(0, 9).map((c) => c.live ? {
      lane: "matched", live: true, fit: 0, portal: (c.type || "").replace("Open now on ", "") || "Live feed", buyer: c.buyer, closes: days(c.closes), value: "value in the documents",
      title: c.title, url: c.url, why: `A real ${lowerInd(ind)} tender open right now. On your real board we read the full documents and score it against ${mine.co}'s experience before you decide.`,
      reqs: [], next: "Your call: bid or skip.",
    } : {
      lane: laneOf[c.lane], fit: c.score || 75, portal: ["MERX", "bids&tenders", "CanadaBuys", "Bonfire"][c.title.length % 4], buyer: c.buyer, closes: days(c.closes), value: c.value ? money(c.value) : "",
      title: c.title, progress: c.lane === "to-submit" ? 60 : 0, why: c.summary || "",
      reqs: [...(c.brief?.fit || []).map((t) => [t, 1]), ...(c.brief?.need || []).map((t) => [t, 2])],
      sources: c.lane === "to-submit" || c.lane === "review" ? [[`${mine.co} capabilities profile`, "strong"], ["Past project write-ups", "strong"], ["Insurance certificate", "requested"]] : null,
      next: c.next || "",
    });
    mineData = { co: mine.co, ind, count, rfps };
    mine.ind = ind;
    window.xbRememberCompany?.(mine.co, ind);
    $("#demo-portal").href = `/preview?co=${encodeURIComponent(mine.co)}&ind=${encodeURIComponent(ind)}`;
    $("#demo-portal").firstChild.textContent = `View ${/s$/i.test(mine.co) ? `${mine.co}'` : `${mine.co}'s`} portal `;
  }

  function useCompany(co, ind) {
    mine = co ? { co, ind: ind || "" } : null;
    if (!mine) return;
    mineData = null;
    $("#demo-h1").textContent = `See xBids run a bid desk for ${co}.`;
    document.title = `Live Demo: A Bid Desk for ${co} | xBids`;
    $("#demo-lede").textContent = `Press run and watch xBids set up ${co}'s profile, pull real open tenders in your industry and move them through every stage.`;
    $("#demo-note").textContent = "New matches are real open tenders. The later stages are illustrative examples.";
    $("#demo-run").firstChild.textContent = `Run the ${co} demo `;
    $(".demo-avatar").textContent = co.trim()[0].toUpperCase();
    $("#demo-profile h2").textContent = co;
    $(".demo-handle").textContent = "Sample profile · your services, regions and evidence go here";
    $(".demo-source").textContent = "Built from your company name";
    $("#demo-own").hidden = true;
  }

  try { const s = JSON.parse(sessionStorage.getItem("xb_co") || "null"); if (s && s.co) useCompany(s.co, s.ind); } catch {}
  $("#demo-own").addEventListener("submit", (e) => {
    e.preventDefault();
    const co = $("#demo-co").value.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!co) { $("#demo-co").focus(); return; }
    window.xbRememberCompany?.(co, "");
    useCompany(co, "");
    reset(); run();
  });

  $("#demo-run").addEventListener("click", run);
  $("#demo-reset").addEventListener("click", reset);
  $("#demo-dialog").addEventListener("click", (e) => { if (e.target.id === "demo-dialog") e.target.close(); });
  if (new URLSearchParams(location.search).has("run")) run();
})();
