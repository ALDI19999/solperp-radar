// Unit tests for the Jupiter Perpetuals decode (lib/jupiter.ts).
// Run: npm test  (Node's built-in test runner, no extra dependencies).
// The synthetic accounts below are built byte-by-byte at the exact offsets
// from the Carbon decoder (carbon-jupiter-perpetuals-decoder 3.0.0), with
// the live SOL custody values read 8 Dec 2026 — so a wrong offset in the
// decoder fails here before it can fail in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base58,
  decodeJupiterCustody,
  decodeJupiterPool,
  custodyUtilization,
  jumpBorrowAprPct,
  JUPITER_CUSTODY_DISCRIMINATOR,
  JUPITER_POOL_DISCRIMINATOR,
} from "../lib/jupiter.ts";

function syntheticCustody(): Buffer {
  const b = Buffer.alloc(2000);
  b.write(JUPITER_CUSTODY_DISCRIMINATOR, 0, "hex");
  // pool @8, mint @40, token_account @72: distinct non-zero patterns
  for (let i = 0; i < 32; i++) {
    b[8 + i] = i + 1;
    b[40 + i] = 100 + i;
    b[72 + i] = 200 - i;
  }
  b[104] = 9; // decimals: SOL
  b[105] = 0; // not stable
  for (let i = 0; i < 32; i++) b[106 + i] = 50 + i; // oracle_account
  b[138] = 2; // oracle_type: Pyth
  b.writeBigUInt64LE(50n, 139); // oracle buffer
  b.writeUInt32LE(5, 147); // max_price_age_sec
  b.writeBigUInt64LE(3750000000000000n, 151); // trade_impact_fee_scalar
  b.writeBigUInt64LE(0n, 159); // pricing buffer
  b.writeBigUInt64LE(0n, 167); // swap_spread
  b.writeBigUInt64LE(5000000n, 175); // max_leverage -> 500x
  b.writeBigUInt64LE(200000000000000n, 183); // max long $200,000,000
  b.writeBigUInt64LE(80000000000000n, 191); //  max short $80,000,000
  for (let i = 0; i < 7; i++) b[199 + i] = 1; // permissions: all true
  b.writeBigUInt64LE(4700n, 206); // target_ratio_bps
  b.writeBigUInt64LE(440361631182n, 214); // fees_reserves
  b.writeBigUInt64LE(4811009535294776n, 222); // owned (lamports)
  b.writeBigUInt64LE(350337906221906n, 230); //  locked (lamports)
  b.writeBigUInt64LE(15336355689016n, 238); //  guaranteedUsd $15,336,355.69
  b.writeBigUInt64LE(6901769194772n, 246); //   globalShortSizes $6,901,769.19
  b.writeBigUInt64LE(61478192n, 254); //        globalShortAveragePrices $61.478192
  b.writeBigUInt64LE(1090656391n, 262); //      cumulativeInterestRate (u128 low)
  b.writeBigUInt64LE(0n, 270); //               cumulativeInterestRate (u128 high)
  b.writeBigInt64LE(1796681389n, 278); //       funding lastUpdate
  b.writeBigUInt64LE(0n, 286); //               hourlyFundingDbps (legacy 0)
  b[294] = 253; // bump
  b[295] = 254; // token_account_bump
  b.writeBigUInt64LE(6n, 296); // increase_position_bps
  b.writeBigUInt64LE(6n, 304); // decrease_position_bps
  b.writeBigUInt64LE(10000000000000n, 312); // max_position_size_usd $10,000,000
  for (let i = 0; i < 32; i++) b[320 + i] = 7; // doves_oracle
  b.writeBigUInt64LE(1000n, 352); // jump min_rate_bps
  b.writeBigUInt64LE(15000n, 360); // jump max_rate_bps
  b.writeBigUInt64LE(3500n, 368); // jump target_rate_bps
  b.writeBigUInt64LE(800000000n, 376); // jump target_utilization (0.8)
  return b;
}

test("decode custody: identity + oracle + pricing (live SOL values)", () => {
  const c = decodeJupiterCustody(syntheticCustody());
  const poolBytes = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1));
  assert.equal(c.pool, base58(poolBytes));
  assert.equal(c.decimals, 9);
  assert.equal(c.isStable, false);
  assert.equal(c.oracleType, 2);
  assert.equal(c.oracleBuffer, 50);
  assert.equal(c.oracleMaxPriceAgeSec, 5);
  assert.equal(c.maxLeverageX, 500);
  assert.equal(c.maxGlobalLongUsd, 200000000);
  assert.equal(c.maxGlobalShortUsd, 80000000);
  assert.deepEqual(c.permissions, {
    allowSwap: true,
    allowAddLiquidity: true,
    allowRemoveLiquidity: true,
    allowIncreasePosition: true,
    allowDecreasePosition: true,
    allowCollateralWithdrawal: true,
    allowLiquidatePosition: true,
  });
  assert.equal(c.targetRatioBps, 4700);
});

test("decode custody: assets + funding (live SOL values)", () => {
  const c = decodeJupiterCustody(syntheticCustody());
  assert.equal(c.feesReserves, 440361631182);
  assert.equal(c.owned, 4811009535294776);
  assert.equal(c.locked, 350337906221906);
  assert.ok(Math.abs(c.guaranteedUsd - 15336355.689016) < 1e-6);
  assert.ok(Math.abs(c.globalShortSizesUsd - 6901769.194772) < 1e-6);
  assert.ok(Math.abs(c.globalShortAveragePrice - 61.478192) < 1e-9);
  assert.equal(c.fundingCumulativeInterestRate, 1090656391n);
  assert.equal(c.fundingLastUpdate, 1796681389);
  assert.equal(c.hourlyFundingDbps, 0);
  assert.equal(c.maxPositionSizeUsd, 10000000);
  assert.equal(c.jumpMinRateBps, 1000);
  assert.equal(c.jumpMaxRateBps, 15000);
  assert.equal(c.jumpTargetRateBps, 3500);
  assert.equal(c.jumpTargetUtilization, 0.8);
});

test("utilization + jump-rate borrow APR", () => {
  const c = decodeJupiterCustody(syntheticCustody());
  const util = custodyUtilization(c);
  // 350337906221906 / 4811009535294776 = 0.0728...
  assert.ok(Math.abs(util - 0.0728206) < 1e-6);
  const apr = jumpBorrowAprPct(util, c);
  // below target util: 1000 + (3500-1000) * 0.0728206/0.8 = 1227.5 bps
  assert.ok(Math.abs(apr - 12.2752) < 0.01);
  // above target util: 0.9 -> 3500 + (15000-3500) * 0.1/0.2 = 9250 bps
  assert.ok(Math.abs(jumpBorrowAprPct(0.9, c) - 92.5) < 1e-9);
  // empty custody: utilization 0 -> min rate
  assert.ok(
    Math.abs(jumpBorrowAprPct(0, c) - c.jumpMinRateBps / 100) < 1e-9
  );
});

test("decode custody: rejects bad discriminator", () => {
  const bad = syntheticCustody();
  bad[0] = 0x00;
  assert.throws(() => decodeJupiterCustody(bad), /bad discriminator/);
});

function syntheticPool(): Buffer {
  const b = Buffer.alloc(2000);
  b.write(JUPITER_POOL_DISCRIMINATOR, 0, "hex");
  b.writeUInt32LE(4, 8); // name len
  b.write("Pool", 12, "utf8"); // name
  b.writeUInt32LE(2, 16); // custodies count
  for (let i = 0; i < 32; i++) {
    b[20 + i] = i + 1;
    b[52 + i] = 200 - i;
  }
  // aum_usd u128 @84, max_aum_usd u128 @100
  b.writeBigUInt64LE(580541879129558n, 84);
  b.writeBigUInt64LE(0n, 92);
  b.writeBigUInt64LE(1000000000000000n, 100);
  b.writeBigUInt64LE(0n, 108);
  return b;
}

test("decode pool: name, custodies, AUM", () => {
  const p = decodeJupiterPool(syntheticPool());
  assert.equal(p.name, "Pool");
  assert.equal(p.custodies.length, 2);
  assert.ok(Math.abs(p.aumUsd - 580541879.129558) < 1e-6);
  assert.equal(p.maxAumUsd, 1000000000);
});
