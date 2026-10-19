// ROOT5 PFP generator: layered art on a canvas, plus an optional AI restyle of the finished combo.
// Mounts on every [data-pfp] element (the home page section and /pfp.html share this file).
(() => {
  const LAYERS = ["background", "body", "head", "sunglasses", "hair"];
  const OPTIONAL = new Set(["sunglasses", "hair", "head"]);
  // A restyle costs a 10 ROOT5 burn from the visitor's Solana wallet. The burn carries a memo with a
  // random nonce; the Worker checks it on-chain and opens a credit for one finished restyle.
  // Painters are tried in order: our Vercel API, which paints with Cloudflare Workers AI (shared daily allowance), then the public
  // FLUX.1 Kontext Space on Hugging Face, called from the visitor's own browser so it uses that visitor's
  // free GPU allowance. Prompts are fixed here and in the Worker; no free text.
  const API = "https://pfp-ai-vercel.vercel.app/api";   // Vercel functions (kept off Cloudflare Workers to save its request budget)
  const MINT = "AZEqLUaeDb3u6FnGVcLakprwgmk6bD3GPGzNXBZ1pump";
  const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
  const DECIMALS = 6, BURN = 10;
  const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
  const WEB3 = "https://cdn.jsdelivr.net/npm/@solana/web3.js@1.98.4/lib/index.iife.min.js";
  const CREDIT_KEY = "root5-pfp-credit";
  const HF_SPACE = "black-forest-labs/FLUX.1-Kontext-Dev";
  const GRADIO_CLIENT = "https://cdn.jsdelivr.net/npm/@gradio/client@2.7.1/dist/browser.js";
  const KEEP = "Keep the same character, face, pose, colours, hair and accessories as the reference image. Square profile picture, centred, no text, no letters, no watermark.";
  const PROMPTS = {
    card: "Repaint as polished fantasy trading-card art with a glowing green Aether aura and an enchanted forest background, painterly 3D style.",
    guild_ground: "Repaint as a Ground Guild warrior: golden leaf armour, living-wood details, mossy floating island behind, warm light.",
    guild_fire: "Repaint as a Fire Guild warrior: obsidian and ember armour, lava glow and sparks behind.",
    guild_water: "Repaint as a Water Guild mage: coral and pearl robes, waterfalls and blue lanterns behind.",
    guild_energy: "Repaint as an Energy Guild mage: copper and crystal gear crackling with yellow lightning, storm sky behind.",
    pixel: "Redraw as crisp 32-bit pixel art, retro game sprite style, clean dark background.",
    anime: "Redraw in a clean anime cel-shaded style with bold outlines and a soft gradient background.",
    neon: "Redraw as a cyberpunk neon portrait, glowing green and violet rim light, dark city bokeh behind.",
  };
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

  const scripts = {};
  const loadScript = (src) => scripts[src] || (scripts[src] = new Promise((res, rej) => {
    const el = document.createElement("script"); el.src = src; el.onload = res; el.onerror = rej; document.head.appendChild(el);
  }));
  async function rpc(method, params) {
    for (const url of RPCS) {
      try {
        const d = await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
        if (!d.error) return d.result;
      } catch { /* next RPC */ }
    }
    throw new Error("Couldn't reach Solana. Try again in a moment.");
  }
  const post = async (path, body) => {
    const r = await fetch(API + path, body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return [r.status, await r.json().catch(() => ({}))];
  };
  const getCredit = () => { try { return JSON.parse(localStorage.getItem(CREDIT_KEY) || "null"); } catch { return null; } };
  const setCredit = (c) => { try { c ? localStorage.setItem(CREDIT_KEY, JSON.stringify(c)) : localStorage.removeItem(CREDIT_KEY); } catch { /* private mode: credit lives only in memory */ } };

  // Injected Solana wallets. On a phone without one, offer to reopen this page inside a wallet's browser.
  function findWallets() {
    const w = window, out = [];
    const phantom = w.phantom?.solana?.isPhantom ? w.phantom.solana : w.solana?.isPhantom ? w.solana : null;
    if (phantom) out.push(["Phantom", phantom]);
    if (w.solflare?.isSolflare) out.push(["Solflare", w.solflare]);
    if (w.backpack?.isBackpack) out.push(["Backpack", w.backpack]);
    return out;
  }
  function b58(bytes) {   // base58 for a 64-byte signature
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = 0n; for (const x of bytes) n = n * 256n + BigInt(x);
    let out = ""; while (n > 0n) { out = A[Number(n % 58n)] + out; n /= 58n; }
    for (const x of bytes) { if (x !== 0) break; out = "1" + out; }
    return out;
  }
  const short = (pk) => `${pk.slice(0, 4)}…${pk.slice(-4)}`;

  async function burnTx(provider, owner, onStep) {
    await loadScript(WEB3);
    const { PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram } = window.solanaWeb3;
    // The wallet's standard (associated) ROOT5 account. Public RPCs refuse owner-wide token lookups from browsers.
    const [ata] = PublicKey.findProgramAddressSync([new PublicKey(owner).toBytes(), new PublicKey(TOKEN_PROGRAM).toBytes(), new PublicKey(MINT).toBytes()],
      new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"));
    const acct = (await rpc("getAccountInfo", [ata.toBase58(), { encoding: "jsonParsed", commitment: "confirmed" }])).value;
    const have = Number(acct?.data?.parsed?.info?.tokenAmount?.uiAmount || 0);
    if (have < BURN) throw new Error(`This wallet needs at least ${BURN} ROOT5 (it has ${have.toLocaleString()}). Buy some below, then try again.`);
    const best = { pubkey: ata.toBase58() };
    const nonce = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
    const ownerKey = new PublicKey(owner);
    const data = new Uint8Array(10);   // SPL Token BurnChecked: [15, amount u64 LE, decimals]
    data[0] = 15; new DataView(data.buffer).setBigUint64(1, BigInt(BURN) * 10n ** BigInt(DECIMALS), true); data[9] = DECIMALS;
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 60000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50000 }),
      new TransactionInstruction({ programId: new PublicKey(TOKEN_PROGRAM), data, keys: [
        { pubkey: new PublicKey(best.pubkey), isSigner: false, isWritable: true },
        { pubkey: new PublicKey(MINT), isSigner: false, isWritable: true },
        { pubkey: ownerKey, isSigner: true, isWritable: false },
      ] }),
      new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), data: new TextEncoder().encode(`root5-pfp:${nonce}`), keys: [{ pubkey: ownerKey, isSigner: true, isWritable: false }] }),
    );
    const { blockhash, lastValidBlockHeight } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]).then((r) => r.value);
    tx.recentBlockhash = blockhash; tx.feePayer = ownerKey;
    onStep(`Approve the burn of ${BURN} ROOT5 in your wallet…`);
    let signature;
    if (provider.signAndSendTransaction) {
      const r = await provider.signAndSendTransaction(tx);
      signature = typeof r === "string" ? r : r?.signature;
      if (typeof signature !== "string") signature = b58(signature);   // some wallets return raw bytes
    } else {   // wallet without sign-and-send: sign, then send it ourselves
      const signed = await provider.signTransaction(tx);
      signature = await rpc("sendTransaction", [btoa(String.fromCharCode(...signed.serialize())), { encoding: "base64", preflightCommitment: "confirmed" }]);
    }
    const credit = { signature, nonce, owner, at: Date.now() };
    setCredit(credit);   // saved before confirmation, so a reload never loses a burn
    onStep("Burning… waiting for Solana to confirm.");
    for (let i = 0; i < 60; i++) {
      const st = (await rpc("getSignatureStatuses", [[signature]])).value[0];
      if (st?.err) { setCredit(null); throw new Error("The burn failed on-chain, so nothing was spent."); }
      if (st && /confirmed|finalized/.test(st.confirmationStatus)) return credit;
      if ((await rpc("getBlockHeight", [{ commitment: "confirmed" }])) > lastValidBlockHeight) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    // Before giving up, ask the Worker, which looks the transaction up directly, so a landed burn is never dropped.
    const [status] = await post("/redeem", { signature, nonce });
    if (status === 200) return credit;
    if (status !== 409) setCredit(null);
    throw new Error(status === 409 ? "The burn hasn't confirmed yet. It's saved: press the button again in a minute." : "The burn didn't go through, so nothing was spent. Try again.");
  }

  async function redeem(credit, onStep) {
    onStep("Checking the burn…");
    for (let i = 0; i < 10; i++) {
      const [status, d] = await post("/redeem", { signature: credit.signature, nonce: credit.nonce });
      if (status === 200 && d.used) { setCredit(null); throw new Error("That burn has already paid for a restyle. Burn again for another."); }
      if (status === 200) return;
      // A transaction that hasn't landed 5 minutes after sending never will (its blockhash expired), so nothing was burned.
      if (d.retry && Date.now() - (credit.at || 0) > 5 * 60 * 1000) { setCredit(null); throw new Error("That burn never went through, so nothing was spent. Try again."); }
      if (!d.retry && status !== 503) { setCredit(null); throw new Error(d.error || "The burn couldn't be checked."); }
      await new Promise((r) => setTimeout(r, 2500));
    }
    throw new Error("Solana is slow right now. Your burn is saved: press the button again to use it.");
  }

  function save(href, name) {
    const a = document.createElement("a"); a.download = name; a.href = href; document.body.appendChild(a); a.click(); a.remove();
  }

  async function mount(root) {
    const $ = (sel) => root.querySelector(sel);
    const canvas = $("[data-pfp-canvas]"), ctx = canvas.getContext("2d");
    const status = $("[data-pfp-status]");
    const selected = {};
    let tab = LAYERS[0], aiStyle = STYLES[0][0];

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
    // Wallet + burn gate
    const walletBox = $("[data-ai-wallet]");
    let provider = null, owner = null;
    function renderWallet() {
      if (!walletBox) return;
      walletBox.replaceChildren();
      const credit = getCredit();
      const line = document.createElement("p"); line.className = "muted";
      if (owner) {
        line.textContent = `Connected: ${short(owner)}.`;
        const off = document.createElement("button"); off.type = "button"; off.className = "btn btn-ghost btn-sm"; off.textContent = "Disconnect";
        off.onclick = async () => { try { await provider.disconnect?.(); } catch { /* ignore */ } provider = owner = null; renderWallet(); };
        walletBox.append(line, off);
      } else {
        const found = findWallets();
        line.textContent = found.length ? "Connect a Solana wallet holding at least 10 ROOT5." : "You need a Solana wallet holding at least 10 ROOT5.";
        walletBox.append(line);
        const row = document.createElement("div"); row.className = "cta-row wallet-row";
        for (const [name, p] of found) {
          const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-ghost btn-sm"; b.textContent = `Connect ${name}`;
          b.onclick = async () => {
            try { const r = await p.connect(); provider = p; owner = (r?.publicKey || p.publicKey).toString(); renderWallet(); }
            catch { aiMsg.textContent = "The wallet didn't connect."; }
          };
          row.append(b);
        }
        if (!found.length) {
          const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
          for (const [name, href] of [["Open in Phantom", `https://phantom.app/ul/browse/${here}?ref=${ref}`], ["Open in Solflare", `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`]]) {
            const a = document.createElement("a"); a.className = "btn btn-ghost btn-sm"; a.href = href; a.textContent = name; row.append(a);
          }
        }
        walletBox.append(row);
      }
      aiBtn.disabled = !owner && !credit;
      aiBtn.textContent = credit ? "Restyle (burn already paid)" : `Burn ${BURN} ROOT5 and restyle`;
    }

    async function viaRoot5(blob, credit) {
      const body = new FormData();
      body.append("image", blob, "pfp.png"); body.append("style", aiStyle);
      body.append("signature", credit.signature); body.append("nonce", credit.nonce);
      const [status, d] = await post("/customize", body);
      if (status === 402) { setCredit(null); const e = new Error(d.error); e.final = true; throw e; }
      if (status !== 200 || !d.image) throw new Error(d.error || "ROOT5's painter couldn't finish that one.");
      return d.image;
    }
    async function viaHuggingFace(blob) {
      const { Client, handle_file } = await import(GRADIO_CLIENT);
      const app = await Client.connect(HF_SPACE);
      const res = await app.predict("/infer", {
        input_image: handle_file(blob), prompt: `${PROMPTS[aiStyle]} ${KEEP}`,
        seed: 0, randomize_seed: true, guidance_scale: 2.5, steps: 20,
      });
      const url = res?.data?.[0]?.url;
      if (!url) throw new Error("The Hugging Face painter returned nothing.");
      return URL.createObjectURL(await (await fetch(url)).blob());   // same-origin blob, so Download works
    }
    async function customize() {
      aiBtn.disabled = true;
      const step = (t) => { aiMsg.textContent = t; };
      try {
        let credit = getCredit();
        if (!credit) {
          if (!owner) { step("Connect your wallet first."); return; }
          credit = await burnTx(provider, owner, step);
        }
        await redeem(credit, step);
        const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
        const painters = [["ROOT5's painter", "about 10–20 seconds", (b) => viaRoot5(b, credit)],
          ["the Hugging Face painter", "about 20–40 seconds", async (b) => { const img = await viaHuggingFace(b); await post("/consume", { signature: credit.signature, nonce: credit.nonce }); return img; }]];
        for (const [i, [name, wait, run]] of painters.entries()) {
          step(`${i ? "That one's busy, so trying " : "Burn confirmed. Painting with "}${name}… ${wait}.`);
          try {
            showResult(await run(blob));
            setCredit(null);
            step(`Done. ${BURN} ROOT5 burned for good. Download it, or burn again for another style.`);
            return;
          } catch (e) { console.warn(name, e); if (e.final) throw e; }
        }
        step("All the painters are busy right now. Your burn is saved: press the button again later to use it.");
      } catch (e) {
        step(e?.code === 4001 || /reject/i.test(e?.message || "") ? "You cancelled in your wallet. Nothing was burned." : e.message);
      } finally {
        renderWallet();
      }
    }

    $("[data-pfp-random]").onclick = randomize;
    $("[data-pfp-download]").onclick = () => save(canvas.toDataURL("image/png"), "root5-pfp.png");
    if (aiBtn) {
      aiBtn.onclick = customize;
      renderWallet();
      setTimeout(renderWallet, 800);   // some wallets inject a moment after page load
      $("[data-ai-download]").onclick = () => { const src = result.querySelector("img").src; save(src, `root5-pfp-${aiStyle}.${src.startsWith("data:image/jpeg") ? "jpg" : "webp"}`); };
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
