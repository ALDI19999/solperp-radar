import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// SOL/USD price. Sources tried in order (all public, no key):
//  1. Pyth Hermes — the oracle Drift uses. NOTE (verified 6 Dec 2026):
//     Hermes now returns HTTP 401 "unauthorized" for price endpoints
//     from this environment, so it is best-effort only.
//  2. CoinGecko public API — price + 24h change/volume/market cap.
//  3. OKX public ticker — SOL-USDT-SWAP last price.
// The response always says which source actually supplied the price.
const PYTH_SOL_FEED =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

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
  if (cache && Date.now() - cache.at < 10_000) {
    return NextResponse.json(cache.body);
  }
  const out: Record<string, unknown> = {
    symbol: "SOL",
    fetchedAt: new Date().toISOString(),
  };
  const tried: string[] = [];

  try {
    const pyth = await fetchJson(
      `https://hermes.pyth.network/v2/updates/price/latest?ids[]=${PYTH_SOL_FEED}`,
      5000
    );
    const p = pyth?.parsed?.[0]?.price;
    if (p) {
      const price = Number(p.price) * Math.pow(10, p.expo);
      const conf = Number(p.conf) * Math.pow(10, p.expo);
      out.price = price;
      out.confidence = conf;
      out.publishTime = new Date(p.publish_time * 1000).toISOString();
      out.priceSource = "Pyth Hermes";
    }
  } catch (e) {
    tried.push(`Pyth Hermes: ${String(e)} (gated?)`);
  }

  try {
    const cg = await fetchJson(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true"
    );
    const s = cg?.solana;
    if (s) {
      out.change24hPct = s.usd_24h_change ?? null;
      out.volume24hUsd = s.usd_24h_vol ?? null;
      out.marketCapUsd = s.usd_market_cap ?? null;
      if (out.price === undefined) {
        out.price = s.usd;
        out.priceSource = "CoinGecko";
      }
    }
  } catch (e) {
    tried.push(`CoinGecko: ${String(e)}`);
  }

  if (out.price === undefined) {
    try {
      const okx = await fetchJson(
        "https://www.okx.com/api/v5/market/ticker?instId=SOL-USDT-SWAP",
        5000
      );
      const last = okx?.data?.[0]?.last;
      if (last != null) {
        out.price = Number(last);
        out.priceSource = "OKX ticker";
      }
    } catch (e) {
      tried.push(`OKX: ${String(e)}`);
    }
  }

  out.sourcesTried = tried;
  out.source = out.priceSource
    ? `${out.priceSource} + CoinGecko 24h stats (public, no key)`
    : "all price sources failed";
  if (out.price === undefined) {
    return NextResponse.json(
      { error: "price unavailable", ...out },
      { status: 502 }
    );
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
