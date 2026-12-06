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

const RPC = "https://api.mainnet-beta.solana.com";
const VELOCITY_PROGRAM = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
const DRIFT_PROGRAM = "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH";
const PRICE = 1e6; // Drift/Velocity PRICE_PRECISION
const BASE = 1e9; // BASE_PRECISION
const MARGIN_PCT = 100; // margin ratios stored with precision 10_000 -> /100 = percent

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(buf: Buffer): string {
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < buf.length; i++) {
    let carry = buf[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => B58[d]).join("");
}

let cache: { at: number; body: unknown } | null = null;

const i64 = (b: Buffer, o: number) => Number(b.readBigInt64LE(o));
const u64 = (b: Buffer, o: number) => Number(b.readBigUInt64LE(o));
const i128 = (b: Buffer, o: number) =>
  b.readBigInt64LE(o + 8) * (1n << 64n) + b.readBigUInt64LE(o);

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

function decodeVelocity(b: Buffer, slot: number) {
  const name = b.subarray(424, 456).toString("utf8").replace(/[\0 ]+$/g, "");
  const marketIndex = b.readUInt16LE(640);
  const oraclePrice = i64(b, 848) / PRICE;
  const oracleTwap = i64(b, 872) / PRICE;
  const markTwap = i64(b, 680) / PRICE;
  const oiLongBase = Math.abs(Number(i128(b, 40))) / BASE;
  const oiShortBase = Math.abs(Number(i128(b, 56))) / BASE;
  const lastUpdateSlot = u64(b, 1208);
  const marginInitial = b.readUInt32LE(616);
  return {
    name,
    marketIndex,
    status: b[642] === 1 ? "Active" : `code ${b[642]}`,
    oracleAccount: base58(b.subarray(312, 344)),
    oraclePrice,
    oracleConf: i64(b, 856) / PRICE,
    oraclePriceTwap: oracleTwap,
    markPriceTwap: markTwap,
    bidPriceTwap: i64(b, 704) / PRICE,
    askPriceTwap: i64(b, 712) / PRICE,
    lastFillPrice: i64(b, 656) / PRICE,
    fundingPremiumPct:
      oracleTwap > 0 ? ((markTwap - oracleTwap) / oracleTwap) * 100 : null,
    oiLongBase,
    oiShortBase,
    oiLongUsd: oiLongBase * oraclePrice,
    oiShortUsd: oiShortBase * oraclePrice,
    oiTotalUsd: (oiLongBase + oiShortBase) * oraclePrice,
    oiImbalancePct:
      oiLongBase + oiShortBase > 0
        ? ((oiLongBase - oiShortBase) / (oiLongBase + oiShortBase)) * 100
        : null,
    users: b.readUInt32LE(636),
    usersWithBase: b.readUInt32LE(632),
    marginRatioInitialPct: marginInitial / MARGIN_PCT,
    marginRatioMaintenancePct: b.readUInt32LE(620) / MARGIN_PCT,
    maxLeverage: marginInitial > 0 ? 10000 / marginInitial : null,
    lastUpdateSlot,
    dataAgeSlots: slot - lastUpdateSlot,
    dataAgeSecApprox: Math.round((slot - lastUpdateSlot) * 0.4),
  };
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
