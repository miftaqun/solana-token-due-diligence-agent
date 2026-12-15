"use strict";
/* Solana Token Due-Diligence Agent
   CoinGecko API (core) + Solana mainnet JSON-RPC (native).
   Every figure in the memo is tagged with the endpoint it came from.
   Missing/rate-limited data is reported as unavailable, never invented. */
const CG = "https://api.coingecko.com/api/v3";
const RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
  "https://solana.drpc.org",
];
const $ = (id) => document.getElementById(id);
const fmtUSD = (n) => n == null || !isFinite(n) ? "unavailable" :
  Math.abs(n) >= 1e9 ? "$" + (n/1e9).toFixed(2) + "B" :
  Math.abs(n) >= 1e6 ? "$" + (n/1e6).toFixed(2) + "M" :
  Math.abs(n) >= 1e3 ? "$" + (n/1e3).toFixed(2) + "K" :
  Math.abs(n) >= 0.01 ? "$" + n.toFixed(4) : "$" + n.toFixed(10).replace(/0+$/,"").replace(/\.$/,"");
const fmtPct = (n) => n == null || !isFinite(n) ? "unavailable" : (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const src = (t) => ` <span class="src">${esc(t)}</span>`;

function demoKey(){ return localStorage.getItem("cg_demo_key") || ""; }
async function cgGet(path){
  const headers = {accept:"application/json"};
  const k = demoKey(); if (k) headers["x-cg-demo-api-key"] = k;
  const r = await fetch(CG + path, {headers});
  if (!r.ok) throw new Error(`CoinGecko ${path.split("?")[0]} → HTTP ${r.status}`);
  return r.json();
}
async function rpc(method, params){
  let last;
  for (const url of RPCS){
    try{
      const r = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({jsonrpc:"2.0", id:1, method, params})});
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "RPC error");
      return {result:j.result, endpoint:url};
    }catch(e){ last = e; }
  }
  throw last || new Error("all Solana RPCs failed");
}

async function collect(addr){
  const out = {addr, fetched_at:new Date().toISOString(), errors:[], mode: demoKey() ? "demo-key" : "public"};
  const jobs = [
    ["contract", cgGet(`/coins/solana/contract/${addr}`)],
    ["token_price", cgGet(`/simple/token_price/solana?contract_addresses=${addr}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true&include_last_updated_at=true`)],
  ];
  if (demoKey()){
    jobs.push(["onchain_token", cgGet(`/onchain/networks/solana/tokens/${addr}`)]);
    jobs.push(["onchain_pools", cgGet(`/onchain/networks/solana/tokens/${addr}/pools?page=1`)]);
    jobs.push(["onchain_info", cgGet(`/onchain/networks/solana/tokens/${addr}/info`)]);
  }
  for (const [name, p] of jobs){
    try{ out[name] = await p; }catch(e){ out.errors.push(String(e.message || e)); }
  }
  // Solana native facts (sequential to be gentle on public RPCs)
  try{ const r = await rpc("getAccountInfo", [addr, {encoding:"jsonParsed"}]); out.mint = r.result; out.rpc_endpoint = r.endpoint; }
  catch(e){ out.errors.push("Solana RPC getAccountInfo: " + e.message); }
  try{ const r = await rpc("getTokenSupply", [addr]); out.supply = r.result; }
  catch(e){ out.errors.push("Solana RPC getTokenSupply: " + e.message); }
  try{ const r = await rpc("getTokenLargestAccounts", [addr]); out.largest = r.result; }
  catch(e){ out.errors.push("Solana RPC getTokenLargestAccounts: " + e.message); }
  return out;
}

async function snapshotFallback(addr){
  try{
    const r = await fetch("snapshot.json"); if (!r.ok) return null;
    const s = await r.json(); const t = s.tokens && s.tokens[addr];
    if (!t) return null;
    return {addr, fetched_at:s.generated_at, mode:"snapshot-fallback", errors:["Live CoinGecko calls failed or were rate-limited; showing the labeled build-time snapshot for this example token."],
      contract:t.contract, token_price:t.token_price};
  }catch{ return null; }
}

function analyse(d){
  const c = d.contract || {}, md = c.market_data || {}, tp = (d.token_price || {})[d.addr] || {};
  const price = md.current_price?.usd ?? tp.usd ?? null;
  const mcap = md.market_cap?.usd ?? tp.usd_market_cap ?? null;
  const vol = md.total_volume?.usd ?? tp.usd_24h_vol ?? null;
  const ch24 = md.price_change_percentage_24h ?? tp.usd_24h_change ?? null;
  const ch7 = md.price_change_percentage_7d ?? null, ch30 = md.price_change_percentage_30d ?? null;
  const athCh = md.ath_change_percentage?.usd ?? null;
  const volMcap = (vol != null && mcap) ? vol / mcap : null;

  const pools = (d.onchain_pools?.data || []).map(p => p.attributes || {});
  const topPool = pools.slice().sort((a,b) => (b.reserve_in_usd||0) - (a.reserve_in_usd||0))[0] || null;
  const totalReserve = pools.length ? pools.reduce((s,p) => s + (Number(p.reserve_in_usd)||0), 0) : null;
  const holders = d.onchain_info?.data?.attributes?.holders || null;

  const mintInfo = d.mint?.value?.data?.parsed?.info || null;
  const supply = d.supply?.value?.uiAmount ?? null;
  let top10 = null;
  if (d.largest?.value?.length && supply){
    top10 = d.largest.value.slice(0,10).reduce((s,a) => s + (a.uiAmount || 0), 0) / supply * 100;
  }
  const flags = [];
  if (mintInfo){
    flags.push(mintInfo.mintAuthority
      ? ["bad", `Mint authority is still live (${mintInfo.mintAuthority}) — supply can be inflated by that key.`]
      : ["ok", "Mint authority renounced (null) — no key can mint more supply."]);
    flags.push(mintInfo.freezeAuthority
      ? ["warn", `Freeze authority is live (${mintInfo.freezeAuthority}) — holder accounts can be frozen.`]
      : ["ok", "Freeze authority renounced (null)."]);
  } else flags.push(["warn", "Mint/freeze authority unavailable (Solana RPC did not answer) — check the mint on a Solana explorer before trusting it."]);
  if (top10 != null) flags.push(top10 > 50 ? ["bad", `Top-10 token accounts hold ${top10.toFixed(1)}% of supply — very concentrated (note: pool/treasury accounts may be included).`]
    : top10 > 25 ? ["warn", `Top-10 token accounts hold ${top10.toFixed(1)}% of supply — moderately concentrated (pool/treasury accounts may be included).`]
    : ["ok", `Top-10 token accounts hold ${top10.toFixed(1)}% of supply.`]);
  if (volMcap != null) flags.push(volMcap < 0.01 ? ["warn", `24h volume is only ${(volMcap*100).toFixed(2)}% of market cap — thin trading; exits may move the price.`]
    : ["ok", `24h volume / market cap = ${(volMcap*100).toFixed(2)}% — actively traded relative to size.`]);
  if (topPool) flags.push(Number(topPool.reserve_in_usd) < 50000
    ? ["bad", `Deepest pool reserve is ${fmtUSD(Number(topPool.reserve_in_usd))} (${esc(topPool.name||"pool")}) — shallow liquidity.`]
    : ["ok", `Deepest pool reserve ${fmtUSD(Number(topPool.reserve_in_usd))} (${esc(topPool.name||"pool")}); total across listed pools ${fmtUSD(totalReserve)}.`]);
  else if (!demoKey()) flags.push(["warn", "Pool-level liquidity not shown: CoinGecko onchain pool endpoints need a (free) Demo API key — add yours above. Volume/market-cap is used as the liquidity proxy meanwhile."]);
  if (athCh != null && athCh < -90) flags.push(["warn", `Price is ${athCh.toFixed(1)}% below its all-time high — either a deep drawdown or a faded cycle; momentum figures above show which way it is moving now.`]);
  if (!c.id) flags.push(["warn", "CoinGecko has no listed coin page for this mint (contract endpoint returned nothing) — typical for very new/long-tail tokens; treat every figure with extra care."]);

  // Transparent, rule-based attention score (not a buy/sell signal)
  let score = 50; const why = [];
  if (volMcap != null){ const s = volMcap > 0.1 ? 15 : volMcap > 0.03 ? 8 : volMcap < 0.005 ? -15 : 0; score += s; why.push(`liquidity proxy ${s>=0?"+":""}${s}`); }
  if (mintInfo){ const s = (mintInfo.mintAuthority ? -20 : 10) + (mintInfo.freezeAuthority ? -5 : 5); score += s; why.push(`authorities ${s>=0?"+":""}${s}`); }
  if (top10 != null){ const s = top10 > 50 ? -15 : top10 > 25 ? -5 : 5; score += s; why.push(`concentration ${s>=0?"+":""}${s}`); }
  if (ch7 != null){ const s = ch7 > 20 ? 5 : ch7 < -30 ? -10 : 0; score += s; why.push(`7d momentum ${s>=0?"+":""}${s}`); }
  score = Math.max(0, Math.min(100, score));

  return {c, price, mcap, vol, ch24, ch7, ch30, athCh, volMcap, topPool, totalReserve, holders,
          mintInfo, supply, top10, flags, score, why};
}

function render(d){
  const a = analyse(d), c = a.c;
  $("result").hidden = false;
  $("head").innerHTML = `<h2 style="margin-top:0">${c.image ? `<img src="${esc(c.image)}" width="28" height="28" alt="" style="vertical-align:-6px;border-radius:50%"> ` : ""}${esc(c.name || "Unknown token")} ${c.symbol ? "(" + esc(c.symbol.toUpperCase()) + ")" : ""}</h2>
    <div class="small">Mint <code>${esc(d.addr)}</code> · fetched ${esc(d.fetched_at)} · mode: ${esc(d.mode)}${c.market_cap_rank ? ` · CoinGecko rank #${c.market_cap_rank}` : ""}${c.categories?.length ? " · " + esc(c.categories.slice(0,4).join(", ")) : ""}</div>
    <p class="score"><b>Attention score: ${a.score}/100</b> <span class="small">(rule-based, from: ${esc(a.why.join(", ") || "insufficient data")}. A triage aid, not financial advice.)</span></p>`;
  const stat = (k,v,s,cls="") => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
  $("stats").innerHTML =
    stat("Price", fmtUSD(a.price), "CoinGecko contract / token_price") +
    stat("Market cap", fmtUSD(a.mcap), "CoinGecko") +
    stat("24h volume", fmtUSD(a.vol), "CoinGecko") +
    stat("24h / 7d / 30d", `${fmtPct(a.ch24)} / ${fmtPct(a.ch7)} / ${fmtPct(a.ch30)}`, "CoinGecko market_data", (a.ch24??0) >= 0 ? "up" : "down") +
    stat("From ATH", fmtPct(a.athCh), "CoinGecko ath_change_percentage") +
    stat("Vol / mcap", a.volMcap == null ? "unavailable" : (a.volMcap*100).toFixed(2) + "%", "derived: volume ÷ market cap") +
    stat("Pool reserve (top)", a.topPool ? fmtUSD(Number(a.topPool.reserve_in_usd)) : "needs Demo key", a.topPool ? esc(a.topPool.name||"") + " · CoinGecko onchain pools" : "CoinGecko onchain pools") +
    stat("Top-10 concentration", a.top10 == null ? "unavailable" : a.top10.toFixed(1) + "%", "Solana RPC largest accounts ÷ supply") +
    stat("Holders", a.holders?.count ?? "needs Demo key", "CoinGecko onchain token info") +
    stat("Supply (onchain)", a.supply == null ? "unavailable" : Number(a.supply).toLocaleString("en-US",{maximumFractionDigits:0}), "Solana RPC getTokenSupply");
  const name = c.name || "This token";
  $("memo").innerHTML =
    `<p>${esc(name)} trades at <b>${fmtUSD(a.price)}</b>${src("CoinGecko")} with a market cap of <b>${fmtUSD(a.mcap)}</b>${src("CoinGecko")} and <b>${fmtUSD(a.vol)}</b> of 24h volume${src("CoinGecko")} — a volume/market-cap ratio of <b>${a.volMcap==null?"unavailable":(a.volMcap*100).toFixed(2)+"%"}</b>${src("derived")}, which ${a.volMcap==null?"cannot be judged":a.volMcap<0.01?"signals thin trading":"signals active trading relative to its size"}.</p>` +
    `<p>Momentum: <b>${fmtPct(a.ch24)}</b> (24h), <b>${fmtPct(a.ch7)}</b> (7d), <b>${fmtPct(a.ch30)}</b> (30d)${src("CoinGecko market_data")}; the price sits <b>${fmtPct(a.athCh)}</b> from its all-time high${src("CoinGecko")}.</p>` +
    (a.topPool ? `<p>Onchain liquidity: deepest Solana pool <b>${esc(a.topPool.name||"")}</b> holds <b>${fmtUSD(Number(a.topPool.reserve_in_usd))}</b> reserve; listed pools total <b>${fmtUSD(a.totalReserve)}</b>${src("CoinGecko onchain pools")}.</p>` : "") +
    (a.holders?.count ? `<p>Holder base: <b>${Number(a.holders.count).toLocaleString()}</b> holders${a.holders.distribution_percentage?.top_10 ? `, top-10 share <b>${esc(a.holders.distribution_percentage.top_10)}%</b>` : ""}${src("CoinGecko onchain info")}.</p>` : "") +
    `<p>Solana mint facts: mint authority <b>${a.mintInfo ? (a.mintInfo.mintAuthority ? "LIVE" : "renounced") : "unavailable"}</b>, freeze authority <b>${a.mintInfo ? (a.mintInfo.freezeAuthority ? "LIVE" : "renounced") : "unavailable"}</b>${src("Solana RPC getAccountInfo")}; top-10 token accounts hold <b>${a.top10==null?"unavailable":a.top10.toFixed(1)+"%"}</b> of the <b>${a.supply==null?"unavailable":Number(a.supply).toLocaleString("en-US",{maximumFractionDigits:0})}</b> onchain supply${src("Solana RPC")}.</p>`;
  $("flags").innerHTML = a.flags.map(([lvl,t]) =>
    `<li class="flag-${lvl}">${lvl==="ok"?"✓":lvl==="warn"?"⚠":"✖"} ${esc(t)}</li>`).join("");
  $("sources").innerHTML =
    `Endpoints used: CoinGecko <code>/coins/solana/contract/{address}</code>, <code>/simple/token_price/solana</code>` +
    (demoKey() ? `, <code>/onchain/networks/solana/tokens/{address}</code>, <code>.../pools</code>, <code>.../info</code>` : ` (onchain pool/info endpoints need a free Demo key)`) +
    `; Solana JSON-RPC <code>getAccountInfo</code>, <code>getTokenSupply</code>, <code>getTokenLargestAccounts</code>.` +
    (d.errors.length ? `<br>Unavailable this run: ${esc(d.errors.join(" · "))}` : "") +
    `<br>Limits: public CoinGecko endpoints are rate-limited; Demo keys allow 30 calls/min. Top-10 concentration can include pool/treasury accounts. Prices are aggregated by CoinGecko and can lag thin pools. Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko</a>. Not financial advice.`;
  $("raw").textContent = JSON.stringify(d, null, 2);
  window._memoMd = `# Due-diligence memo — ${name} (${c.symbol||"?"})\nMint: ${d.addr}\nFetched: ${d.fetched_at} · mode: ${d.mode}\n\n` +
    $("memo").innerText + `\n\nFlags:\n` + a.flags.map(f=>"- "+f[1]).join("\n") +
    `\n\nAttention score: ${a.score}/100 (${a.why.join(", ")}). Sources: CoinGecko API + Solana RPC. Not financial advice.`;
}

async function run(){
  const addr = $("addr").value.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)){ $("status").textContent = "That does not look like a Solana mint address (base58, 32–44 chars)."; return; }
  $("run").disabled = true;
  const cacheKey = "dd:" + addr + ":" + (demoKey() ? "key" : "pub");
  try{
    const hit = JSON.parse(localStorage.getItem(cacheKey) || "null");
    if (hit && Date.now() - hit.t < 5*60*1000){
      $("status").textContent = "Showing cached result (<5 min old) to respect rate limits.";
      render(hit.d); return;
    }
  }catch{}
  $("status").textContent = "Agent working: querying CoinGecko + Solana RPC…";
  let d = await collect(addr);
  if (!d.contract && !d.token_price){
    const snap = await snapshotFallback(addr);
    if (snap) d = snap;
  }
  try{ localStorage.setItem(cacheKey, JSON.stringify({t:Date.now(), d})); }catch{}
  render(d);
  $("status").textContent = d.mode === "snapshot-fallback"
    ? "Live calls unavailable — showing labeled snapshot. Add a free Demo key or retry in a minute."
    : "Done. Every figure above is tagged with its source; raw JSON is available below.";
  $("run").disabled = false;
}
$("run").addEventListener("click", run);
document.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => { $("addr").value = b.dataset.addr; run(); }));
$("savekey").addEventListener("click", () => {
  const v = $("key").value.trim();
  if (v) localStorage.setItem("cg_demo_key", v); else localStorage.removeItem("cg_demo_key");
  $("keystate").textContent = v ? "Demo key saved in this browser only. Run again to fetch onchain pools." : "Key removed.";
});
$("keystate").textContent = demoKey() ? "A Demo key is saved in this browser." : "No Demo key saved — public-endpoint mode.";
$("copy").addEventListener("click", async () => { await navigator.clipboard.writeText(window._memoMd || ""); $("copy").textContent = "Copied ✓"; setTimeout(()=>$("copy").textContent="Copy memo as Markdown",1500); });
$("rawbtn").addEventListener("click", () => { $("raw").hidden = !$("raw").hidden; });
const q=new URLSearchParams(location.search).get("addr"); if(q) $("addr").value=q;
run();
