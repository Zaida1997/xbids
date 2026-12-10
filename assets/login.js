// /login: swaps an 8-digit company code for the client's portal address, then sends them there to sign in.
(() => {
  const form = document.getElementById("code-form");
  if (!form) return;
  const input = document.getElementById("company-code");
  const err = document.getElementById("code-err");
  const btn = document.getElementById("code-btn");
  // Show the code as "1234 5678" while typing
  input.addEventListener("input", () => {
    const digits = input.value.replace(/\D/g, "").slice(0, 8);
    input.value = digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
    err.textContent = "";
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = input.value.replace(/\D/g, "");
    if (code.length !== 8) { err.textContent = "Company codes are 8 digits."; input.focus(); return; }
    btn.disabled = true;
    const res = await fetch("/api/portal-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => null);
    btn.disabled = false;
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok && data.portal) { location.href = data.portal; return; }
    err.textContent = data.error || "Couldn't reach the server. Try again.";
  });
})();
