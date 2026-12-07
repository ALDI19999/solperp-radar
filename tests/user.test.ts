// Unit tests for the wallet User-account decode + position-risk math
// (lib/user.ts). Run: npm test (Node's built-in test runner).
// The synthetic accounts below are built byte-by-byte at the exact offsets
// from the deployed Drift / Velocity IDLs (User struct + 8-byte Anchor
// discriminator), so a wrong offset in the decoder fails here before it
// can fail in production. The demo numbers in the positionFacts tests are
// the real live positions of wallet
// DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3, verified against the
// on-chain oracle mark on 8 Dec 2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import { base58 } from "../lib/velocity.ts";
import {
  DRIFT_USER_LEN,
  VELOCITY_USER_LEN,
  decodeDriftUser,
  decodeVelocityUser,
  positionFacts,
  type RawPerpPosition,
} from "../lib/user.ts";

const approx = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) < eps, `expected ${b}, got ${a}`);

function syntheticVelocity(): Buffer {
  const b = Buffer.alloc(VELOCITY_USER_LEN);
  // authority @8..40 = bytes 1..32
  for (let i = 0; i < 32; i++) b[8 + i] = i + 1;
  b.write("velocity-test", 72, "utf8"); // name @72
  // slot 0: 40.5 SOL long, entry $70.331 (quoteEntry -2,848,405,500)
  const s0 = 424;
  b.writeBigInt64LE(40_500_000_000n, s0 + 8); // baseAssetAmount
  b.writeBigInt64LE(-2_848_405_500n, s0 + 32); // quoteEntryAmount
  b.writeUInt16LE(0, s0 + 76); // marketIndex (Velocity @+76)
  // slot 3: -1.283 ETH short, entry $1338.73 (quoteEntry +1,717,595,247)
  const s3 = 424 + 3 * 80;
  b.writeBigInt64LE(-1_283_000_000n, s3 + 8);
  b.writeBigInt64LE(1_717_595_247n, s3 + 32);
  b.writeUInt16LE(2, s3 + 76);
  // slot 5 left empty (base 0) — must be skipped
  return b;
}

function syntheticDrift(): Buffer {
  const b = Buffer.alloc(DRIFT_USER_LEN);
  for (let i = 0; i < 32; i++) b[8 + i] = 0xff - i;
  b.write("drift-test", 72, "utf8");
  // slot 0: 1 SOL long, entry $60 (quoteEntry -60,000,000)
  const s0 = 424;
  b.writeBigInt64LE(1_000_000_000n, s0 + 8);
  b.writeBigInt64LE(-60_000_000n, s0 + 32);
  b.writeUInt16LE(0, s0 + 92); // marketIndex (Drift @+92)
  return b;
}

test("decodeVelocityUser: authority, name, positions at IDL offsets", () => {
  const u = decodeVelocityUser(syntheticVelocity(), base58);
  assert.equal(u.venue, "velocity");
  const auth = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1));
  assert.equal(u.authority, base58(auth));
  assert.equal(u.name, "velocity-test");
  assert.equal(u.accountLen, VELOCITY_USER_LEN);
  assert.equal(u.positions.length, 2);
  const [p0, p1] = u.positions;
  assert.equal(p0.slot, 0);
  assert.equal(p0.marketIndex, 0);
  assert.equal(p0.baseAssetAmount, 40_500_000_000);
  assert.equal(p0.quoteEntryAmount, -2_848_405_500);
  assert.equal(p1.slot, 3);
  assert.equal(p1.marketIndex, 2);
  assert.equal(p1.baseAssetAmount, -1_283_000_000);
  assert.equal(p1.quoteEntryAmount, 1_717_595_247);
});

test("decodeDriftUser: 96-byte stride, marketIndex @+92", () => {
  const u = decodeDriftUser(syntheticDrift(), base58);
  assert.equal(u.venue, "drift");
  assert.equal(u.name, "drift-test");
  assert.equal(u.accountLen, DRIFT_USER_LEN);
  assert.equal(u.positions.length, 1);
  assert.equal(u.positions[0].baseAssetAmount, 1_000_000_000);
  assert.equal(u.positions[0].quoteEntryAmount, -60_000_000);
  assert.equal(u.positions[0].marketIndex, 0);
});

test("decode: wrong account length refuses to guess", () => {
  assert.throws(
    () => decodeVelocityUser(Buffer.alloc(100), base58),
    /expected 4496/
  );
  assert.throws(
    () => decodeDriftUser(Buffer.alloc(4496), base58),
    /expected 4376/
  );
});

const pos = (
  o: Partial<RawPerpPosition> & { baseAssetAmount: number; quoteEntryAmount: number }
): RawPerpPosition => ({
  slot: 0,
  marketIndex: 0,
  quoteAssetAmount: 0,
  settledPnl: 0,
  openOrders: 0,
  ...o,
});

test("positionFacts: long in profit — no leverage could have liquidated it", () => {
  const f = positionFacts(
    pos({ baseAssetAmount: 1_000_000_000, quoteEntryAmount: -60_000_000 }),
    66,
    10
  );
  assert.equal(f.side, "long");
  approx(f.entry as number, 60);
  approx(f.pnlUsd as number, 6);
  approx(f.notionalUsd, 66);
  approx(f.pnlPct as number, 9.090909, 1e-4);
  assert.equal(f.inProfit, true);
  assert.equal(f.survivalLeverage, null);
  assert.equal(f.riskScore, 0);
  assert.equal(f.riskBand, "OK");
  approx(f.liqPrice as number, 54.271356, 1e-4);
  approx(f.liqDistancePct as number, 17.7716, 1e-2);
});

test("positionFacts: short losing — survival leverage ~10.95x, score 45", () => {
  const f = positionFacts(
    pos({
      marketIndex: 1,
      baseAssetAmount: -2_000_000_000,
      quoteEntryAmount: 2_677_460_000,
    }),
    1453.65,
    10
  );
  assert.equal(f.side, "short");
  approx(f.entry as number, 1338.73);
  approx(f.pnlUsd as number, -229.84);
  approx(f.pnlPct as number, -7.906, 1e-2);
  assert.equal(f.inProfit, false);
  approx(f.survivalLeverage as number, 10.9546, 1e-2);
  assert.equal(f.riskScore, 45);
  assert.equal(f.riskBand, "ELEVATED");
  approx(f.liqPrice as number, 1465.282, 1e-2);
  approx(f.liqDistancePct as number, 0.8, 1e-2);
});

test("positionFacts: live demo SOL long 40.5 @ $70.33 vs mark $59.33 — HIGH", () => {
  const f = positionFacts(
    pos({ baseAssetAmount: 40_500_000_000, quoteEntryAmount: -2_848_405_500 }),
    59.33,
    10
  );
  approx(f.entry as number, 70.331, 1e-3);
  approx(f.pnlUsd as number, -445.54, 1e-2);
  approx(f.notionalUsd, 2402.865, 1e-2);
  approx(f.pnlPct as number, -18.543, 1e-2);
  approx(f.survivalLeverage as number, 6.2265, 1e-2);
  assert.equal(f.riskScore, 69);
  assert.equal(f.riskBand, "HIGH");
  // closest-case liq at max 10x is ABOVE the mark — the model says so
  // honestly; the position survives only via cross-margin collateral.
  approx(f.liqPrice as number, 63.619, 1e-2);
  approx(f.liqDistancePct as number, -7.229, 1e-2);
});

test("positionFacts: quoteEntry 0 — entry unknown, no score", () => {
  const f = positionFacts(
    pos({ baseAssetAmount: 1_000_000_000, quoteEntryAmount: 0 }),
    60,
    10
  );
  assert.equal(f.entry, null);
  assert.equal(f.pnlUsd, null);
  assert.equal(f.riskScore, null);
  assert.equal(f.riskBand, "UNKNOWN");
});
