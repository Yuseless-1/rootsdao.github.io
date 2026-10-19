// ROOT5 DAO — shared site behaviour: mobile menu, copy buttons, live treasury, newsletter signup,
// live price and bonding curve, world compass, 3D model viewer, and the Jupiter swap.
const ROOT5 = {
  mint: "AZEqLUaeDb3u6FnGVcLakprwgmk6bD3GPGzNXBZ1pump",
  vault: "7qcxTk4kGdiGUxD7T59tQygJToe4rC4F7GyTTyYYyPMK",
  // Browser-friendly public RPCs, tried in order (api.mainnet-beta.solana.com refuses web pages with 403).
  rpcs: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"],
  hubspot: { portal: "244595044", form: "1c319461-b6e3-4f70-a79e-417a34263c56" },
  curve: "BAsuCpi8M39Rs5cHbuoSTa78bPtcrJZy2ad6NJ2VWW6z",   // pump.fun bonding curve account
  cdn: "https://cdn.root5dao.com/sites/root5dao-com",
  modelViewer: "https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js",
};
const SOL_MINT = "So11111111111111111111111111111111111111112";
const CURVE_TOKENS = 793_100_000e6;  // tokens a pump.fun curve sells before it graduates (6 decimals)

async function rpc(method, params) {
  for (const url of ROOT5.rpcs) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (!res.ok) continue;
      const json = await res.json();
      if (json.result !== undefined) return json.result;
    } catch { /* try the next endpoint */ }
  }
  throw new Error("no RPC answered");
}

function toast(text) {
  const t = document.createElement("div");
  t.className = "toast"; t.setAttribute("role", "status"); t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1800);
}

document.addEventListener("click", async (e) => {
  document.querySelectorAll("details.nav-more[open]").forEach((d) => { if (!d.contains(e.target) || e.target.closest(".nav-menu a")) d.open = false; });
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
    const result = await rpc("getTokenAccountsByOwner", [ROOT5.vault, { mint: ROOT5.mint }, { encoding: "jsonParsed" }]);
    const total = (result?.value || []).reduce((s, a) => s + (a.account.data.parsed.info.tokenAmount.uiAmount || 0), 0);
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

// ---------- Live price (DexScreener) and bonding curve (read from the chain) ----------
function fmtUsd(n) {
  if (!isFinite(n)) return "—";
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}k`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}
function setAll(key, text) { document.querySelectorAll(`[data-t="${key}"]`).forEach((el) => { el.textContent = text; }); }

async function loadMarket() {
  if (!document.querySelector("[data-t]")) return;
  try {
    const pairs = await (await fetch(`https://api.dexscreener.com/tokens/v1/solana/${ROOT5.mint}`)).json();
    const main = pairs.sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0))[0];
    if (main) { setAll("price", fmtUsd(Number(main.priceUsd))); setAll("mcap", fmtUsd(main.marketCap || main.fdv)); }
  } catch { /* leave the dashes */ }
  try {
    const data = (await rpc("getAccountInfo", [ROOT5.curve, { encoding: "base64" }]))?.value?.data?.[0];
    if (!data) return;
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const realTokens = Number(view.getBigUint64(24, true));   // after 8-byte discriminator + 2 virtual reserves
    const realSol = Number(view.getBigUint64(32, true)) / 1e9;
    const complete = bytes[48] === 1;
    const pct = complete ? 100 : Math.max(0, Math.min(100, 100 * (1 - realTokens / CURVE_TOKENS)));
    setAll("curve", complete ? "Graduated" : `${pct.toFixed(1)}%`);
    setAll("curve2", complete ? "Graduated" : `${pct.toFixed(1)}% filled`);
    const bar = document.querySelector("[data-curve-bar]"); if (bar) bar.style.width = `${pct}%`;
    const note = document.querySelector("[data-curve-note]");
    if (note && !complete) note.textContent = `${realSol.toFixed(2)} SOL in the curve, read live from Solana. When it fills, ROOT5 graduates to a full liquidity pool.`;
  } catch { /* leave the dashes */ }
}

// ---------- World compass ----------
const VILLAGES = {
  energy: { deg: 0, where: "North · Energy Guild", name: "The Circuit Bazaar", sprite: "Arbitos", beats: "Water",
    text: "Crystal spires and copper domes crackling with storm light. Energy players are quick and clever: lightning, storm and mind." },
  fire: { deg: 90, where: "East · Fire Guild", name: "The Kiln & the Ashen Quarter", sprite: "Onyx", beats: "Ground",
    text: "Black-stone forges over rivers of lava. Fire players hit hard and fast: flame, heat, forge and will." },
  ground: { deg: 180, where: "South · Ground Guild", name: "The Verdant Halls", sprite: "Seedagon", beats: "Energy",
    text: "Living-wood halls grown from giant roots. Ground players are steady and hard to move: earth, stone, wood and growth." },
  water: { deg: 270, where: "West · Water Guild", name: "The Coral Libraries", sprite: "Fernad", beats: "Fire",
    text: "Coral towers and libraries with waterfalls pouring off the island's edge. Water players heal and adapt: tide, healing and flow." },
};
function initWorld() {
  const world = document.querySelector("[data-world]");
  if (!world) return;
  const needle = world.querySelector("[data-needle]");
  const v = (k) => world.querySelector(`[data-v="${k}"]`);
  Object.keys(VILLAGES).forEach((g) => { const i = new Image(); i.src = `${ROOT5.cdn}/art/v2/village-${g}-800.webp`; });
  let turn = 180;
  const show = (g) => {
    const d = VILLAGES[g];
    turn += ((d.deg - turn) % 360 + 540) % 360 - 180;   // rotate the short way round
    needle.style.transform = `rotate(${turn}deg)`;
    world.querySelectorAll("[data-guild]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.guild === g)));
    const img = v("img");
    img.style.opacity = "0";
    setTimeout(() => {
      img.src = `${ROOT5.cdn}/art/v2/village-${g}.webp`;
      img.alt = `${d.name}, the ${g} guild village`;
      img.onload = () => { img.style.opacity = "1"; };
    }, 180);
    v("where").textContent = d.where; v("name").textContent = d.name; v("text").textContent = d.text;
    v("sprite").textContent = `Guild sprite: ${d.sprite}`; v("beats").textContent = `Strong against ${d.beats}`;
  };
  world.addEventListener("click", (e) => { const b = e.target.closest("[data-guild]"); if (b) show(b.dataset.guild); });
  needle.style.transform = `rotate(${turn}deg)`;
}

// ---------- 3D model viewer (model-viewer loads only when asked or scrolled near) ----------
function initViewer() {
  const viewer = document.querySelector("[data-viewer]");
  if (!viewer) return;
  const stage = viewer.querySelector("[data-stage]");
  let mv = null, current = "seedagon";
  const load = () => {
    if (mv) return;
    const s = document.createElement("script"); s.type = "module"; s.src = ROOT5.modelViewer; document.head.appendChild(s);
    mv = document.createElement("model-viewer");
    Object.entries({ src: `${ROOT5.cdn}/3d/${current}.glb?v=2`, alt: "3D model", "camera-controls": "", "auto-rotate": "",
      "rotation-per-second": "18deg", "shadow-intensity": "0.8", exposure: "1.1", "environment-image": "neutral",
      "interaction-prompt": "none", loading: "eager" }).forEach(([k, val]) => mv.setAttribute(k, val));
    mv.addEventListener("load", () => { stage.querySelector(".viewer-poster")?.remove(); });
    stage.querySelector("[data-load-3d]")?.remove();
    stage.appendChild(mv);
  };
  viewer.addEventListener("click", (e) => {
    if (e.target.closest("[data-load-3d]")) { load(); return; }
    const b = e.target.closest("[data-model]");
    if (!b) return;
    current = b.dataset.model;
    viewer.querySelectorAll("[data-model]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    viewer.querySelector("[data-vname]").textContent = b.dataset.name;
    viewer.querySelector("[data-vrole]").textContent = b.dataset.role;
    if (mv) mv.setAttribute("src", `${ROOT5.cdn}/3d/${current}.glb?v=2`); else load();
  });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { load(); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(stage);
  }
}

// ---------- Jupiter swap, fixed to ROOT5 ----------
function initSwap() {
  const box = document.getElementById("jupiter-plugin");
  if (!box) return;
  let tries = 0;
  const start = () => {
    if (!window.Jupiter) { if (tries++ < 40) setTimeout(start, 250); return; }
    box.innerHTML = "";
    window.Jupiter.init({
      displayMode: "integrated",
      integratedTargetId: "jupiter-plugin",
      containerStyles: { width: "100%", height: "560px", borderRadius: "10px", overflow: "hidden" },
      formProps: { initialInputMint: SOL_MINT, initialOutputMint: ROOT5.mint, fixedMint: ROOT5.mint, swapMode: "ExactIn" },
      branding: { name: "ROOT5 DAO", logoUri: `${location.origin}/layers/logo.jpg` },
    });
  };
  start();
}

loadMarket();
initWorld();
initViewer();
initSwap();
