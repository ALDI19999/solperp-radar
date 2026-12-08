// Solana Actions (Blink) — liquidation-alert subscription for SolPerp Radar.
//
// The action is deliberately the smallest HONEST on-chain action a read-only
// radar can offer: the user signs ONE transaction carrying a Memo instruction
// that records (wallet watched, market, 24h-liquidation threshold) on-chain.
// No funds move, no new program, no new key. The Radar reads the memo back
// (findAlertSubscription) so subscribe -> read-back is verifiable end to end.
// Devnet only: judges can try it with faucet SOL, zero mainnet risk.
// What this does NOT do: it does not promise push/email delivery — there is
// no delivery mechanism. The on-chain record IS the subscription, and the
// description says so explicitly.
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

// @solana/web3.js 1.98 does not export MEMO_PROGRAM_ID — define it directly
// (the well-known Memo program address, same on mainnet/devnet).
export const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

export const ALERT_MEMO_PROGRAM_ID = MEMO_PROGRAM_ID.toBase58();
export const ALERT_PREFIX = "solperp-radar:alert:v1";
export const ALERT_MARKET = "SOL";
export const ALERT_THRESHOLDS = [100_000, 250_000, 500_000, 1_000_000];
export const ALERT_DEFAULT_THRESHOLD = 250_000;
export const ALERT_ICON_URL = "https://solperp-radar.vercel.app/alert-icon.png";
export const ALERT_DEMO_URL = "https://solperp-radar.vercel.app";
export const ALERT_ACTION_PATH = "/api/actions/alert";
export const ALERT_ACTION_URL = `https://solperp-radar.vercel.app${ALERT_ACTION_PATH}`;
export const ALERT_STATUS_PATH = "/api/actions/alert/status";

export function buildAlertMemo(wallet: string, threshold: number): string {
  return `${ALERT_PREFIX}:${wallet}:${ALERT_MARKET}:${threshold}`;
}

export interface AlertSubscription {
  wallet: string;
  market: string;
  threshold: number;
  signature: string;
  slot: number;
}

/** Parse a memo string back into a subscription, or null when it is not one. */
export function parseAlertMemo(
  memo: string
): Omit<AlertSubscription, "signature" | "slot"> | null {
  const m = memo.match(
    /^solperp-radar:alert:v1:([1-9A-HJ-NP-Za-km-z]{32,44}):([A-Z]{3}):(\d+)$/
  );
  if (!m) return null;
  if (m[2] !== ALERT_MARKET) return null;
  const threshold = Number(m[3]);
  if (!ALERT_THRESHOLDS.includes(threshold)) return null;
  return { wallet: m[1], market: m[2], threshold };
}

export function isValidPubkey(value: string): boolean {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

/** Threshold query param -> allowed value. null/empty means "use the default". */
export function parseThreshold(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") {
    return ALERT_DEFAULT_THRESHOLD;
  }
  const n = Number(raw);
  if (!Number.isInteger(n)) return null;
  return ALERT_THRESHOLDS.includes(n) ? n : null;
}

export function formatUsd(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

/** The ActionGetResponse metadata for the alert subscription card. */
export function alertActionMetadata(): Record<string, unknown> {
  return {
    title: "SolPerp Radar — Liquidation Alert Subscription",
    icon: ALERT_ICON_URL,
    description:
      "Subscribe on-chain (Solana devnet) to liquidation alerts for a wallet you watch. " +
      "Your wallet + 24h-liquidation threshold are recorded in a Memo transaction — readable by anyone, " +
      "no funds move, no new program. This Radar reads the subscription back and shows it. " +
      "No push/email delivery: the on-chain record IS the subscription. Test only — devnet SOL from a faucet.",
    label: "Subscribe",
    links: {
      actions: [
        {
          label: "Subscribe to alerts",
          href: `${ALERT_ACTION_URL}?wallet={wallet}&threshold={threshold}`,
          parameters: [
            {
              name: "wallet",
              label: "Wallet to watch (Solana address)",
              required: true,
              pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$",
              patternDescription:
                "A valid Solana wallet address (base58, 32-44 characters)",
            },
            {
              name: "threshold",
              label: "Alert when 24h liquidations exceed (USD)",
              required: true,
              type: "select",
              options: ALERT_THRESHOLDS.map((t) => ({
                label: formatUsd(t),
                value: String(t),
                selected: t === ALERT_DEFAULT_THRESHOLD,
              })),
            },
          ],
        },
      ],
    },
  };
}

/** Build the unsigned memo transaction the wallet will sign. */
export function buildAlertTransaction(args: {
  account: string;
  wallet: string;
  threshold: number;
  blockhash: string;
}): Transaction {
  const memo = buildAlertMemo(args.wallet, args.threshold);
  const tx = new Transaction();
  tx.add(
    new TransactionInstruction({
      keys: [],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(memo, "utf8"),
    })
  );
  tx.feePayer = new PublicKey(args.account);
  tx.recentBlockhash = args.blockhash;
  return tx;
}

/** Extract the memo text from a confirmed transaction's program logs. */
export function extractMemoFromLogs(logMessages: string[] | null | undefined): string | null {
  if (!logMessages) return null;
  for (const line of logMessages) {
    const m = line.match(/^Program log: Memo \(len \d+\): "(.*)"$/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Find the newest alert subscription written by `address` on this connection
 * (devnet). Scans at most `limit` recent signatures. Returns null when none
 * is found — the caller must say so honestly instead of inventing one.
 */
export async function findAlertSubscription(
  conn: Connection,
  address: string,
  limit = 25
): Promise<AlertSubscription | null> {
  const sigs = await conn.getSignaturesForAddress(new PublicKey(address), { limit }, "confirmed");
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await conn.getTransaction(s.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) continue;
    const memo = extractMemoFromLogs(tx.meta?.logMessages);
    if (!memo) continue;
    const parsed = parseAlertMemo(memo);
    if (!parsed) continue;
    return { ...parsed, signature: s.signature, slot: s.slot };
  }
  return null;
}

/** Status card metadata: shows the subscription found, or honestly says none. */
export function alertStatusMetadata(sub: AlertSubscription | null, address: string): Record<string, unknown> {
  const description = sub
    ? `Subscribed on devnet: wallet ${sub.wallet} — ${sub.market}, alert when 24h liquidations exceed ${formatUsd(sub.threshold)}. ` +
      `Recorded on-chain: tx ${sub.signature.slice(0, 8)}…${sub.signature.slice(-8)} (slot ${sub.slot}). ` +
      `No funds moved; the on-chain record IS the subscription.`
    : `No alert subscription found yet for ${address} on Solana devnet. ` +
      `Sign the Memo transaction from the Subscribe card first, wait a few seconds for confirmation, then check again. ` +
      `No funds move; the on-chain record IS the subscription.`;
  return {
    title: sub
      ? "SolPerp Radar — Alert subscription confirmed"
      : "SolPerp Radar — No alert subscription yet",
    icon: ALERT_ICON_URL,
    description,
    label: "Check status",
    links: {
      actions: [
        {
          label: "Subscribe to alerts",
          href: `${ALERT_ACTION_URL}?wallet={wallet}&threshold={threshold}`,
          parameters: [
            {
              name: "wallet",
              label: "Wallet to watch (Solana address)",
              required: true,
            },
            {
              name: "threshold",
              label: "Alert when 24h liquidations exceed (USD)",
              required: true,
              type: "select",
              options: ALERT_THRESHOLDS.map((t) => ({
                label: formatUsd(t),
                value: String(t),
                selected: t === ALERT_DEFAULT_THRESHOLD,
              })),
            },
          ],
        },
        {
          label: "Open the Radar",
          href: ALERT_DEMO_URL,
        },
      ],
    },
  };
}

/** Solana Actions response headers (Phantom/Solflare Blink unfurl). */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "devnet",
};
