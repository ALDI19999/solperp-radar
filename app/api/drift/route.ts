import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Live perp markets from the OKX public REST API (no key, verified
// reachable): mark price, funding rate, open interest for SOL/BTC/ETH
// USDT-SWAP. This route is deliberately named /api/drift for the
// frontend, but its data source is OKX. The on-chain Drift read is NOT
// deferred anymore: it lives in /api/onchain (driftLegacy) and proved
// Drift Protocol v2 PAUSED — AMM frozen at slot 410,366,402 with last
// recorded oracle $83.95. See BUILD-LOG.md (v2) and README
// ("Verify it yourself").

const OKX = [
  { symbol: "SOL", instId: "SOL-USDT-SWAP" },
  { symbol: "BTC", instId: "BTC-USDT-SWAP" },
  { symbol: "ETH", instId: "ETH-USDT-SWAP" },
];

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

export async function GET() {
  if (cache && Date.now() - cache.at < 20_000) {
    return NextResponse.json(cache.body);
  }

  const out: Record<string, unknown> = {
    source: "OKX public REST (ticker, funding-rate, open-interest) — no key",
    note: "Venue data from OKX. On-chain Drift v2 read lives in /api/onchain (driftLegacy): program PAUSED, AMM frozen at slot 410,366,402, last oracle $83.95 — NOT live prices.",
    fetchedAt: new Date().toISOString(),
  };

  const markets: Record<string, unknown>[] = [];
  await Promise.all(
    OKX.map(async ({ symbol, instId }) => {
      try {
        const [ticker, fr, oi] = await Promise.all([
          fetchJson(`https://www.okx.com/api/v5/market/ticker?instId=${instId}`),
          fetchJson(
            `https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`
          ),
          fetchJson(
            `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`
          ),
        ]);
        const t = ticker?.data?.[0];
        const f = fr?.data?.[0];
        const o = oi?.data?.[0];
        const mark = t?.last != null ? Number(t.last) : null;
        const funding8h = f?.fundingRate != null ? Number(f.fundingRate) : null;
        markets.push({
          symbol,
          market: `${symbol}-PERP`,
          marketIndex: null,
          markPrice: mark,
          oraclePrice: null,
          basisPct: null,
          fundingRateHourlyPct:
            funding8h != null ? (funding8h * 100) / 8 : null,
          fundingAprPct: funding8h != null ? funding8h * 100 * 1095 : null,
          openInterestLongUsd: null,
          openInterestShortUsd: null,
          openInterestTotalUsd:
            o?.oiUsd != null
              ? Number(o.oiUsd)
              : o?.oiCcy != null && mark != null
                ? Number(o.oiCcy) * mark
                : null,
          openInterestContracts: o?.oi != null ? Number(o.oi) : null,
          nextFundingTime: f?.fundingTime
            ? new Date(Number(f.fundingTime)).toISOString()
            : null,
          volume24hUsd: t?.volCcy24h != null ? Number(t.volCcy24h) : null,
        });
      } catch (e) {
        markets.push({ symbol, market: `${symbol}-PERP`, error: String(e) });
      }
    })
  );

  out.markets = markets.sort((a, b) => {
    const order = ["SOL", "BTC", "ETH"];
    return order.indexOf(a.symbol as string) - order.indexOf(b.symbol as string);
  });
  out.count = markets.filter((m) => !m.error).length;
  if (out.count === 0) {
    return NextResponse.json(out, { status: 502 });
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
