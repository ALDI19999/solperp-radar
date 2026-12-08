import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  extractOkxDetails,
  isValidSnapshotFile,
  pickLiquidState,
  sumOkxOrders,
  type SnapshotFile,
} from "../../../lib/liquidation-fallback";
// Build-time bundled snapshot: public/ files are served as static assets
// and are NOT present in the serverless function's filesystem, so the
// fs.readFile fallback below silently returns null in production — every
// cold instance with a failed live fetch used to answer liquidStateError
// and blank the panel. Importing the snapshot bundles a copy into the
// function, so the fallback leg actually exists on Vercel. The file is
// refreshed by scripts/fetch-last-good.mjs (same script the scheduled
// workflow runs); a redeploy picks up the fresh copy.
import bundledSnapshot from "../../../public/last-good.json";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Cross-venue perp data from free public endpoints (no key):
//  - OKX public REST: funding rate + open interest for SOL/BTC/ETH USDT-SWAP
//  - Liquid State free agent JSON: BTC/ETH/SOL funding, OI, 24h liquidations
// Binance/Bybit are geo-blocked from some regions, so they are intentionally
// NOT hard dependencies here; OKX + Liquid State cover the same signal.
//
// Liquid State is a single free feed, so it must never be a single point of
// failure for the liquidations panel / alert leg. The fallback chain is:
//   1. live fetch (2 attempts),
//   2. in-memory last-good reading,
//   3. persistent snapshot file public/last-good.json (refreshed every
//      10 min by .github/workflows/last-good.yml; survives cold starts),
//   4. liquidStateError — only when no reading has ever succeeded.
// Every served stale reading is labelled (stale=true, lastGoodAt, ageSec,
// source). Numbers are never extrapolated or invented — a stale payload is
// the feed's own last real reading, labelled with its age.
//
// Second liquidation source: OKX public liquidation-orders (no key).
// Verified live 8 Dec 2026: the endpoint does NOT accept `instId`
// (HTTP 400, code 50015); the working form is instType=SWAP + uly=SOL-USD
// (BTC-USD / ETH-USD) + state=filled, returning data[0].details with
// bkPx/sz per order. One page per asset covers only the recent filled
// orders (~16-22h back at probe time), so the aggregation is labelled
// "OKX only — partial coverage" with ordersCount + observed window —
// it is NOT global liquidations and must never be presented as such.
// LS_API_URL exists only so the LS-dead fallback can be simulated in
// tests/staging; production uses the default Liquid State URL.

type LsPayload = Record<string, unknown>;

const LS_URL =
  process.env.LS_API_URL ??
  "https://www.liquidstate.tech/api/agent/market-state";

let okxCache: { at: number; rows: Record<string, unknown>[] } | null = null;
let lsLastGood: { at: number; data: LsPayload } | null = null;
let snapshotCache: { at: number; snapshot: SnapshotFile | null } | null = null;
let okxLiqCache: { at: number; data: Record<string, unknown> } | null = null;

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
      const ls = await fetchJson(LS_URL);
      const data = { ...shapeLs(ls), source: "live" };
      lsLastGood = { at: Date.now(), data };
      return { data: { ...data, stale: false, ageSec: 0 } };
    } catch (e) {
      lastErr = e;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  // Live feed failed twice: in-memory last-good, then the persistent
  // snapshot file, both labelled stale. Only when all three are empty
  // does the panel get an error instead of a number.
  const snapshot = await readPersistentLastGood();
  return pickLiquidState({
    live: null,
    memory: lsLastGood,
    snapshot: snapshot
      ? { at: Date.parse(snapshot.fetchedAt), data: shapeLs(snapshot.data) }
      : null,
    now: Date.now(),
    error: String(lastErr),
  });
}

// Persistent last-good snapshot: public/last-good.json is deployed with
// the app (it lives in public/, refreshed every 10 min by the GitHub
// Action). Re-read at most once a minute so a fresh snapshot commit is
// picked up without a restart. A corrupt file parses to null, never to
// a served number.
//
// Production caveat: public/ is served as static assets and is NOT in
// the serverless function's filesystem, so the fs read below returns
// null on Vercel. The build-time bundled import (bundledSnapshot) is
// the fallback that actually survives — it is validated the same way.
async function readPersistentLastGood(): Promise<SnapshotFile | null> {
  if (snapshotCache && Date.now() - snapshotCache.at < 60_000) {
    return snapshotCache.snapshot;
  }
  let snapshot: SnapshotFile | null = null;
  try {
    const raw = await fs.readFile(
      path.join(process.cwd(), "public", "last-good.json"),
      "utf8"
    );
    const parsed: unknown = JSON.parse(raw);
    if (isValidSnapshotFile(parsed)) snapshot = parsed;
  } catch {
    snapshot = null;
  }
  if (!snapshot && isValidSnapshotFile(bundledSnapshot)) {
    snapshot = bundledSnapshot as SnapshotFile;
  }
  snapshotCache = { at: Date.now(), snapshot };
  return snapshot;
}

const OKX_LIQ = [
  { symbol: "SOL", uly: "SOL-USD" },
  { symbol: "BTC", uly: "BTC-USD" },
  { symbol: "ETH", uly: "ETH-USD" },
];

// Second liquidation source: OKX public liquidation-orders. Sums sz*bkPx
// over the single page of recent filled orders per asset. OKX failures
// never block the Liquid State leg — they surface as
// okxLiquidationsError and the field is omitted.
async function getOkxLiquidations(): Promise<{
  data?: Record<string, unknown>;
  error?: string;
}> {
  if (okxLiqCache && Date.now() - okxLiqCache.at < 60_000) {
    return { data: okxLiqCache.data };
  }
  const perAsset: Record<string, unknown> = {};
  let totalUsd = 0;
  let anyOk = false;
  let lastErr = "";
  await Promise.all(
    OKX_LIQ.map(async ({ symbol, uly }) => {
      try {
        const j = await fetchJson(
          `https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=${uly}&state=filled`
        );
        const details = extractOkxDetails(j);
        if (!details) {
          throw new Error("unexpected OKX liquidation response shape");
        }
        const s = sumOkxOrders(details);
        perAsset[symbol] = {
          totalUsd: s.totalUsd,
          ordersCount: s.ordersCount,
          windowStart: s.windowStart,
          windowEnd: s.windowEnd,
        };
        totalUsd += s.totalUsd;
        anyOk = true;
      } catch (e) {
        lastErr = String(e);
      }
    })
  );
  if (!anyOk) return { error: lastErr || "OKX liquidation fetch failed" };
  const data: Record<string, unknown> = {
    totalUsd,
    perAsset,
    asOf: new Date().toISOString(),
    venue: "OKX",
    coverage:
      "OKX only — partial coverage (single page of recent filled orders per asset, not global liquidations)",
  };
  okxLiqCache = { at: Date.now(), data };
  return { data };
}

export async function GET() {
  const out: Record<string, unknown> = {
    fetchedAt: new Date().toISOString(),
    sources: [
      "OKX public REST (funding-rate, open-interest)",
      "Liquid State free agent API (liquidstate.tech/api/agent/market-state)",
      "OKX public liquidation-orders (second liquidation source, OKX-only)",
      "persistent last-good snapshot (public/last-good.json, Liquid State's own last reading)",
    ],
  };
  out.okx = await getOkx();
  const ls = await getLiquidState();
  if (ls.data) out.liquidState = ls.data;
  else out.liquidStateError = ls.error;
  const okxLiq = await getOkxLiquidations();
  if (okxLiq.data) out.okxLiquidations24h = okxLiq.data;
  else out.okxLiquidationsError = okxLiq.error;
  return NextResponse.json(out);
}
