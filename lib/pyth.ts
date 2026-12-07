// Pyth on-chain oracle decode — pure functions, unit-tested in
// tests/pyth.test.ts.
//
// Since 26 Aug 2026 every hermes.pyth.network request requires a Pyth API
// key, and the endpoint answers HTTP 401 from this environment (verified
// 6 Dec 2026, two endpoints). The on-chain path needs no key: Pyth's
// sponsored push oracle writes a PriceUpdateV2 account per feed, owned by
// the Pyth receiver program, at a PDA derived from the push-oracle program
// with seeds [shard_id u16 LE, feed_id] (shard 0).
//
// Layout (pyth-solana-receiver-sdk 2.0.0, src/price_update.rs; cross-checked
// against the live SOL/USD account 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE
// on 8 Dec 2026 — discriminator, feed id, price $59.3493, expo -8, Full
// verification, posted slot all match):
//   0..8    discriminator (sha256("account:PriceUpdateV2")[..8])
//   8..40   write_authority (== the account itself for push feeds)
//   40      verification_level: 1 = Full, 0 = Partial (+ num_signatures u8 @41)
//   Full: price_message @41 / Partial: price_message @42
//     feed_id            [u8; 32]
//     price              i64
//     conf               u64
//     exponent           i32
//     publish_time       i64 (unix seconds)
//     prev_publish_time  i64
//     ema_price          i64
//     ema_conf           u64
//   posted_slot          u64 (right after price_message)
// Account length is 134 bytes; a Full update leaves one trailing byte unused.

export const PYTH_PUSH_PROGRAM =
  "pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT";
export const PYTH_RECEIVER_PROGRAM =
  "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
export const PYTH_SOL_USD_FEED_ID =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
// PDA [shard 0, SOL/USD feed id] under PYTH_PUSH_PROGRAM (bump 252,
// verified live 8 Dec 2026). The route re-verifies owner, discriminator
// and feed id at runtime, so a stale constant fails loudly, never silently.
export const PYTH_SOL_USD_ACCOUNT =
  "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const PYTH_PRICE_UPDATE_V2_DISCRIMINATOR = "22f123639d7ef4cd";
export const PYTH_PRICE_UPDATE_V2_LEN = 134;

export interface PythPrice {
  feedId: string;
  price: number;
  conf: number;
  exponent: number;
  publishTime: number; // unix seconds
  publishTimeIso: string;
  prevPublishTime: number;
  emaPrice: number;
  emaConf: number;
  postedSlot: number;
  verification: "Full" | "Partial";
  numSignatures: number | null;
  writeAuthority: string;
}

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

export function decodePythPriceUpdateV2(b: Buffer): PythPrice {
  if (b.length !== PYTH_PRICE_UPDATE_V2_LEN) {
    throw new Error(
      `Pyth PriceUpdateV2: expected ${PYTH_PRICE_UPDATE_V2_LEN} bytes, got ${b.length}`
    );
  }
  const disc = b.subarray(0, 8).toString("hex");
  if (disc !== PYTH_PRICE_UPDATE_V2_DISCRIMINATOR) {
    throw new Error(
      `Pyth PriceUpdateV2: bad discriminator ${disc} (expected ${PYTH_PRICE_UPDATE_V2_DISCRIMINATOR})`
    );
  }
  const levelByte = b[40];
  let verification: "Full" | "Partial";
  let base: number;
  let numSignatures: number | null = null;
  if (levelByte === 1) {
    verification = "Full";
    base = 41;
  } else if (levelByte === 0) {
    verification = "Partial";
    numSignatures = b[41];
    base = 42;
  } else {
    throw new Error(
      `Pyth PriceUpdateV2: unknown verification_level byte ${levelByte}`
    );
  }
  const feedId = b.subarray(base, base + 32).toString("hex");
  const rawPrice = Number(b.readBigInt64LE(base + 32));
  const rawConf = Number(b.readBigUInt64LE(base + 40));
  const exponent = b.readInt32LE(base + 48);
  const publishTime = Number(b.readBigInt64LE(base + 52));
  const prevPublishTime = Number(b.readBigInt64LE(base + 60));
  const rawEma = Number(b.readBigInt64LE(base + 68));
  const rawEmaConf = Number(b.readBigUInt64LE(base + 76));
  const postedSlot = Number(b.readBigUInt64LE(base + 84));
  const scale = Math.pow(10, exponent);
  return {
    feedId,
    price: rawPrice * scale,
    conf: rawConf * scale,
    exponent,
    publishTime,
    publishTimeIso: new Date(publishTime * 1000).toISOString(),
    prevPublishTime,
    emaPrice: rawEma * scale,
    emaConf: rawEmaConf * scale,
    postedSlot,
    verification,
    numSignatures,
    writeAuthority: base58(b.subarray(8, 40)),
  };
}
