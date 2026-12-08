// Pure base58 validation for Solana addresses / signatures.
//
// Deliberately dependency-free so the client bundle (HomeClient) can
// validate a pasted / ?wallet= address without pulling in @solana/web3.js.
// A Solana address is exactly 32 decoded bytes; a transaction signature
// is exactly 64. A base58-shaped string of the right character length is
// NOT enough (e.g. 44 'z' characters decode to more than 32 bytes), so we
// actually decode and count bytes.

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_INDEX = new Map([...BASE58_ALPHABET].map((c, i) => [c, i]));

/** Decode base58 to bytes, or null when any character is not base58. */
export function decodeBase58(value: string): Uint8Array | null {
  if (!value) return null;
  let leadingZeros = 0;
  while (leadingZeros < value.length && value[leadingZeros] === "1") {
    leadingZeros++;
  }
  // Big-endian base-256 accumulator.
  const bytes: number[] = [];
  for (const ch of value) {
    const digit = BASE58_INDEX.get(ch);
    if (digit === undefined) return null;
    let carry = digit;
    for (let i = bytes.length - 1; i >= 0; i--) {
      const n = bytes[i] * 58 + carry;
      bytes[i] = n & 0xff;
      carry = n >> 8;
    }
    while (carry > 0) {
      bytes.unshift(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

/** True when `value` is a canonical Solana address (base58, 32 bytes). */
export function isValidSolanaAddress(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v !== value || v.length < 32 || v.length > 44) return false;
  const decoded = decodeBase58(v);
  return decoded !== null && decoded.length === 32;
}

/** True when `value` is a Solana transaction signature (base58, 64 bytes). */
export function isValidSolanaSignature(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v !== value || v.length < 64 || v.length > 88) return false;
  const decoded = decodeBase58(v);
  return decoded !== null && decoded.length === 64;
}

export const INVALID_ADDRESS_MESSAGE =
  "Enter a valid Solana wallet address (base58, 32–44 characters, decoding to 32 bytes).";
