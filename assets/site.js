// ROOT5 DAO — shared site behaviour: mobile menu, copy buttons, live treasury, newsletter signup.
const ROOT5 = {
  mint: "AZEqLUaeDb3u6FnGVcLakprwgmk6bD3GPGzNXBZ1pump",
  vault: "7qcxTk4kGdiGUxD7T59tQygJToe4rC4F7GyTTyYYyPMK",
  rpc: "https://api.mainnet-beta.solana.com",
  hubspot: { portal: "244595044", form: "1c319461-b6e3-4f70-a79e-417a34263c56" },
};

function toast(text) {
  const t = document.createElement("div");
  t.className = "toast"; t.setAttribute("role", "status"); t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1800);
}

document.addEventListener("click", async (e) => {
  const menu = e.target.closest("[data-menu]");
  if (menu) {
    const nav = document.getElementById(menu.dataset.menu);
    const open = nav.classList.toggle("open");
    menu.setAttribute("aria-expanded", String(open));
    return;
  }
  const btn = e.target.closest("[data-copy]");
  if (btn) {
    try { await navigator.clipboard.writeText(btn.dataset.copy); toast("Address copied"); }
    catch { toast("Copy failed — select the address instead"); }
  }
});

async function loadTreasury() {
  const el = document.querySelector("[data-treasury]");
  if (!el) return;
  try {
    const res = await fetch(ROOT5.rpc, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner",
        params: [ROOT5.vault, { mint: ROOT5.mint }, { encoding: "jsonParsed" }] }),
    });
    const json = await res.json();
    const total = (json.result?.value || []).reduce((s, a) => s + (a.account.data.parsed.info.tokenAmount.uiAmount || 0), 0);
    if (total > 0) {
      el.textContent = total >= 1e6 ? `${(total / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })}M` : total.toLocaleString("en-US");
      const when = document.querySelector("[data-treasury-time]");
      if (when) when.textContent = "ROOT5 in the treasury vault, read live from Solana";
    }
  } catch { /* keep the last published figure */ }
}

async function signup(form) {
  const msg = form.querySelector(".signup-msg");
  const email = form.email.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "Enter a valid email address."; return; }
  const btn = form.querySelector("button");
  btn.disabled = true; msg.textContent = "Joining…";
  try {
    const r = await fetch(`https://api.hsforms.com/submissions/v3/integration/submit/${ROOT5.hubspot.portal}/${ROOT5.hubspot.form}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: [{ name: "email", value: email }], context: { pageUri: location.href, pageName: document.title } }),
    });
    if (!r.ok) throw new Error(String(r.status));
    form.reset(); msg.textContent = "You're on the list. Check your inbox to confirm.";
  } catch {
    msg.textContent = "That didn't go through. Try again, or join us on Telegram.";
  } finally { btn.disabled = false; }
}

document.addEventListener("submit", (e) => {
  if (e.target.matches("[data-signup]")) { e.preventDefault(); signup(e.target); }
});

loadTreasury();
