// Per-prospect intake page (/start/<token>). The server puts that prospect's research into
// #intake-data; this fills the tender list and form from it and posts the answers to /api/intake.
(() => {
  const data = JSON.parse(document.getElementById("intake-data").textContent || "{}");
  const form = document.getElementById("start-form");
  if (!data.token || !form) return;

  document.querySelectorAll("[data-bind]").forEach((el) => {
    const value = data[el.dataset.bind];
    if (value) el.textContent = value;
  });

  const days = (iso) => Math.ceil((new Date(iso) - Date.now()) / 86400000);
  const when = (iso) => new Date(iso).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" });
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };

  const list = document.getElementById("tenders");
  const choices = document.getElementById("choices");
  const open = (data.rfps || []).filter((r) => days(r.closes) > 0);
  open.forEach((r) => {
    const left = days(r.closes);
    const li = el("li", "start-tender" + (left <= 7 ? " soon" : ""));
    const head = el("div", "start-tender-head");
    head.append(el("span", "start-buyer", r.buyer), el("span", "start-close", `Closes ${when(r.closes)} · ${left} day${left === 1 ? "" : "s"} left`));
    const title = el("a", "start-title", r.title);
    title.href = r.url;
    title.target = "_blank";
    title.rel = "noopener";
    li.append(head, title, el("p", "start-scope", r.scope), el("p", "start-meta", [r.portal, r.number].filter(Boolean).join(" · ")));
    list.append(li);

    const label = el("label", "start-choice");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "first_tender";
    input.value = `${r.buyer}: ${r.title} (${r.number})`;
    label.append(input, el("span", "", `${r.buyer}: ${r.title}`));
    choices.append(label);
  });
  const other = el("label", "start-choice");
  const otherInput = document.createElement("input");
  otherInput.type = "radio";
  otherInput.name = "first_tender";
  otherInput.value = "Not sure yet, call me";
  other.append(otherInput, el("span", "", "Not sure yet. Let's talk first."));
  choices.append(other);

  form.elements.token.value = data.token;
  Object.entries(data.fields || {}).forEach(([name, value]) => {
    if (form.elements[name] && value) form.elements[name].value = value;
  });

  const status = form.querySelector(".form-status");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.elements.contact_name.value.trim() || !form.elements.contact_email.checkValidity() || !form.elements.contact_email.value.trim()) {
      status.className = "form-status err";
      status.textContent = "Please add your name and a valid email.";
      return;
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    status.className = "form-status";
    status.textContent = "Sending…";
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      if (!res.ok) throw new Error();
      form.querySelectorAll("fieldset").forEach((f) => (f.disabled = true));
      button.hidden = true;
      status.className = "form-status ok";
      status.textContent = "Got it, thank you. We'll be in touch by email to confirm the tender and start on your proposal.";
    } catch {
      button.disabled = false;
      status.className = "form-status err";
      status.innerHTML = 'That didn\'t go through. Please try again, or email <a href="mailto:bids@247labs.com">bids@247labs.com</a>.';
    }
  });
})();
