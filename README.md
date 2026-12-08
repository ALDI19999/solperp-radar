# SolPerp Radar — Solana Perps Risk Radar

**Non-custodial Solana Perps intelligence + Mainnet Memo Alert Blink (0 SOL moved).**
Zero custody — no funds held, no smart-contract drain risk; transparent
on-chain verification of every number; instant on-chain action via Solana
Blink. Live liquidation, margin, funding-rate and open-interest monitor for
Solana perpetuals. Built during the Solana **Perps and Prediction Markets**
hackathon (1–8 Dec 2026).

**Verified Mainnet Human Tx:** [`4GiTgYRM2L8zP324kzEbpNYBkvnx4ufo74TuBtK1B8m3q9uD56cPariMX5xaFTcty3ZP5nY6kpxPGxikMfeUcuuj`](https://explorer.solana.com/tx/4GiTgYRM2L8zP324kzEbpNYBkvnx4ufo74TuBtK1B8m3q9uD56cPariMX5xaFTcty3ZP5nY6kpxPGxikMfeUcuuj) (slot 479,082,237, signer HgtQdWHa1JkgRofLAWBugUi7pGD96YdjPhqfFDWNG66x, 0 SOL transferred, 5,000 lamport fee, read-back confirmed)
**Devnet Test Tx:** [`5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm`](https://explorer.solana.com/tx/5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm?cluster=devnet) (slot 530,649,011)

**Live demo:** https://solperp-radar.vercel.app

**Code:** https://github.com/ALDI19999/solperp-radar
**Demo video (v4, 110s):** https://youtu.be/_WJ_ENbxyu0
**Hackathon:** https://hackathons.solana.com/hackathons/perps-and-prediction-markets

## 60-Second Judge Verification Path

| Step | What to verify | Direct link |
|---|---|---|
| 1 | Live dashboard + expandable On-Chain Proof & Methodology strip (mainnet slot, Velocity 1,560-byte PerpMarket decode, Jupiter stale-oracle guardrail) | https://solperp-radar.vercel.app |
| 2 | 1-Click Mainnet Wallet Risk Check — real Velocity positions decoded from raw bytes, zero signing; shareable via `?wallet=` | https://solperp-radar.vercel.app/?wallet=DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3 |
| 3 | Blink liquidation alert — Mainnet Memo record only, 0 SOL transferred, ~0.000005 SOL network fee, no push/email delivery; Devnet free test mode available — + on-chain Memo status read-back with explorer links | https://solperp-radar.vercel.app/alert |
| 4 | Methodology honesty: live mainnet data vs frozen Drift v2 (slot 410,366,402, no risk score) vs stale-labelled Liquid State history; read-only & non-custodial throughout | This README, "Methodology" + proof strip on the dashboard |

## Live today vs roadmap

**Live today (verified on the public deployment, 85/85 unit tests):**
Velocity + Jupiter Perpetuals + Pyth push-feed decoded from Solana
mainnet raw bytes; Wallet Risk Check with shareable `?wallet=` links and
zero signing; liquidation-alert Blink defaulting to a mainnet-beta Memo
record (0 SOL transferred, ~0.000005 SOL fee) with a free devnet test
mode and signer-verified read-back. Verified end-to-end proof on record:
devnet Memo tx
[`5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm`](https://explorer.solana.com/tx/5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm?cluster=devnet)
(slot 530,649,011) — labelled devnet, not mainnet. Verified mainnet human signature: slot 479,082,237, read back on-chain.

**Live Mainnet Proof (Tx Hash):** [`4GiTgYRM2L8zP324kzEbpNYBkvnx4ufo74TuBtK1B8m3q9uD56cPariMX5xaFTcty3ZP5nY6kpxPGxikMfeUcuuj`](https://solscan.io/tx/4GiTgYRM2L8zP324kzEbpNYBkvnx4ufo74TuBtK1B8m3q9uD56cPariMX5xaFTcty3ZP5nY6kpxPGxikMfeUcuuj) (slot 479,082,237)

**Roadmap (not live, not claimed):** push/email delivery for alerts,
more venues and markets, historical risk charts, and a hosted indexer
fallback if public RPC limits bite.

## Security & risk summary

- **Liquidation model:** risk scores use survival leverage and the
  closest-case liquidation price per position; cross-margin collateral
  is explicitly not assessed, and frozen Drift v2 positions get no score
  rather than a fabricated one.
- **Oracle guardrails:** stale Jupiter custody oracles are flagged and
  excluded from USD valuation; Pyth prices carry their on-chain age;
  frozen/stale feeds are labelled with their age, never shown as live.
- **RPC:** public mainnet RPC with per-call timeouts and honest
  degraded states; the Blink defaults to mainnet-beta and only touches
  devnet when `?cluster=devnet` is explicitly chosen.
- **Custody:** read-only and non-custodial — no wallet connection, keys,
  or fund movement anywhere; the only transaction is the optional Memo
  record the user signs themselves.

## Dashboard screenshots

![Main dashboard](docs/screenshots/solperp-dashboard-main.png)

*Main dashboard (screenshot 7 Dec 2026; Jupiter/Pyth/Phoenix, Wallet Risk Check and Blink panels were added 8 Dec).*

![Decoded perp markets and risk calculator](docs/screenshots/solperp-dashboard-market.png)

*Decoded perp markets and the position risk calculator.*

![Liquidation heatmap and funding rates](docs/screenshots/solperp-dashboard-chain.png)

*Liquidation heatmap and funding rates.*

## The problem

Perp traders on Solana lose money to liquidations they never see coming.
Existing liquidation maps (Kingfisher, Coinglass) are paywalled or
CEX-only; nothing free shows **Solana-native** perp risk — the on-chain
markets of Velocity (Drift's successor), its recorded oracle prices, and
funding pressure — in one dashboard view. This dashboard even caught a
venue-level event most traders missed: Drift itself pausing, visible
only in its frozen on-chain state.

## What it does

- **Live SOL price** from the Pyth SOL/USD push-feed account read
  on-chain from Solana mainnet RPC (Hermes HTTP used to be the source —
  it answers 401 without an API key since Aug 2026) + 24h change/volume
  from CoinGecko, with a session sparkline, cross-checked against the
  oracle value recorded on-chain (next bullet).
- **On-chain perps — Velocity, decoded live from Solana itself**:
  SOL/BTC/ETH/HYPE/ZEC-PERP oracle price, mark/bid/ask TWAPs, funding
  premium (mark vs oracle TWAP), open interest long/short, user counts
  and the market's own margin parameters (initial/maintenance margin,
  max leverage) — read directly from the venue's PerpMarket program
  accounts via public RPC and decoded from raw bytes. No venue API in
  between. Velocity is the live successor of Drift Protocol v2 (see the
  venue-health note in the panel: legacy Drift paused in Apr 2026 and
  its on-chain state is frozen — the radar shows that too, labelled as
  frozen, never as live data).
- **On-chain perps — Jupiter Perpetuals (JLP), second live venue**:
  the JLP pool (AUM) and its six Custody accounts (SOL/ETH/BTC/USDC/
  USDT/JupUSD) decoded from raw bytes — pool owned/locked per asset,
  utilization, long borrowed USD, total short open interest, short
  average price, max leverage, and a borrow APR derived from the
  on-chain jump-rate curve + utilization. Each custody's own Pyth
  oracle account is read too (a stale oracle is flagged and its price
  is never used for USD values). **Phoenix** SOL/USDC is read via the
  Phoenix SDK, and reported honestly: its book
  is effectively dead (87% spread on 8 Dec 2026), shown only as a
  venue-health signal, never as a live price source.
- **Risk alert strip**: fires only when an explicit threshold breaks —
  on-chain mark premium ±0.10%, 24h liquidations $1.0M / $5.0M, a
  modelled liquidation cluster ≥ $250K within ±3% of spot, or on-chain
  AMM state older than ~5 minutes.
- **Perp markets, live (CEX reference)**: SOL/BTC/ETH-PERP last price,
  funding rate (per 8h + APR) and open interest from the OKX public API.
- **Liquidation heatmap (model)**: estimated long/short liquidation
  pressure in 0.5% price bands ±10% around spot, from SOL-PERP open
  interest (OKX) and an explicit leverage mix. Labelled as a model — no
  venue publishes true liquidation levels for free, and we don't pretend
  otherwise.
- **Position risk calculator**: side, entry, leverage (1–50×), size →
  exact isolated-margin liquidation price, margin required, distance to
  liquidation, health gauge, P&L at ±5%. Formulas shown in the panel.
  The calculation is **shareable**: its state lives in the URL
  (`?side=&entry=&lev=&size=`), and a "copy risk summary" button exports
  it as one line of text — a user action that needs no wallet and keeps
  the read-only design intact.
- **Funding — OKX + Liquid State cross-check**: OKX public REST funding
  + OI for SOL/BTC/ETH, cross-checked against the independent Liquid
  State free agent API, which also supplies 24h liquidations. Those are
  the only two funding sources; both are named wherever their numbers
  appear (no unlabelled "multi-venue" claim).
- **Wallet Risk Check**: paste any Solana address to read its Drift +
  Velocity User accounts (sub-accounts 0–2) directly on-chain, decode
  open perp positions, and score liquidation risk per position against
  the live oracle mark. No wallet connection or signing; cross-margin
  collateral is explicitly not assessed, and frozen Drift positions are
  left unscored.
- **Liquidation-alert Blink (mainnet-beta default, devnet free test)**:
  an optional Solana Action that records a watched wallet +
  24h-liquidation threshold in one signed SPL Memo transaction
  (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`). **Mainnet Memo record
  only — 0 SOL transferred, ~0.000005 SOL network fee, no push/email
  delivery; Devnet free test mode available.** The on-chain record is
  the subscription, and the status endpoint reads it back with Solscan /
  Solana Explorer links.
- **Chain health**: slot, TPS, epoch progress from the public mainnet RPC.

The dashboard itself is read-only: no wallet connection, keys, signatures
or transactions. The one explicit exception is the optional Blink above:
a single signed Memo transaction (mainnet-beta by default at ~0.000005 SOL
network fee, or devnet free test mode with faucet SOL), 0 SOL transferred,
non-custodial. Auto-refreshes every 15s; data panels name their sources and the
time-sensitive panels show fetch/as-of times. A failed feed degrades to
labelled "last good data" instead of invented numbers.

## Stack

Next.js 15 (App Router) + React 19, deployed on Vercel. Server routes
(`app/api/*`) proxy and cache the public sources so the frontend never
touches a rate limit directly:

| Route | Source |
|---|---|
| `/api/price` | Pyth SOL/USD push-feed account read on-chain via mainnet RPC + CoinGecko 24h stats + OKX ticker fallback |
| `/api/onchain` | **Solana mainnet RPC — Velocity + Jupiter Perpetuals + Pyth push-oracle + Phoenix SOL/USDC book, decoded from raw bytes** |
| `/api/drift` | OKX public REST (ticker, funding-rate, open-interest) — CEX reference |
| `/api/venues` | OKX public REST + Liquid State free agent API + labelled last-good liquidation snapshot; OKX inverse-contract liquidation page is partial and converted as contracts × `ctVal` × `ctMult` |
| `/api/chain` | Solana public mainnet RPC |
| `/api/wallet-risk` | Solana mainnet RPC — Drift + Velocity User PDAs decoded from raw bytes |
| `/api/actions/alert` | Solana Action metadata + unsigned SPL Memo transaction builder (mainnet-beta default; `?cluster=devnet` free test) |
| `/api/actions/alert/status` | Memo subscription read-back from mainnet-beta RPC (default) or devnet RPC (`?cluster=devnet`), with explorer links |

### Liquidation-alert Blink — cluster parameter

One optional query parameter selects the cluster on every Blink surface
(`/alert`, `/api/actions/alert`, `/api/actions/alert/status`); it rides in
the Action href, which is plain Solana Actions:

- **Mainnet-Beta (default):** https://solperp-radar.vercel.app/alert —
  action endpoint `https://solperp-radar.vercel.app/api/actions/alert`
  (explicit form: `?cluster=mainnet-beta`). Status read-back:
  `https://solperp-radar.vercel.app/api/actions/alert/status?address=<signer>`.
- **Devnet free test mode:** https://solperp-radar.vercel.app/alert?cluster=devnet —
  action endpoint
  `https://solperp-radar.vercel.app/api/actions/alert?cluster=devnet`,
  status with `&cluster=devnet` added.

> **Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL network
> fee, no push/email delivery; Devnet free test mode available.**

The transaction is exactly one SPL Memo instruction
(`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), no account keys, no
lamport movement, non-custodial. Responses carry
`X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp,solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`,
`X-Action-Version` and CORS `*` on GET/POST/OPTIONS. Invalid
cluster/wallet/threshold/address input answers a clean 400 JSON error.
The devnet record below is the verified end-to-end proof; a mainnet
record is created only when a user signs one in their own wallet.

### On-chain decode — how it works, and the Drift → Velocity finding

The on-chain panel exists because of what the account bytes themselves
say:

- **Drift Protocol v2 is paused.** Its SOL-PERP PerpMarket account
  (1216 bytes) decodes cleanly with the program's *deployed* IDL
  (v2.150.0, fetched from the program's on-chain Anchor IDL account —
  the published SDK's IDL v2.163 computes 1240 bytes and its Anchor
  coder fails against the live program, which is why the naive SDK path
  "doesn't work"). The decoded state is **frozen**: the AMM last updated
  at slot 410,366,402 (Apr 2026), with a last recorded SOL oracle of
  $83.95. Drift paused in Apr 2026 and trading migrated to its successor
  — so the radar shows Drift only as a labelled frozen venue-health
  signal, never as live data.
- **Velocity is the live venue.** Velocity (program
  `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`) is Drift's successor.
  Its PerpMarket accounts (SOL/BTC/ETH/HYPE/ZEC-PERP) are decoded from
  raw bytes using offsets computed from the deployed program's IDL
  (Velocity SDK IDL v2.169.0): the computed layout totals exactly
  1560 bytes = the live account size, and the embedded market-name
  offset (424) matches the raw bytes. The route sanity-checks every
  market at runtime (account length, embedded name, market index) and
  reports a failed market as an error instead of inventing numbers.
  Decoded values were verified live on 6 Dec 2026: SOL oracle $58.84–
  $58.89 vs CoinGecko $58.93, AMM state only ~10 slots old.
- The Drift/Velocity public REST APIs are unreachable from this build
  environment (as are Jupiter, Hyperliquid, Binance and Bybit) — the
  RPC decode path is not a workaround, it is the most direct source
  there is: the program's own accounts.

## Verify it yourself (30 seconds, no trust in us required)

Every on-chain claim above can be re-checked against Solana itself:

- **Velocity program:** `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`
  ([Solscan](https://solscan.io/account/vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P))
- **PerpMarket accounts this app reads** (PDAs of the program above):
  - SOL-PERP `FDejXbUrSy6zayBCL5xuk2SXLHZgr8ppfFTLcHbyJorY`
    ([Solscan](https://solscan.io/account/FDejXbUrSy6zayBCL5xuk2SXLHZgr8ppfFTLcHbyJorY))
  - BTC-PERP `7s5WRWA3GahueLNfNb8bbVnHnxCssK5YjGCR3wP6Aa1t`
  - ETH-PERP `Bx7JoyYAmBLDPnEdQsPUEhs2dDu4Ga5PoW5BhhhAcChg`
  - HYPE-PERP `Sozrqx5wyAiRUQKJSmNTQisUT5sJJViK2L13nL9v46k`
  - ZEC-PERP `5rrUpt58QM7UiCXAsRXycFu2tCeNARSzjoMrpLde1JRd`
- **How:** call `getAccountInfo` for any of those accounts on any public
  Solana RPC. The account is exactly **1560 bytes**; the market name sits
  at byte offset 424; the oracle price (i64, 1e6 precision) at offset 848.
  Those offsets come from the program's deployed IDL (Velocity SDK IDL
  v2.169.0) — if the layout did not match the live bytes, the name check
  would fail, and this app reports that as an error instead of guessing.
- **Cross-check snapshot (verified live, 6 Dec 2026):** read at slot
  478,132,243, the Velocity SOL-PERP on-chain oracle was **$58.893**
  while CoinGecko showed **$58.93** — a **0.07%** difference. The AMM
  state was ~8–25 slots old at read time.
- **Drift frozen state (verify the same way):** legacy Drift program
  `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`, SOL-PERP account
  `8UJgxaiQx5nTrdDgph5FiahMmzduuLTLf5WmsPegYA6W` (1216 bytes, deployed
  IDL v2.150.0). Its AMM last updated at slot **410,366,402** (Apr 2026)
  with a last recorded SOL oracle of **$83.95** — the on-chain proof that
  the protocol is paused, not a claim we ask you to take on faith.

## Claims → evidence → status

| Claim | Evidence | Status |
|---|---|---|
| Velocity PerpMarket state is decoded live from raw program accounts — no venue API | Layout from the deployed IDL (Velocity SDK v2.169.0) totals exactly 1560 bytes = the live account size; market name at offset 424; every market sanity-checked at runtime (length, name, index) and reported as an error, never guessed, when a check fails | ✅ Verified live 6 Dec 2026 |
| The on-chain oracle tracks the real market price | At slot 478,132,243: Velocity SOL-PERP oracle **$58.893** vs CoinGecko **$58.93** (0.07% apart); AMM state ~8–25 slots old | ✅ Verified 6 Dec 2026 |
| Legacy Drift Protocol v2 is paused | Its SOL-PERP AMM last updated at slot **410,366,402** (Apr 2026) with last recorded oracle **$83.95**, decoded with the *deployed* Drift IDL v2.150.0 (1216-byte layout = account size) | ✅ Verified from account bytes |
| Implied funding APR for Velocity markets | Derived on-page from the on-chain premium: hourly ≈ premium/24, APR ≈ premium × 365 (Drift-family estimator) | ⚠️ Estimate — labelled as an estimate in the UI; not the venue's recorded funding rate (not decoded) |
| 24h liquidation totals | Liquid State free agent API; if the feed drops, the panel serves its last good reading with an explicit stale timestamp instead of going blank or inventing a number | ⚠️ Degraded live 8 Dec 2026: Liquid State stopped publishing `liq24h`, so the panel shows its last good reading with age + timestamp; degradation path implemented + labelled |
| Liquidation heatmap | Model: OKX SOL-PERP open interest × an explicit leverage mix (5× 20%, 10× 30%, 20× 30%, 40× 15%, 100× 5%); if OI is unavailable the bands show shares only, and mid-session outages fall back to the last good OI with its age shown | ⚠️ Model — labelled as a model in the UI and here; no venue publishes true liquidation levels for free |
| Funding rates | OKX public REST + independent Liquid State cross-check — the only two sources, named wherever their numbers appear | ✅ Live |
| All eight API routes serve real data on the public deployment | `/api/price`, `/api/chain`, `/api/drift`, `/api/onchain`, `/api/venues`, `/api/wallet-risk`, `/api/actions/alert`, `/api/actions/alert/status` returned HTTP 200 at https://solperp-radar.vercel.app in the 8 Dec 2026 production check (wallet-risk and alert-status require a valid address parameter) | ✅ Verified live 8 Dec 2026 |
| A pasted wallet address returns its real perp positions + risk score — read-only | `GET /api/wallet-risk?address=…` derives Drift + Velocity User PDAs (sub-accounts 0–2) and decodes positions from raw bytes (layouts from the deployed IDLs: Drift User 4376, Velocity User 4496). Live demo wallet `DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3`: 3 live Velocity positions, worst risk 69/100 HIGH, notional $5,003, net P&L −$571 (slot 478,752,244, 8 Dec 2026). No wallet connect, no signing, no transaction | ✅ Verified live 8 Dec 2026 on the public deployment |
| Jupiter Perpetuals (JLP) is a second live on-chain venue | Pool + 6 Custody accounts decoded from raw bytes (Carbon decoder 3.0.0 layouts); slot 478,753,724: JLP AUM **$579.5M**, SOL custody owned $284.5M / locked $20.7M (util 7.3%), long borrowed $15.3M, short OI $6.7M, borrow APR 12.3% (derived from jump-rate curve) | ✅ Verified live 8 Dec 2026 on the public deployment |
| Pyth SOL/USD is read on-chain, not from Hermes | Push-feed PriceUpdateV2 account `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` (PDA [shard 0, feed id], owner = receiver `rec5EKMGg…`); slot 478,753,724: Pyth **$59.139** vs CoinGecko spot $59.22 (**−0.14%**), vs Velocity SOL oracle $59.149 (**+0.02%**); publish_time 35s old | ✅ Verified live 8 Dec 2026 on the public deployment |
| Phoenix SOL/USDC book is reported honestly, not as a live price | Canonical market `4DoNfFBf…` (highest sequence number of 13 SOL/USDC markets): best bid $52.49 / best ask $133.82, spread **87.3%**, mid 57.5% away from Pyth — status STALE_BOOK, venue-health signal only | ✅ Verified live 8 Dec 2026 (book really is dead; other 12 SOL/USDC markets empty or joke books) |
| Liquidation-alert Blink records and reads back a subscription | Devnet Memo transaction `5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm` (slot 530,649,011); production status endpoint returned “Alert subscription confirmed” for the $250,000 threshold on 8 Dec 2026. Mainnet-beta is now the default mode (0 SOL transferred, ~0.000005 SOL fee) with devnet as free test; verified mainnet human tx slot 479,082,237 is claimed above. No push/email delivery is claimed | ✅ Verified live 8 Dec 2026 |
| Decode offsets and liquidation formulas are correct | 85 unit tests (`npm test`) run against the same `lib/` functions the app imports — no test-only copies | ✅ 85/85 passing |
| The demo video shows the real product | Video v4 (110s) recorded from the live dashboard incl. Wallet Risk Check and mainnet Blink: https://youtu.be/_WJ_ENbxyu0 | ✅ Live on YouTube |

## Tests

```bash
npm test   # 85 unit tests, Node's built-in runner, no extra dependencies
```

**85/85 passing** (verified 8 Dec 2026). The suite covers the places
where a silent error would become a wrong number on a judge's screen:
the Velocity PerpMarket decode offsets (`tests/velocity.test.ts` builds
a synthetic 1560-byte account byte-by-byte at the IDL offsets — name,
oracle/TWAP prices, funding premium, signed-i128 open interest, margin
ratios, slot-age), the liquidation math the calculator and heatmap
actually call (`tests/liqmath.test.ts` — long/short liquidation prices,
distance curves, leverage-mix distribution, band construction, and the
null-OI path that must show shares without inventing dollar values),
and the wallet User-account decode + position-risk math
(`tests/user.test.ts` — synthetic Velocity 4496-byte and Drift 4376-byte
User accounts at the deployed-IDL offsets, entry/P&L/survival-leverage
numbers checked against the live demo wallet's real positions),
the Pyth PriceUpdateV2 decode (`tests/pyth.test.ts` — Full/Partial
verification layouts, live SOL/USD values), the Jupiter Custody + Pool
decode (`tests/jupiter.test.ts` — live SOL custody values, utilization
and jump-rate borrow APR), and the Phoenix book summary
(`tests/phoenix.test.ts` — LIVE/THIN/STALE_BOOK thresholds, live
8 Dec 2026 book values), the liquidation-feed fallback chain
(`tests/venues-fallback.test.ts` — stale snapshot retention when the
live feed returns a null total), and the Blink alert memo/status logic
(`tests/blink-alert.test.ts`, `tests/cluster-alert.test.ts` — cluster parsing, exact disclosure, explorer links, signer-verified read-back on both clusters, strict address/signature validation), and RPC timeout bounds
(`tests/timeout.test.ts`).
The production code and the tests import the same functions from
`lib/velocity.ts`, `lib/liqmath.ts`, `lib/user.ts`, `lib/pyth.ts`,
`lib/jupiter.ts` and `lib/phoenix.ts` — there is no test-only copy.

## Run locally

Requires Node.js 22.6+ (the test suite uses Node's TypeScript stripping).

```bash
npm install
npm test
npm run dev   # http://localhost:3000
```

No environment variables, keys or paid services are required for the
dashboard. Signing the optional liquidation-alert Blink Memo costs
~0.000005 SOL network fee on mainnet-beta, or faucet SOL in devnet free
test mode; 0 SOL is transferred either way.

## Methodology notes

- Funding APR = 8h rate × 1,095 (3 payments/day × 365), no compounding.
- Liquidation math (isolated margin, maintenance margin 0.5%):
  long liq = entry·(1−1/L)/(1−mm); short liq = entry·(1+1/L)/(1+mm).
- Heatmap leverage mix assumption: 5× 20%, 10× 30%, 20× 30%, 40× 15%,
  100× 5%, spread uniformly from spot to each bucket's liquidation
  distance. It is an estimate, not exchange data.

## Status

Built 6 Dec 2026, during the hackathon window; on-chain Velocity panel,
risk alert strip and 60-second guide added the same day. Wallet Risk
Check, Jupiter + Pyth on-chain venue, Phoenix venue-health signal and
the liquidation-alert Blink were added and deployed on 8 Dec 2026
(mainnet-beta Memo default + devnet free test mode). Free tier only —
$0 spent by the app; a user who signs the mainnet Memo pays their own
~0.000005 SOL network fee.

> Wallet scanner note: a brand-new *.vercel.app subdomain not yet allowlisted can trigger a false-positive scam warning in Solflare Mobile. The raw instruction is exactly one SPL Memo (program `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), 0 SOL transferred — verify via POST `/api/actions/alert` JSON and mainnet read-back `/api/actions/alert/status`.
