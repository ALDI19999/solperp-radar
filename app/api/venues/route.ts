import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Cross-venue perp data from free public endpoints (no key):
//  - OKX public REST: funding rate + open interest for SOL/BTC/ETH USDT-SWAP
//  - Liquid State free agent JSON: BTC/ETH/SOL funding, OI, 24h liquidations
// Binance/Bybit are geo-blocked from some regions, so they are intentionally
// NOT hard dependencies here; OKX + Liquid State cover the same signal.

let cache: { at: number; body: unknown } | null = null;

async function fetchJson(url: string, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

const OKX = [
  { symbol: "SOL", instId: "SOL-USDT-SWAP" },
  { symbol: "BTC", instId: "BTC-USDT-SWAP" },
  { symbol: "ETH", instId: "ETH-USDT-SWAP" },
];

export async function GET() {
  if (cache && Date.now() - cache.at < 30_000) {
    return NextResponse.json(cache.body);
  }
  const out: Record<string, unknown> = {
    fetchedAt: new Date().toISOString(),
    sources: [
      "OKX public REST (funding-rate, open-interest)",
      "Liquid State free agent API (liquidstate.tech/api/agent/market-state)",
    ],
  };

  // OKX funding + OI
  const okxRows: Record<string, unknown>[] = [];
  await Promise.all(
    OKX.map(async ({ symbol, instId }) => {
      try {
        const [fr, oi] = await Promise.all([
          fetchJson(
            `https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`
          ),
          fetchJson(
            `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`
          ),
        ]);
        const f = fr?.data?.[0];
        const o = oi?.data?.[0];
        okxRows.push({
          symbol,
          venue: "OKX",
          fundingRate8hPct:
            f?.fundingRate != null ? Number(f.fundingRate) * 100 : null,
          fundingAprPct:
            f?.fundingRate != null ? Number(f.fundingRate) * 100 * 1095 : null,
          nextFundingTime: f?.fundingTime
            ? new Date(Number(f.fundingTime)).toISOString()
            : null,
          openInterestUsd:
            o?.oiUsd != null ? Number(o.oiUsd) : null,
          openInterestContracts: o?.oi != null ? Number(o.oi) : null,
        });
      } catch (e) {
        okxRows.push({ symbol, venue: "OKX", error: String(e) });
      }
    })
  );
  out.okx = okxRows;

  // Liquid State market state (BTC/ETH/SOL funding, OI, liquidations)
  try {
    const ls = await fetchJson(
      "https://www.liquidstate.tech/api/agent/market-state"
    );
    // Verified shape (6 Dec 2026): assets[] have lastPrice,
    // fundingRatePct (percent per 8h), openInterestUsd, longAccountPct;
    // liquidations are a market total in liq24h, not per asset.
    out.liquidState = {
      asOf: ls?.as_of ?? null,
      citation: ls?.citation ?? null,
      regime: ls?.regime?.label ?? null,
      liquidations24h: ls?.liq24h
        ? {
            totalUsd: ls.liq24h.totalNotional ?? null,
            longPct: ls.liq24h.longPct ?? null,
            topAsset: ls.liq24h.topAsset ?? null,
          }
        : null,
      assets: (ls?.assets ?? []).map((a: Record<string, unknown>) => ({
        symbol: a.symbol,
        price: a.lastPrice ?? null,
        change24hPct: null,
        fundingRate8hPct:
          a.fundingRatePct != null ? Number(a.fundingRatePct) : null,
        openInterestUsd:
          a.openInterestUsd != null ? Number(a.openInterestUsd) : null,
        longAccountPct:
          a.longAccountPct != null ? Number(a.longAccountPct) : null,
        nextFundingTime: a.nextFundingTime
          ? new Date(Number(a.nextFundingTime)).toISOString()
          : null,
      })),
    };
  } catch (e) {
    out.liquidStateError = String(e);
  }

  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
