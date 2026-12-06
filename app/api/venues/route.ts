import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Cross-venue perp data from free public endpoints (no key):
//  - OKX public REST: funding rate + open interest for SOL/BTC/ETH USDT-SWAP
//  - Liquid State free agent JSON: BTC/ETH/SOL funding, OI, 24h liquidations
// Binance/Bybit are geo-blocked from some regions, so they are intentionally
// NOT hard dependencies here; OKX + Liquid State cover the same signal.
//
// Liquid State is a single free feed, so it must never be a single point of
// failure for the liquidations panel / alert leg: the route keeps the last
// successful payload in memory and, when the live fetch fails (after one
// retry), serves that last-good payload with explicit stale markers
// (stale=true, lastGoodAt, ageSec). Numbers are never extrapolated or
// invented — a stale payload is the feed's own last real reading, labelled
// with its age. Only when no reading has ever succeeded does the panel get
// liquidStateError.

type LsPayload = Record<string, unknown>;

let okxCache: { at: number; rows: Record<string, unknown>[] } | null = null;
let lsLastGood: { at: number; data: LsPayload } | null = null;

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

async function getOkx(): Promise<Record<string, unknown>[]> {
  if (okxCache && Date.now() - okxCache.at < 30_000) return okxCache.rows;
  const rows: Record<string, unknown>[] = [];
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
        rows.push({
          symbol,
          venue: "OKX",
          fundingRate8hPct:
            f?.fundingRate != null ? Number(f.fundingRate) * 100 : null,
          fundingAprPct:
            f?.fundingRate != null ? Number(f.fundingRate) * 100 * 1095 : null,
          nextFundingTime: f?.fundingTime
            ? new Date(Number(f.fundingTime)).toISOString()
            : null,
          openInterestUsd: o?.oiUsd != null ? Number(o.oiUsd) : null,
          openInterestContracts: o?.oi != null ? Number(o.oi) : null,
        });
      } catch (e) {
        rows.push({ symbol, venue: "OKX", error: String(e) });
      }
    })
  );
  okxCache = { at: Date.now(), rows };
  return rows;
}

function shapeLs(ls: Record<string, any>): LsPayload {
  // Verified shape (6 Dec 2026): assets[] have lastPrice,
  // fundingRatePct (percent per 8h), openInterestUsd, longAccountPct;
  // liquidations are a market total in liq24h, not per asset.
  return {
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
}

async function getLiquidState(): Promise<{
  data?: LsPayload;
  error?: string;
}> {
  // Fresh enough: reuse the last good reading inside the cache window.
  if (lsLastGood && Date.now() - lsLastGood.at < 30_000) {
    return { data: { ...lsLastGood.data, stale: false, ageSec: 0 } };
  }
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ls = await fetchJson(
        "https://www.liquidstate.tech/api/agent/market-state"
      );
      const data = shapeLs(ls);
      lsLastGood = { at: Date.now(), data };
      return { data: { ...data, stale: false, ageSec: 0 } };
    } catch (e) {
      lastErr = e;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  // Live feed failed twice: fall back to the last good reading, labelled.
  if (lsLastGood) {
    const ageSec = Math.round((Date.now() - lsLastGood.at) / 1000);
    return {
      data: {
        ...lsLastGood.data,
        stale: true,
        ageSec,
        lastGoodAt: new Date(lsLastGood.at).toISOString(),
      },
    };
  }
  return { error: String(lastErr) };
}

export async function GET() {
  const out: Record<string, unknown> = {
    fetchedAt: new Date().toISOString(),
    sources: [
      "OKX public REST (funding-rate, open-interest)",
      "Liquid State free agent API (liquidstate.tech/api/agent/market-state)",
    ],
  };
  out.okx = await getOkx();
  const ls = await getLiquidState();
  if (ls.data) out.liquidState = ls.data;
  else out.liquidStateError = ls.error;
  return NextResponse.json(out);
}
