# SolPerp Radar — Solana Perps Risk Radar

Live liquidation, margin, funding-rate and open-interest monitor for Solana
perpetuals. Built during the Solana **Perps and Prediction Markets**
hackathon (1–8 Dec 2026).

**Live demo:** https://solperp-radar.vercel.app
**Hackathon:** https://hackathons.solana.com/hackathons/perps-and-prediction-markets

## The problem

Perp traders on Solana lose money to liquidations they never see coming.
Existing liquidation maps (Kingfisher, Coinglass) are paywalled or
CEX-only; nothing free shows **Solana-native** perp risk — Drift's
on-chain markets, Pyth oracle price, and funding — in one read-only view.

## What it does

- **Live SOL price** from the Pyth oracle (the same feed Drift uses) +
  24h change/volume from CoinGecko, with a session sparkline.
- **Perp markets, live**: SOL/BTC/ETH-PERP mark price, funding rate (per
  8h + APR) and open interest from the OKX public API.
- **Liquidation heatmap (model)**: estimated long/short liquidation
  pressure in 0.5% price bands ±10% around spot, from SOL-PERP open
  interest (OKX) and an explicit leverage mix. Labelled as a model — no
  venue publishes true liquidation levels for free, and we don't pretend
  otherwise.
- **Position risk calculator**: side, entry, leverage (1–50×), size →
  exact isolated-margin liquidation price, margin required, distance to
  liquidation, health gauge, P&L at ±5%. Formulas shown in the panel.
- **Funding by venue**: OKX public REST funding + OI for SOL/BTC/ETH,
  cross-checked with the Liquid State free agent API, which also supplies
  24h liquidations.
- **Chain health**: slot, TPS, epoch progress from the public mainnet RPC.

Read-only by design: no wallet connection, no keys, no signatures, no
transactions. Auto-refreshes every 15s; every panel shows its source and
fetch time, and a failed feed degrades to "last good data" instead of
invented numbers.

## Stack

Next.js 15 (App Router) + React 19, deployed on Vercel. Server routes
(`app/api/*`) proxy and cache the public sources so the frontend never
touches a rate limit directly:

| Route | Source |
|---|---|
| `/api/price` | Pyth Hermes + CoinGecko public API |
| `/api/drift` | OKX public REST (ticker, funding-rate, open-interest) |
| `/api/venues` | OKX public REST + Liquid State free agent API |
| `/api/chain` | Solana public mainnet RPC |

### On-chain Drift read (next step, 7 Dec polish)

The v1 markets panel uses OKX because the on-chain Drift path hit a real
blocker, documented honestly here instead of faked:

- The installed `@drift-labs/sdk` (2.163.0-beta.13) ships an IDL **newer
  than the deployed Drift program**: the PerpMarket account on mainnet is
  1216 bytes, the IDL computes 1240; the market name sits at offset 1000,
  not 1016. The bundled Anchor coder fails decoding (`Union.decode`,
  `Cannot read properties of null`) and `subscribe()` crashes the same
  way, so no SDK decode path works against the live program.
- The Drift public API (`mainnet-beta.api.drift.trade`) is unreachable
  from this build environment, as are Jupiter, Hyperliquid, Binance and
  Bybit — only Solana RPC, Pyth Hermes, CoinGecko, OKX and Liquid State
  are reachable here, so v1 is built strictly on verified sources.
- Next step: fetch the **deployed** program's IDL (or derive the true
  layout empirically from raw account bytes — the raw account fetch
  already works) and decode PerpMarket accounts manually, then add the
  on-chain Drift panel alongside OKX.

## Run locally

```bash
npm install
npm run dev   # http://localhost:3000
```

No environment variables, no keys, no paid services. Devnet SOL is not
needed — everything is read-only mainnet data.

## Methodology notes

- Funding APR = 8h rate × 1,095 (3 payments/day × 365), no compounding.
- Liquidation math (isolated margin, maintenance margin 0.5%):
  long liq = entry·(1−1/L)/(1−mm); short liq = entry·(1+1/L)/(1+mm).
- Heatmap leverage mix assumption: 5× 20%, 10× 30%, 20× 30%, 40× 15%,
  100× 5%, spread uniformly from spot to each bucket's liquidation
  distance. It is an estimate, not exchange data.

## Status

Built 6 Dec 2026, during the hackathon window. Free tier only — $0 spent.
