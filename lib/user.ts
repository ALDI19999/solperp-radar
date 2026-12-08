// Wallet position-risk decode — pure functions, unit-tested in
// tests/user.test.ts.
//
// Reads a Drift / Velocity "User" account (the per-wallet account that
// holds perp positions) straight from raw on-chain bytes. Offsets come
// from the programs' own deployed IDLs, computed field-by-field with a
// layout script — NOT from memory:
//
//   Drift  User (sdk v2.163.0, drift.json): struct 4368 bytes + 8-byte
//          Anchor discriminator = 4376. SpotPosition 40 bytes,
//          PerpPosition 96 bytes.
//   Velocity User (sdk v0.27.0, velocity.json): struct 4488 bytes +
//          discriminator = 4496. SpotPosition 40 bytes, PerpPosition
//          80 bytes (no LP fields — Velocity dropped them).
//
// Both share the same prefix (discriminator @0, authority @8, delegate
// @40, name @72, spotPositions @104) and the same PerpPosition field
// order (baseAssetAmount @+8, quoteAssetAmount @+16, quoteEntryAmount
// @+32, settledPnl @+56); they differ only in stride and in where
// marketIndex sits (Drift @+92, Velocity @+76).
//
// Verified live 8 Dec 2026: the decoder reproduces real positions whose
// entry prices (|quoteEntry| / |base|) sit within a few percent of the
// live oracle mark — e.g. wallet DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3
// holds a 40.5 SOL long entered at $70.33 vs mark $59.33.
//
// Risk model (labelled in the UI, same honesty rule as lib/liqmath.ts):
// the trader's real leverage is NOT on-chain, so no single liquidation
// price is honest. Two numbers are reported instead:
//   1. survival leverage L* — the highest isolated leverage the position
//      could have carried without liquidating at the current mark.
//      Long:  L* = 1 / (1 - mark*(1-mm)/entry)
//      Short: L* = 1 / (mark*(1+mm)/entry - 1)
//      (mm = 0.5% maintenance margin, same model as lib/liqmath.ts.)
//      A position in profit has L* = infinity (reported as null +
//      inProfit): no leverage would have liquidated it yet. L* near 1
//      means the mark has nearly wiped the entry price out.
//   2. closest-case liquidation price at the market's MAXIMUM leverage
//      (marginRatioInitial) — the nearest liquidation could possibly be.
//      A real cross-margin account liquidates later, when total
//      collateral falls below the maintenance requirement, which this
//      read does not value (spot balances need cumulative-interest
//      conversion). Past this price does NOT mean liquidated.
// Risk score = 0 when in profit, else 100 - 5 x L*, clamped to 0..100:
// L* >= 20 scores 0 (OK), L* = 10 scores 50 (HIGH), L* = 5 scores 75
// (CRITICAL), L* -> 1 scores ~95.

// Explicit ".ts" extension: required by `node --test` (ESM has no
// extension probing); allowed by tsconfig allowImportingTsExtensions.
import { MM, liqPriceLong, liqPriceShort } from "./liqmath.ts";

export const BASE_PRECISION = 1e9; // Drift/Velocity baseAssetAmount
export const QUOTE_PRECISION = 1e6; // quoteEntryAmount / quoteAssetAmount

// Account sizes including the 8-byte Anchor discriminator.
export const DRIFT_USER_LEN = 4376;
export const VELOCITY_USER_LEN = 4496;

// Offsets below are ABSOLUTE (discriminator included), matching
// lib/velocity.ts convention.
const AUTHORITY_OFF = 8;
const NAME_OFF = 72;
const PERP_START = 424; // 8 + 96 (spotPositions end) + 320 = 424

export interface RawPerpPosition {
  slot: number;
  marketIndex: number;
  baseAssetAmount: number; // raw i64, BASE_PRECISION
  quoteAssetAmount: number; // raw i64, QUOTE_PRECISION
  quoteEntryAmount: number; // raw i64, QUOTE_PRECISION
  settledPnl: number; // raw i64, QUOTE_PRECISION
  openOrders: number;
}

export interface DecodedUser {
  venue: "velocity" | "drift";
  authority: string; // base58, decoded from the account bytes
  name: string;
  positions: RawPerpPosition[]; // only slots with baseAssetAmount != 0
  openSlotCount: number; // slots with base != 0
  accountLen: number;
}

function decodeUser(
  b: Buffer,
  venue: "velocity" | "drift",
  base58: (buf: Buffer) => string
): DecodedUser {
  const stride = venue === "velocity" ? 80 : 96;
  const marketIndexOff = venue === "velocity" ? 76 : 92;
  const openOrdersOff = venue === "velocity" ? 78 : 94;
  const expectLen = venue === "velocity" ? VELOCITY_USER_LEN : DRIFT_USER_LEN;
  if (b.length !== expectLen) {
    throw new Error(
      `${venue} User account length ${b.length}, expected ${expectLen} — layout changed, refusing to guess`
    );
  }
  const name = b
    .subarray(NAME_OFF, NAME_OFF + 32)
    .toString("utf8")
    .replace(/[\0 ]+$/g, "");
  const positions: RawPerpPosition[] = [];
  for (let slot = 0; slot < 8; slot++) {
    const o = PERP_START + slot * stride;
    const baseAssetAmount = Number(b.readBigInt64LE(o + 8));
    if (baseAssetAmount === 0) continue;
    positions.push({
      slot,
      marketIndex: b.readUInt16LE(o + marketIndexOff),
      baseAssetAmount,
      quoteAssetAmount: Number(b.readBigInt64LE(o + 16)),
      quoteEntryAmount: Number(b.readBigInt64LE(o + 32)),
      settledPnl: Number(b.readBigInt64LE(o + 56)),
      openOrders: b[o + openOrdersOff],
    });
  }
  return {
    venue,
    authority: base58(b.subarray(AUTHORITY_OFF, AUTHORITY_OFF + 32)),
    name,
    positions,
    openSlotCount: positions.length,
    accountLen: b.length,
  };
}

export function decodeVelocityUser(
  b: Buffer,
  base58: (buf: Buffer) => string
): DecodedUser {
  return decodeUser(b, "velocity", base58);
}

export function decodeDriftUser(
  b: Buffer,
  base58: (buf: Buffer) => string
): DecodedUser {
  return decodeUser(b, "drift", base58);
}

export type RiskBand = "OK" | "ELEVATED" | "HIGH" | "CRITICAL" | "UNKNOWN" | "FROZEN";

export interface PositionFacts {
  slot: number;
  marketIndex: number;
  side: "long" | "short";
  sizeBase: number; // signed, in base units (e.g. SOL)
  entry: number | null; // USD, |quoteEntry| / |base|; null if quoteEntry is 0
  mark: number; // USD oracle price used as the mark
  notionalUsd: number;
  pnlUsd: number | null; // sizeBase * (mark - entry); null without entry
  pnlPct: number | null; // pnl / notional * 100
  liqPrice: number | null; // closest-case isolated model at max leverage
  liqDistancePct: number | null; // adverse move % from mark to closest-case liq price
  survivalLeverage: number | null; // null = in profit (infinite); see header
  inProfit: boolean;
  riskScore: number | null; // 0..100 from survival leverage; null without entry
  riskBand: RiskBand;
  maxLeverage: number | null;
}

export function riskBandOf(score: number | null): RiskBand {
  if (score == null) return "UNKNOWN";
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "ELEVATED";
  return "OK";
}

/** Per-position facts from a raw decoded position + live mark price. */
export function positionFacts(
  pos: RawPerpPosition,
  mark: number,
  maxLeverage: number | null
): PositionFacts {
  const sizeBase = pos.baseAssetAmount / BASE_PRECISION;
  const side = sizeBase > 0 ? "long" : "short";
  const entry =
    pos.quoteEntryAmount !== 0
      ? Math.abs(pos.quoteEntryAmount) /
        QUOTE_PRECISION /
        (Math.abs(pos.baseAssetAmount) / BASE_PRECISION)
      : null;
  const notionalUsd = Math.abs(sizeBase) * mark;
  const pnlUsd = entry != null ? sizeBase * (mark - entry) : null;
  const pnlPct = pnlUsd != null && notionalUsd > 0 ? (pnlUsd / notionalUsd) * 100 : null;
  let liqPrice: number | null = null;
  let liqDistancePct: number | null = null;
  let survivalLeverage: number | null = null;
  let inProfit = false;
  let riskScore: number | null = null;
  if (entry != null && maxLeverage != null && maxLeverage > 0) {
    liqPrice =
      side === "long"
        ? liqPriceLong(entry, maxLeverage)
        : liqPriceShort(entry, maxLeverage);
    liqDistancePct =
      side === "long"
        ? ((mark - liqPrice) / mark) * 100
        : ((liqPrice - mark) / mark) * 100;
  }
  if (entry != null) {
    // In profit (long: mark >= entry, short: mark <= entry) -> no
    // leverage would have liquidated the position yet.
    inProfit = side === "long" ? mark >= entry : mark <= entry;
    if (!inProfit) {
      survivalLeverage =
        side === "long"
          ? 1 / (1 - (mark * (1 - MM)) / entry)
          : 1 / ((mark * (1 + MM)) / entry - 1);
      riskScore = Math.round(
        Math.min(100, Math.max(0, 100 - survivalLeverage * 5))
      );
    } else {
      riskScore = 0;
    }
  }
  return {
    slot: pos.slot,
    marketIndex: pos.marketIndex,
    side,
    sizeBase,
    entry,
    mark,
    notionalUsd,
    pnlUsd,
    pnlPct,
    liqPrice,
    liqDistancePct,
    survivalLeverage,
    inProfit,
    riskScore,
    riskBand: riskBandOf(riskScore),
    maxLeverage,
  };
}
