// Velocity PerpMarket raw-account decode — pure functions, unit-tested in
// tests/velocity.test.ts. Offsets come from the program's deployed IDL
// (Velocity SDK IDL v2.169.0, @velocity-exchange/sdk): the layout computed
// from that IDL totals exactly 1560 bytes = the live account size, and the
// market-name offset (424) matches the raw bytes.

export const PRICE = 1e6; // Drift/Velocity PRICE_PRECISION
export const BASE = 1e9; // BASE_PRECISION
export const MARGIN_PCT = 100; // margin ratios stored with precision 10_000 -> /100 = percent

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

export const i64 = (b: Buffer, o: number) => Number(b.readBigInt64LE(o));
export const u64 = (b: Buffer, o: number) => Number(b.readBigUInt64LE(o));
export const i128 = (b: Buffer, o: number) =>
  b.readBigInt64LE(o + 8) * (1n << 64n) + b.readBigUInt64LE(o);

export function decodeVelocity(b: Buffer, slot: number) {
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
