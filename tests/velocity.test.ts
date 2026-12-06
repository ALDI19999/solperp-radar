// Unit tests for the Velocity PerpMarket raw-account decode (lib/velocity.ts).
// Run: npm test  (Node's built-in test runner, no extra dependencies).
// The synthetic account below is built byte-by-byte at the exact offsets
// from the deployed Velocity IDL layout (1560-byte PerpMarket), so a wrong
// offset in the decoder fails here before it can fail in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { base58, decodeVelocity, i128 } from "../lib/velocity.ts";

function syntheticAccount(): Buffer {
  const b = Buffer.alloc(1560);
  b.write("SOL-PERP", 424, "utf8"); // market name @424
  // oracle account pubkey @312..344 left as zeros -> base58 all ones
  b.writeBigUInt64LE(2_500_000_000n, 40); // OI long i128 low: 2.5 SOL
  b.writeBigInt64LE(0n, 48); //              OI long i128 high
  const shortRaw = (1n << 64n) - 1_500_000_000n;
  b.writeBigUInt64LE(shortRaw, 56); //       OI short i128 low: -1.5 SOL
  b.writeBigInt64LE(-1n, 64); //             OI short i128 high (sign)
  b.writeUInt32LE(1000, 616); //             margin ratio initial: 10%
  b.writeUInt32LE(500, 620); //              margin ratio maintenance: 5%
  b.writeUInt32LE(40, 632); //               users with base
  b.writeUInt32LE(39, 636); //               users
  b.writeUInt16LE(0, 640); //                market index
  b[642] = 1; //                             status: Active
  b.writeBigInt64LE(59_500_000n, 656); //    last fill price: $59.50
  b.writeBigInt64LE(60_600_000n, 680); //    mark TWAP: $60.60
  b.writeBigInt64LE(60_400_000n, 704); //    bid TWAP: $60.40
  b.writeBigInt64LE(60_800_000n, 712); //    ask TWAP: $60.80
  b.writeBigInt64LE(60_000_000n, 848); //    oracle price: $60.00
  b.writeBigInt64LE(30_000n, 856); //        oracle confidence: $0.03
  b.writeBigInt64LE(60_000_000n, 872); //    oracle TWAP: $60.00
  b.writeBigUInt64LE(1000n, 1208); //        AMM last update slot
  return b;
}

test("decode: identity fields (name, index, status, oracle account)", () => {
  const m = decodeVelocity(syntheticAccount(), 1033);
  assert.equal(m.name, "SOL-PERP");
  assert.equal(m.marketIndex, 0);
  assert.equal(m.status, "Active");
  assert.equal(m.oracleAccount, "11111111111111111111111111111111");
  assert.equal(m.users, 39);
  assert.equal(m.usersWithBase, 40);
});

test("decode: prices and funding premium from TWAPs", () => {
  const m = decodeVelocity(syntheticAccount(), 1033);
  assert.equal(m.oraclePrice, 60);
  assert.equal(m.oracleConf, 0.03);
  assert.equal(m.markPriceTwap, 60.6);
  assert.equal(m.bidPriceTwap, 60.4);
  assert.equal(m.askPriceTwap, 60.8);
  assert.equal(m.lastFillPrice, 59.5);
  // premium = (mark - oracleTwap) / oracleTwap = 0.6 / 60 = +1%
  assert.ok(Math.abs((m.fundingPremiumPct ?? 0) - 1) < 1e-9);
});

test("decode: open interest (incl. negative i128 short side) and margins", () => {
  const m = decodeVelocity(syntheticAccount(), 1033);
  assert.equal(m.oiLongBase, 2.5);
  assert.equal(m.oiShortBase, 1.5); // stored as -1.5, decoded as magnitude
  assert.equal(m.oiLongUsd, 150);
  assert.equal(m.oiShortUsd, 90);
  assert.equal(m.oiTotalUsd, 240);
  assert.ok(Math.abs((m.oiImbalancePct ?? 0) - 25) < 1e-9);
  assert.equal(m.marginRatioInitialPct, 10);
  assert.equal(m.marginRatioMaintenancePct, 5);
  assert.equal(m.maxLeverage, 10); // 10000 / 1000
});

test("decode: data age from slot delta", () => {
  const m = decodeVelocity(syntheticAccount(), 1033);
  assert.equal(m.lastUpdateSlot, 1000);
  assert.equal(m.dataAgeSlots, 33);
  assert.equal(m.dataAgeSecApprox, 13); // round(33 * 0.4)
});

test("base58 + i128 primitives", () => {
  assert.equal(base58(Buffer.alloc(32)), "11111111111111111111111111111111");
  const b = Buffer.alloc(16);
  b.writeBigUInt64LE(5n, 0);
  b.writeBigInt64LE(0n, 8);
  assert.equal(i128(b, 0), 5n);
  const n = Buffer.alloc(16);
  n.writeBigUInt64LE((1n << 64n) - 7n, 0);
  n.writeBigInt64LE(-1n, 8);
  assert.equal(i128(n, 0), -7n);
});
