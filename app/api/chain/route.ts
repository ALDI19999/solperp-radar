import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Solana chain health from the public mainnet RPC (no key).
const RPC = "https://api.mainnet-beta.solana.com";

let cache: { at: number; body: unknown } | null = null;

async function rpc(method: string, params: unknown[] = []) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j.result;
  } finally {
    clearTimeout(t);
  }
}

export async function GET() {
  if (cache && Date.now() - cache.at < 10_000) {
    return NextResponse.json(cache.body);
  }
  const out: Record<string, unknown> = {
    source: "Solana public mainnet RPC (api.mainnet-beta.solana.com)",
    fetchedAt: new Date().toISOString(),
  };
  try {
    const [slot, perf, epoch] = await Promise.all([
      rpc("getSlot"),
      rpc("getRecentPerformanceSamples", [2]),
      rpc("getEpochInfo"),
    ]);
    const s0 = perf?.[0];
    const tps =
      s0 && s0.numSlots
        ? Math.round(s0.numTransactions / s0.samplePeriodSecs)
        : null;
    out.slot = slot;
    out.tps = tps;
    out.epoch = epoch?.epoch ?? null;
    out.epochProgressPct =
      epoch && epoch.slotsInEpoch
        ? +(100 * (epoch.slotIndex / epoch.slotsInEpoch)).toFixed(2)
        : null;
    out.blockHeight = epoch?.blockHeight ?? null;
  } catch (e) {
    out.error = String(e);
    return NextResponse.json(out, { status: 502 });
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
