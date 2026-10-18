// ROOT5 PFP generator: layered art on a canvas, plus an optional AI restyle of the finished combo.
// Mounts on every [data-pfp] element (the home page section and /pfp.html share this file).
(() => {
  const LAYERS = ["background", "body", "head", "sunglasses", "hair"];
  const OPTIONAL = new Set(["sunglasses", "hair", "head"]);
  const AI_URL = "https://root5-pfp-ai.admins-1ea.workers.dev/customize";
  const TURNSTILE_SITEKEY = "0x4AAAAAAFavHC2gwjLSF3Z4";
  const STYLES = [
    ["card", "Fantasy card"], ["guild_ground", "Ground guild"], ["guild_fire", "Fire guild"], ["guild_water", "Water guild"],
    ["guild_energy", "Energy guild"], ["pixel", "Pixel art"], ["anime", "Anime"], ["neon", "Neon"],
  ];
  const cache = {};
  const load = (src) => cache[src] || (cache[src] = new Promise((res) => {
    const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); img.src = src;
  }));
  let layerList = null;
  async function detectAll() {
    if (layerList) return layerList;
    layerList = {};
    for (const type of LAYERS) {
      const found = [];
      for (let i = 1; i <= 50; i++) {
        const src = `/layers/${type}/${type}${i}.png`;
        if (!(await load(src))) break;
        found.push({ id: i, src });
      }
      layerList[type] = found;
    }
    return layerList;
  }

  let turnstileReady = null;
  function loadTurnstile() {
    if (!turnstileReady) turnstileReady = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.onload = () => res(window.turnstile); s.onerror = rej; document.head.appendChild(s);
    });
    return turnstileReady;
  }

  function save(href, name) {
    const a = document.createElement("a"); a.download = name; a.href = href; document.body.appendChild(a); a.click(); a.remove();
  }

  async function mount(root) {
    const $ = (sel) => root.querySelector(sel);
    const canvas = $("[data-pfp-canvas]"), ctx = canvas.getContext("2d");
    const status = $("[data-pfp-status]");
    const selected = {};
    let tab = LAYERS[0], aiStyle = STYLES[0][0], widgetId = null, token = "";

    async function render() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const type of LAYERS) {
        const id = selected[type];
        if (!id) continue;
        const img = await load(layerList[type].find((x) => x.id === id).src);
        if (img) ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      showResult(null);
    }
    function drawTabs() {
      const el = $("[data-pfp-tabs]"); el.innerHTML = "";
      for (const type of LAYERS) {
        if (!layerList[type].length) continue;
        const b = document.createElement("button");
        b.className = "tab"; b.type = "button"; b.setAttribute("role", "tab"); b.textContent = type;
        b.setAttribute("aria-selected", String(type === tab));
        b.onclick = () => { tab = type; drawTabs(); drawOptions(); };
        el.appendChild(b);
      }
    }
    function drawOptions() {
      const el = $("[data-pfp-options]"); el.innerHTML = "";
      const list = OPTIONAL.has(tab) ? [{ id: 0, src: null }, ...layerList[tab]] : layerList[tab];
      for (const item of list) {
        const b = document.createElement("button");
        b.className = "opt"; b.type = "button";
        b.setAttribute("aria-pressed", String((selected[tab] || 0) === item.id));
        b.setAttribute("aria-label", item.id ? `${tab} ${item.id}` : `No ${tab}`);
        if (item.src) { const i = document.createElement("img"); i.src = item.src; i.alt = ""; i.loading = "lazy"; b.appendChild(i); }
        else b.textContent = "None";
        b.onclick = () => { selected[tab] = item.id; drawOptions(); render(); };
        el.appendChild(b);
      }
    }
    function randomize() {
      for (const type of LAYERS) {
        const list = layerList[type];
        if (!list.length) continue;
        selected[type] = OPTIONAL.has(type) && Math.random() < 0.25 ? 0 : list[Math.floor(Math.random() * list.length)].id;
      }
      drawOptions(); render();
    }

    // AI restyle
    const result = $("[data-ai-result]"), aiMsg = $("[data-ai-msg]"), aiBtn = $("[data-ai-go]");
    function showResult(src) {
      if (!result) return;
      result.hidden = !src;
      if (src) result.querySelector("img").src = src;
    }
    const chips = $("[data-ai-styles]");
    if (chips) {
      for (const [key, label] of STYLES) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "tab"; b.textContent = label; b.dataset.style = key;
        b.setAttribute("aria-pressed", String(key === aiStyle));
        b.onclick = () => { aiStyle = key; chips.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); };
        chips.appendChild(b);
      }
    }
    async function ensureWidget() {
      if (widgetId !== null) return;
      const ts = await loadTurnstile();
      widgetId = ts.render($("[data-ai-check]"), {
        sitekey: TURNSTILE_SITEKEY, theme: "dark", size: "flexible",
        callback: (t) => { token = t; aiBtn.disabled = false; },
        "expired-callback": () => { token = ""; aiBtn.disabled = true; },
      });
    }
    async function customize() {
      if (!token) { aiMsg.textContent = "Complete the human check first."; return; }
      aiBtn.disabled = true; aiMsg.textContent = "Painting… this takes about 10–20 seconds.";
      try {
        const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
        const body = new FormData();
        body.append("image", blob, "pfp.png"); body.append("style", aiStyle); body.append("token", token);
        const r = await fetch(AI_URL, { method: "POST", body });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.image) throw new Error(data.error || "The AI couldn't finish that one.");
        showResult(data.image); aiMsg.textContent = "Done. Download it, or pick another style and try again.";
      } catch (e) {
        aiMsg.textContent = e.message;
      } finally {
        token = ""; if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
      }
    }

    $("[data-pfp-random]").onclick = randomize;
    $("[data-pfp-download]").onclick = () => save(canvas.toDataURL("image/png"), "root5-pfp.png");
    if (aiBtn) {
      aiBtn.disabled = true;
      aiBtn.onclick = customize;
      $("[data-ai-open]").addEventListener("toggle", (e) => { if (e.target.open) ensureWidget().catch(() => { aiMsg.textContent = "The human check couldn't load."; }); });
      $("[data-ai-download]").onclick = () => save(result.querySelector("img").src, `root5-pfp-${aiStyle}.jpg`);
    }

    await detectAll();
    const total = LAYERS.reduce((n, t) => n + layerList[t].length, 0);
    status.textContent = `${total} layer options loaded.`;
    tab = LAYERS.find((t) => layerList[t].length) || LAYERS[0];
    drawTabs(); randomize();
  }

  const start = () => document.querySelectorAll("[data-pfp]").forEach((el) => {
    if ("IntersectionObserver" in window && el.dataset.pfpLazy !== undefined) {
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); mount(el); } }, { rootMargin: "400px" });
      io.observe(el);
    } else mount(el);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
