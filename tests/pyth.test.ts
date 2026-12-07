// Unit tests for the Pyth on-chain PriceUpdateV2 decode (lib/pyth.ts).
// Run: npm test  (Node's built-in test runner, no extra dependencies).
// The synthetic account below is built byte-by-byte at the exact offsets
// from pyth-solana-receiver-sdk 2.0.0 (src/price_update.rs), with the
// values of the live SOL/USD account read 8 Dec 2026 — so a wrong offset
// in the decoder fails here before it can fail in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodePythPriceUpdateV2,
  PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
  PYTH_SOL_USD_FEED_ID,
} from "../lib/pyth.ts";

function syntheticAccount(variant: "Full" | "Partial"): Buffer {
  const b = Buffer.alloc(134);
  b.write(PYTH_PRICE_UPDATE_V2_DISCRIMINATOR, 0, "hex"); // discriminator @0
  // write_authority @8..40 left as zeros -> base58 all ones
  b[40] = variant === "Full" ? 1 : 0; // verification_level
  if (variant === "Partial") b[41] = 7; // num_signatures
  const base = variant === "Full" ? 41 : 42;
  b.write(PYTH_SOL_USD_FEED_ID, base, "hex"); // feed_id
  b.writeBigInt64LE(5934931445n, base + 32); // price raw: $59.34931445
  b.writeBigUInt64LE(1084623n, base + 40); //   conf raw
  b.writeInt32LE(-8, base + 48); //              exponent
  b.writeBigInt64LE(1796681199n, base + 52); //  publish_time
  b.writeBigInt64LE(1796681190n, base + 60); //  prev_publish_time
  b.writeBigInt64LE(5949489000n, base + 68); //  ema_price raw: $59.49489
  b.writeBigUInt64LE(2000000n, base + 76); //   ema_conf raw
  b.writeBigUInt64LE(478749607n, base + 84); //  posted_slot
  return b;
}

test("decode: Full verification (live SOL/USD shape)", () => {
  const p = decodePythPriceUpdateV2(syntheticAccount("Full"));
  assert.equal(p.feedId, PYTH_SOL_USD_FEED_ID);
  assert.equal(p.verification, "Full");
  assert.equal(p.numSignatures, null);
  assert.ok(Math.abs(p.price - 59.34931445) < 1e-9);
  assert.ok(Math.abs(p.conf - 0.01084623) < 1e-9);
  assert.equal(p.exponent, -8);
  assert.equal(p.publishTime, 1796681199);
  assert.equal(p.publishTimeIso, "2026-12-07T22:06:39.000Z");
  assert.equal(p.prevPublishTime, 1796681190);
  assert.ok(Math.abs(p.emaPrice - 59.49489) < 1e-9);
  assert.ok(Math.abs(p.emaConf - 0.02) < 1e-9);
  assert.equal(p.postedSlot, 478749607);
  assert.equal(p.writeAuthority, "11111111111111111111111111111111");
});

test("decode: Partial verification shifts price_message by one byte", () => {
  const p = decodePythPriceUpdateV2(syntheticAccount("Partial"));
  assert.equal(p.verification, "Partial");
  assert.equal(p.numSignatures, 7);
  assert.equal(p.feedId, PYTH_SOL_USD_FEED_ID);
  assert.ok(Math.abs(p.price - 59.34931445) < 1e-9);
  assert.equal(p.postedSlot, 478749607);
});

test("decode: rejects wrong length and bad discriminator", () => {
  assert.throws(() => decodePythPriceUpdateV2(Buffer.alloc(100)), /expected 134/);
  const bad = syntheticAccount("Full");
  bad[0] = 0x00;
  assert.throws(() => decodePythPriceUpdateV2(bad), /bad discriminator/);
  const badLevel = syntheticAccount("Full");
  badLevel[40] = 9;
  assert.throws(() => decodePythPriceUpdateV2(badLevel), /verification_level/);
});
