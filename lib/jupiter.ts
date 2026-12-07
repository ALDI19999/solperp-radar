// Jupiter Perpetuals (JLP pool) raw-account decode — pure functions,
// unit-tested in tests/jupiter.test.ts.
//
// Program PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu, single JLP pool
// 5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq. Offsets come from the
// program's account layouts as published by the Carbon decoder
// (carbon-jupiter-perpetuals-decoder 3.0.0, generated from the deployed
// program) and Jupiter's developer docs (developers.jup.ag/docs/perps,
// docs.jup.ag technical reference, updated 27 Nov 2026). Borsh layout:
// fields in declaration order, no padding.
//
// Verified live 8 Dec 2026 against all six custodies: discriminators,
// pool/mint pubkeys, decimals, oracle accounts (SOL custody points at the
// Pyth SOL/USD push PDA 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE),
// oracle type Pyth, perms, target ratios, assets (owned/locked/
// guaranteedUsd/globalShortSizes), funding lastUpdate timestamps and the
// jump-rate curve all decode to sane values; Pool name "Pool", 6 custodies
// in docs order, AUM $580,541,879.
//
// Custody (discriminator 01b830515d833f91), offsets:
//   8..40   pool            Pubkey
//   40..72  mint            Pubkey
//   72..104 token_account   Pubkey
//   104     decimals        u8
//   105     is_stable       bool
//   106     oracle          OracleParams:
//             106..138 oracle_account Pubkey
//             138      oracle_type    u8 (0 None, 1 Test, 2 Pyth)
//             139..147 buffer         u64
//             147..151 max_price_age_sec u32
//   151     pricing         PricingParams (6 x u64):
//             trade_impact_fee_scalar, buffer, swap_spread,
//             max_leverage (x1e4: 5_000_000 = 500x),
//             max_global_long_sizes, max_global_short_sizes (USD, 6dp)
//   199..206 permissions     7 x bool (swap, add/remove liq, inc/dec
//             position, collateral withdrawal, liquidate)
//   206..214 target_ratio_bps u64
//   214     assets          Assets (6 x u64):
//             fees_reserves, owned, locked (token atoms),
//             guaranteed_usd, global_short_sizes,
//             global_short_average_prices (USD, 6dp)
//   262     funding_rate_state FundingRateState:
//             cumulative_interest_rate u128, last_update i64,
//             hourly_funding_dbps u64 (legacy — 0 on every custody;
//             the live borrow rate comes from jump_rate_state)
//   294     bump            u8
//   295     token_account_bump u8
//   296..304 increase_position_bps u64
//   304..312 decrease_position_bps u64
//   312..320 max_position_size_usd u64 (6dp)
//   320..352 doves_oracle    Pubkey
//   352     jump_rate_state JumpRateState (4 x u64, bps):
//             min_rate_bps, max_rate_bps, target_rate_bps,
//             target_utilization_rate (x1e9: 800_000_000 = 80%)
//   ... (price_impact_buffer, borrow/lend params, debt, staking and
//   withdrawal-limit fields follow; not decoded here — account is 2000
//   bytes allocated, struct ends ~1117)
//
// Pool (discriminator f19a6d0411b16dbc):
//   8..12   name            String (u32 len + bytes)
//   12+len  custodies       Vec<Pubkey> (u32 count + 32-byte entries)
//   ...     aum_usd         u128 (6dp, right after custodies)
//   ...     limit.max_aum_usd u128 (first field of Limit, after aum_usd)

export const JUPITER_PERPS_PROGRAM =
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
export const JUPITER_POOL = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";
export const JUPITER_CUSTODY_DISCRIMINATOR = "01b830515d833f91";
export const JUPITER_POOL_DISCRIMINATOR = "f19a6d0411b16dbc";
export const USD_DECIMALS = 1e6;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(buf: Buffer): string {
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

export const u64 = (b: Buffer, o: number) => Number(b.readBigUInt64LE(o));
export const i64 = (b: Buffer, o: number) => Number(b.readBigInt64LE(o));
export const u128 = (b: Buffer, o: number) =>
  b.readBigUInt64LE(o) + (b.readBigUInt64LE(o + 8) << 64n);
export const pubkey = (b: Buffer, o: number) =>
  base58(Buffer.from(b.subarray(o, o + 32)));

export interface JupiterCustody {
  pool: string;
  mint: string;
  tokenAccount: string;
  decimals: number;
  isStable: boolean;
  oracleAccount: string;
  oracleType: number; // 0 None, 1 Test, 2 Pyth
  oracleBuffer: number;
  oracleMaxPriceAgeSec: number;
  maxLeverageX: number;
  maxGlobalLongUsd: number;
  maxGlobalShortUsd: number;
  permissions: {
    allowSwap: boolean;
    allowAddLiquidity: boolean;
    allowRemoveLiquidity: boolean;
    allowIncreasePosition: boolean;
    allowDecreasePosition: boolean;
    allowCollateralWithdrawal: boolean;
    allowLiquidatePosition: boolean;
  };
  targetRatioBps: number;
  feesReserves: number;
  owned: number; // token atoms
  locked: number; // token atoms
  guaranteedUsd: number; // USD, 6dp — borrowed USD backing all longs
  globalShortSizesUsd: number; // USD, 6dp — total short open interest
  globalShortAveragePrice: number; // USD, 6dp
  fundingCumulativeInterestRate: bigint;
  fundingLastUpdate: number; // unix seconds
  hourlyFundingDbps: number;
  increasePositionBps: number;
  decreasePositionBps: number;
  maxPositionSizeUsd: number;
  dovesOracle: string;
  jumpMinRateBps: number;
  jumpMaxRateBps: number;
  jumpTargetRateBps: number;
  jumpTargetUtilization: number; // 0..1 (stored x1e9)
}

export function decodeJupiterCustody(b: Buffer): JupiterCustody {
  const disc = b.subarray(0, 8).toString("hex");
  if (disc !== JUPITER_CUSTODY_DISCRIMINATOR) {
    throw new Error(
      `Jupiter Custody: bad discriminator ${disc} (expected ${JUPITER_CUSTODY_DISCRIMINATOR})`
    );
  }
  if (b.length < 384) {
    throw new Error(`Jupiter Custody: too short (${b.length} bytes)`);
  }
  const p = (i: number) => b[199 + i] === 1;
  return {
    pool: pubkey(b, 8),
    mint: pubkey(b, 40),
    tokenAccount: pubkey(b, 72),
    decimals: b[104],
    isStable: b[105] === 1,
    oracleAccount: pubkey(b, 106),
    oracleType: b[138],
    oracleBuffer: u64(b, 139),
    oracleMaxPriceAgeSec: b.readUInt32LE(147),
    maxLeverageX: u64(b, 175) / 1e4,
    maxGlobalLongUsd: u64(b, 183) / USD_DECIMALS,
    maxGlobalShortUsd: u64(b, 191) / USD_DECIMALS,
    permissions: {
      allowSwap: p(0),
      allowAddLiquidity: p(1),
      allowRemoveLiquidity: p(2),
      allowIncreasePosition: p(3),
      allowDecreasePosition: p(4),
      allowCollateralWithdrawal: p(5),
      allowLiquidatePosition: p(6),
    },
    targetRatioBps: u64(b, 206),
    feesReserves: u64(b, 214),
    owned: u64(b, 222),
    locked: u64(b, 230),
    guaranteedUsd: u64(b, 238) / USD_DECIMALS,
    globalShortSizesUsd: u64(b, 246) / USD_DECIMALS,
    globalShortAveragePrice: u64(b, 254) / USD_DECIMALS,
    fundingCumulativeInterestRate: u128(b, 262),
    fundingLastUpdate: i64(b, 278),
    hourlyFundingDbps: u64(b, 286),
    increasePositionBps: u64(b, 296),
    decreasePositionBps: u64(b, 304),
    maxPositionSizeUsd: u64(b, 312) / USD_DECIMALS,
    dovesOracle: pubkey(b, 320),
    jumpMinRateBps: u64(b, 352),
    jumpMaxRateBps: u64(b, 360),
    jumpTargetRateBps: u64(b, 368),
    jumpTargetUtilization: u64(b, 376) / 1e9,
  };
}

// Utilization the way Jupiter's docs define it: locked / owned.
export function custodyUtilization(c: Pick<JupiterCustody, "owned" | "locked">): number {
  return c.owned > 0 ? c.locked / c.owned : 0;
}

// Current borrow rate (annual APR %) from the Gauntlet jump-rate curve:
// linear from min_rate to target_rate up to target utilization, then
// linear from target_rate to max_rate up to 100% utilization.
// Derived on-chain (jump params + utilization), not a venue quote.
export function jumpBorrowAprPct(
  utilization: number,
  c: Pick<
    JupiterCustody,
    | "jumpMinRateBps"
    | "jumpMaxRateBps"
    | "jumpTargetRateBps"
    | "jumpTargetUtilization"
  >
): number {
  const t = c.jumpTargetUtilization;
  let annualBps: number;
  if (t <= 0 || t >= 1) {
    annualBps = c.jumpTargetRateBps;
  } else if (utilization <= t) {
    annualBps =
      c.jumpMinRateBps +
      ((c.jumpTargetRateBps - c.jumpMinRateBps) * utilization) / t;
  } else {
    annualBps =
      c.jumpTargetRateBps +
      ((c.jumpMaxRateBps - c.jumpTargetRateBps) * (utilization - t)) / (1 - t);
  }
  return annualBps / 100;
}

export interface JupiterPool {
  name: string;
  custodies: string[];
  aumUsd: number;
  maxAumUsd: number;
}

export function decodeJupiterPool(b: Buffer): JupiterPool {
  const disc = b.subarray(0, 8).toString("hex");
  if (disc !== JUPITER_POOL_DISCRIMINATOR) {
    throw new Error(
      `Jupiter Pool: bad discriminator ${disc} (expected ${JUPITER_POOL_DISCRIMINATOR})`
    );
  }
  const nameLen = b.readUInt32LE(8);
  const name = b.subarray(12, 12 + nameLen).toString("utf8");
  const n = b.readUInt32LE(12 + nameLen);
  const custodies: string[] = [];
  for (let i = 0; i < n; i++) {
    custodies.push(pubkey(b, 16 + nameLen + 32 * i));
  }
  const aumOff = 16 + nameLen + 32 * n;
  return {
    name,
    custodies,
    aumUsd: Number(u128(b, aumOff)) / USD_DECIMALS,
    maxAumUsd: Number(u128(b, aumOff + 16)) / USD_DECIMALS,
  };
}
