import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// SOL/USD price. Sources tried in order (all public, no key):
//  1. Pyth ON-CHAIN — the SOL/USD push-feed PriceUpdateV2 account, read
//     straight from Solana mainnet RPC (lib/pyth.ts). Hermes HTTP used to
//     be step 1, but since 26 Aug 2026 it returns HTTP 401 "unauthorized"
//     without a Pyth API key (verified 6 Dec 2026, two endpoints), so the
//     on-chain read replaces it entirely.
//  2. CoinGecko public API — price + 24h change/volume/market cap.
//  3. OKX public ticker — SOL-USDT-SWAP last price.
// The response always says which source actually supplied the price.
import {
  decodePythPriceUpdateV2,
  PYTH_RECEIVER_PROGRAM,
  PYTH_SOL_USD_ACCOUNT,
} from "@/lib/pyth";
import { withTimeout } from "@/lib/timeout";

const RPC = "https://api.mainnet-beta.solana.com";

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
    const { Connection, PublicKey } = await import("@solana/web3.js");
    const conn = new Connection(RPC, "confirmed");
    const info = await withTimeout(
      conn.getAccountInfo(new PublicKey(PYTH_SOL_USD_ACCOUNT), "confirmed"),
      8000,
      "Pyth on-chain read"
    );
    if (!info) throw new Error("Pyth SOL/USD account not found");
    if (info.owner.toBase58() !== PYTH_RECEIVER_PROGRAM) {
      throw new Error(`Pyth account owner ${info.owner.toBase58()}`);
    }
    const p = decodePythPriceUpdateV2(Buffer.from(info.data));
    out.price = p.price;
    out.confidence = p.conf;
    out.publishTime = p.publishTimeIso;
    out.priceSource = "Pyth on-chain";
    out.oracleAccount = PYTH_SOL_USD_ACCOUNT;
    out.postedSlot = p.postedSlot;
  } catch (e) {
    tried.push(`Pyth on-chain: ${String(e)}`);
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
