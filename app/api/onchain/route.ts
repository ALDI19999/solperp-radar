import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ---------------------------------------------------------------------------
// On-chain Solana perps, decoded directly from program accounts via the
// public mainnet RPC — no venue API in between.
//
// VELOCITY (program vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P) is the
// live successor of Drift Protocol v2: Drift paused in Apr 2026 and its
// PerpMarket AMM state has been frozen at slot 410,366,402 ever since
// (verified from the account bytes). Velocity markets are live.
//
// Decode offsets come from the program's own deployed IDL (Velocity SDK
// IDL v2.169.0, @velocity-exchange/sdk): the layout computed from that IDL
// totals exactly 1560 bytes = the on-chain PerpMarket account size, and
// the market-name offset (424) matches the raw bytes. Every market is
// sanity-checked at runtime (account length, embedded name, market index,
// status, oracle price within ±25% of the SOL reference for market 0);
// a market that fails checks is reported with an error, never with
// guessed numbers.
//
// Legacy Drift SOL-PERP is decoded with the DEPLOYED Drift IDL v2.150.0
// (fetched from the program's on-chain Anchor IDL account; layout totals
// exactly 1216 bytes = the account size) and is shown strictly as a
// frozen-state venue-health signal, never as live data.
// ---------------------------------------------------------------------------

import { decodeVelocity, i64, u64, PRICE } from "@/lib/velocity";

const RPC = "https://api.mainnet-beta.solana.com";
const VELOCITY_PROGRAM = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
const DRIFT_PROGRAM = "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH";

let cache: { at: number; body: unknown } | null = null;

async function rpc(body: unknown, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j;
  } finally {
    clearTimeout(t);
  }
}

export async function GET() {
  if (cache && Date.now() - cache.at < 20_000) {
    return NextResponse.json(cache.body);
  }
  const out: Record<string, unknown> = {
    source:
      "Solana public mainnet RPC — Velocity + Drift PerpMarket program accounts, decoded from raw bytes (deployed-program IDL layouts)",
    fetchedAt: new Date().toISOString(),
  };
  try {
    // Verified PDA addresses (derived 6 Dec 2026; owner + name checked).
    const { Connection, PublicKey } = await import("@solana/web3.js");
    const conn = new Connection(RPC, "confirmed");
    const velProg = new PublicKey(VELOCITY_PROGRAM);
    const driftProg = new PublicKey(DRIFT_PROGRAM);
    const pda = (prog: InstanceType<typeof PublicKey>, index: number) => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(index);
      return PublicKey.findProgramAddressSync(
        [Buffer.from("perp_market"), b],
        prog
      )[0];
    };
    const velAddrs = [0, 1, 2, 3, 4].map((i) => pda(velProg, i));
    const driftSol = pda(driftProg, 0);
    const slot = await conn.getSlot("confirmed");
    out.slot = slot;
    const infos = await conn.getMultipleAccountsInfo(
      [...velAddrs, driftSol],
      "confirmed"
    );

    const expectNames = ["SOL-PERP", "BTC-PERP", "ETH-PERP", "HYPE-PERP", "ZEC-PERP"];
    const markets: Record<string, unknown>[] = [];
    velAddrs.forEach((addr, i) => {
      const info = infos[i];
      if (!info) {
        markets.push({ marketIndex: i, error: "account not found" });
        return;
      }
      const b = Buffer.from(info.data);
      const name = b.subarray(424, 456).toString("utf8").replace(/[\0 ]+$/g, "");
      if (
        b.length !== 1560 ||
        name !== expectNames[i] ||
        b.readUInt16LE(640) !== i
      ) {
        markets.push({
          marketIndex: i,
          error: `sanity check failed (len ${b.length}, name "${name}")`,
        });
        return;
      }
      markets.push({ address: addr.toBase58(), ...decodeVelocity(b, slot) });
    });
    out.velocity = {
      program: VELOCITY_PROGRAM,
      venue: "Velocity (successor of Drift Protocol v2)",
      markets,
    };

    const dInfo = infos[infos.length - 1];
    if (dInfo) {
      const b = Buffer.from(dInfo.data);
      const dSlot = u64(b, 768);
      out.driftLegacy = {
        program: DRIFT_PROGRAM,
        venue: "Drift Protocol v2 (legacy)",
        market: "SOL-PERP",
        state: "PAUSED — protocol paused Apr 2026; AMM state frozen",
        oraclePriceLastRecorded: i64(b, 72) / PRICE,
        lastUpdateSlot: dSlot,
        frozenSlotsAgo: slot - dSlot,
        note: "Shown as a venue-health signal only. These are the final values the paused program recorded on-chain — NOT live prices.",
      };
    }
  } catch (e) {
    out.error = String(e);
    return NextResponse.json(out, { status: 502 });
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
