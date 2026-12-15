# Solana Token Due-Diligence Agent

**Live app:** https://solana-dd-agent.pages.dev/
**Track:** Superteam Earn — *Long Tail: AI Agents with CoinGecko Data* (AI Agents)
**Built:** 15 Dec 2026, during the hackathon window, by Digitalis.

Paste a Solana token mint address. The agent gathers CoinGecko market data
(and, with a free Demo key, CoinGecko onchain pool/token data) plus native
Solana mint and holder facts, then writes a short due-diligence memo in which
**every figure is tagged with the endpoint it came from**. If a source fails
or is rate-limited, the memo says *unavailable* — it never invents a number.

![BONK memo](https://solana-dd-agent.pages.dev/docs/screenshot-1-bonk.png)
![JUP memo](https://solana-dd-agent.pages.dev/docs/screenshot-2-jup.png)
![WIF memo](https://solana-dd-agent.pages.dev/docs/screenshot-3-wif.png)

> Screenshots were captured in a sandbox whose browser had no direct egress,
> so they show the labeled build-time snapshot fallback (real CoinGecko
> responses captured 2026-12-14 23:21 UTC, see `snapshot.json`). In a normal
> browser the same page fetches live data; the mode line at the top of the
> result always states which happened.

## How CoinGecko API is used

CoinGecko data is the core of the product — price, market cap, volume,
momentum, ATH drawdown, supply, categories, and (with a key) pool liquidity
and holder distribution all come from CoinGecko:

| Endpoint | Used for | Key needed |
|---|---|---|
| `GET /api/v3/coins/solana/contract/{address}` | identity, rank, categories, price, mcap, volume, 24h/7d/30d change, ATH, supply | No (public, rate-limited) |
| `GET /api/v3/simple/token_price/solana?contract_addresses=…` | price/mcap/volume cross-check by mint address | No (public, rate-limited) |
| `GET /api/v3/onchain/networks/solana/tokens/{address}` | onchain token data | Free Demo key |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/pools` | top Solana DEX pools, reserve (liquidity) per pool | Free Demo key |
| `GET /api/v3/onchain/networks/solana/tokens/{address}/info` | holder count + distribution when available | Free Demo key |

Verified live on 2026-12-14/15 from this build environment:
`ping`, `simple/price`, `simple/token_price/solana`, `coins/solana/contract/…`
and `search` return 200 without a key (CORS `*`, an 8-call burst all 200);
the `/onchain/*` endpoints return **401 "Requests without API key are not
allowed for this endpoint"** without a key. The complimentary Analyst key for
this track had to be claimed by 12 Dec, before we started, so the app is
designed around the free Demo tier (30 calls/min, 10k/month, no card): the
judge/user pastes their own Demo key into the page, it is stored only in
their browser's localStorage and sent only to `api.coingecko.com` as
`x-cg-demo-api-key`. **No API key is committed to this repo** (see
`.env.example`). Results are cached 5 minutes per token in the browser, and
a clearly labeled snapshot of three example tokens is the last-resort
fallback so a rate limit never shows a dead page.

Attribution: "Data by CoinGecko / Powered by CoinGecko API" with links is
shown in the app wherever figures appear.

## How Solana is used

Solana is native, not decorative:

- The input is a **Solana mint address**; all CoinGecko queries are scoped to
  the `solana` platform/network.
- The agent calls **Solana mainnet JSON-RPC** directly from the browser
  (`api.mainnet-beta.solana.com`, with public fallbacks):
  `getAccountInfo` (mint authority / freeze authority — can supply be
  inflated or accounts frozen?), `getTokenSupply` (true onchain supply), and
  `getTokenLargestAccounts` (top-10 concentration). These become risk flags
  in the memo.
- With a Demo key, CoinGecko onchain endpoints add the token's actual
  **Solana DEX pools** and reserve liquidity.

## The agent

Deterministic, auditable rules (no LLM hallucination surface) turn the data
into: a memo paragraph set with source tags, risk flags
(authorities, concentration, thin volume, shallow pools, deep ATH drawdown,
unlisted token), and a transparent 0–100 "attention score" whose components
are printed next to it. The full raw JSON behind every memo is one click
away, and the memo copies out as Markdown.

## Run it from zero

No build step, no dependencies — three static files plus the snapshot.

```bash
git clone https://github.com/miftaqun/solana-token-due-diligence-agent.git
cd solana-token-due-diligence-agent
python3 -m http.server 8000
# open http://localhost:8000 — BONK loads automatically
```

Optional, for pool-level liquidity: get a free Demo key at
https://www.coingecko.com/en/api/pricing (no card), paste it into the
"Optional: your free CoinGecko Demo API key" box in the page, run again.
For a headless deploy the key would go in `.env` (see `.env.example`);
the static app itself never embeds one.

Try: BONK `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`,
JUP `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`,
WIF `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm`,
or any Solana mint via `?addr=<mint>`.

## Honest limits

- Public CoinGecko endpoints are rate-limited; without a Demo key there is
  no pool-reserve figure (volume/market-cap is the labeled proxy).
- Top-holder endpoints are Analyst-tier on CoinGecko; holder count/
  distribution appears only when the key's plan returns it. Solana RPC
  top-10 concentration can include pool/treasury accounts — the memo says so.
- Public Solana RPCs throttle aggressively; the agent tries three endpoints
  and reports *unavailable* rather than guessing.
- Very new tokens may have no CoinGecko coin page; the memo flags that.
- Not financial advice. The score is a triage aid with printed components.

## Files

- `index.html`, `style.css`, `app.js` — the whole app (vanilla JS).
- `snapshot.json` — labeled build-time CoinGecko responses for BONK/JUP/WIF,
  used only as fallback.
- `docs/` — screenshots.
- `.env.example` — key placeholder (no real keys anywhere).
