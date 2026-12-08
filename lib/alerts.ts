// Solana Actions (Blink) — liquidation-alert subscription for SolPerp Radar.
//
// The action is deliberately the smallest HONEST on-chain action a read-only
// radar can offer: the user signs ONE transaction carrying a single SPL Memo
// instruction that records (wallet watched, market, 24h-liquidation
// threshold) on-chain. 0 SOL is transferred, no new program, no custody —
// the signer pays only the network fee (~0.000005 SOL on mainnet-beta).
// The Radar reads the memo back (findAlertSubscription) so subscribe ->
// read-back is verifiable end to end, with Solscan / Solana Explorer links.
//
// Cluster: mainnet-beta is the default; ?cluster=devnet is the free test
// mode (faucet SOL). See lib/clusters.ts for the parameter design.
// What this does NOT do: it does not promise push/email delivery — there is
// no delivery mechanism. The on-chain record IS the subscription, and the
// description says so explicitly.
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { isValidSolanaAddress } from "./address.ts";
import {
  DEFAULT_CLUSTER,
  MAINNET_MEMO_DISCLOSURE,
  X_BLOCKCHAIN_IDS,
  clusterLabel,
  explorerTxUrl,
  otherCluster,
  solscanTxUrl,
  type AlertCluster,
} from "./clusters.ts";

export type { AlertCluster };
export { MAINNET_MEMO_DISCLOSURE };

// @solana/web3.js 1.98 does not export MEMO_PROGRAM_ID — define it directly
// (the well-known SPL Memo program address, same on mainnet/devnet).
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
export const ALERT_STATUS_URL = `https://solperp-radar.vercel.app${ALERT_STATUS_PATH}`;

export function buildAlertMemo(wallet: string, threshold: number): string {
  return `${ALERT_PREFIX}:${wallet}:${ALERT_MARKET}:${threshold}`;
}

export interface AlertSubscription {
  wallet: string;
  market: string;
  threshold: number;
  signature: string;
  slot: number;
  cluster: AlertCluster;
}

/** Parse a memo string back into a subscription, or null when it is not one. */
export function parseAlertMemo(
  memo: string
): Omit<AlertSubscription, "signature" | "slot" | "cluster"> | null {
  const m = memo.match(
    /^solperp-radar:alert:v1:([1-9A-HJ-NP-Za-km-z]{32,44}):([A-Z]{3}):(\d+)$/
  );
  if (!m) return null;
  if (m[2] !== ALERT_MARKET) return null;
  if (!isValidSolanaAddress(m[1])) return null;
  const threshold = Number(m[3]);
  if (!ALERT_THRESHOLDS.includes(threshold)) return null;
  return { wallet: m[1], market: m[2], threshold };
}

/** Strict address check: base58 decoding to exactly 32 bytes. */
export function isValidPubkey(value: unknown): value is string {
  return isValidSolanaAddress(value);
}

export const THRESHOLD_ERROR_MESSAGE =
  "Threshold must be one of 100000, 250000, 500000, 1000000 (USD) — negative, NaN, fractional or extreme values are not accepted.";

/**
 * Threshold query param -> allowed value.
 * null/undefined/empty means "use the default". Anything that is not the
 * exact allowlisted decimal string (negative, NaN, 1e6, 250000.5, huge
 * numbers, whitespace-padded) is rejected as null — never coerced.
 */
export function parseThreshold(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") {
    return ALERT_DEFAULT_THRESHOLD;
  }
  const hit = ALERT_THRESHOLDS.find((t) => String(t) === raw);
  return hit ?? null;
}

export function formatUsd(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

/** Absolute Action href for one cluster, with Blink parameter templates. */
export function alertActionHref(cluster: AlertCluster): string {
  return `${ALERT_ACTION_URL}?cluster=${cluster}&wallet={wallet}&threshold={threshold}`;
}

function subscribeAction(cluster: AlertCluster): Record<string, unknown> {
  return {
    label:
      cluster === "mainnet-beta"
        ? "Subscribe — Mainnet Memo (~0.000005 SOL fee)"
        : "Subscribe — Devnet free test",
    href: alertActionHref(cluster),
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
  };
}

/**
 * The ActionGetResponse metadata for the alert subscription card.
 * `cluster` is the card's primary mode (mainnet-beta unless the caller
 * asked for devnet); the other cluster is always offered as the second
 * action so the free test mode is one tap away from the mainnet card.
 */
export function alertActionMetadata(
  cluster: AlertCluster = DEFAULT_CLUSTER
): Record<string, unknown> {
  const mode =
    cluster === "mainnet-beta"
      ? "Mainnet-Beta mode (default)."
      : "Devnet free test mode — faucet SOL, no real fee.";
  return {
    title: "SolPerp Radar — Liquidation Alert Subscription",
    icon: ALERT_ICON_URL,
    description:
      `${MAINNET_MEMO_DISCLOSURE} ${mode} ` +
      "Subscribe on-chain to liquidation alerts for a wallet you watch: " +
      "your wallet + 24h-liquidation threshold are recorded in one SPL Memo " +
      "transaction — readable by anyone, no new program, non-custodial. " +
      "This Radar reads the subscription back and shows it with explorer links. " +
      "The on-chain record IS the subscription.",
    label: "Subscribe",
    links: {
      actions: [subscribeAction(cluster), subscribeAction(otherCluster(cluster))],
    },
  };
}

/**
 * Build the unsigned Memo transaction the wallet will sign.
 * Exactly one instruction, to the SPL Memo program, with no account keys
 * and no lamport movement: 0 SOL transferred on either cluster. The only
 * cost is the signer's network fee (~0.000005 SOL on mainnet-beta).
 */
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
 * Extract memo text from a getSignaturesForAddress `memo` field, which
 * RPC returns as "[<byte-length>] <memo text>". Returns null when absent.
 */
export function extractMemoFromSignatureMemo(
  memo: string | null | undefined
): string | null {
  if (!memo) return null;
  const m = memo.match(/^\[\d+\]\s?(.*)$/s);
  return m ? m[1] : memo;
}

type ConfirmedTx = Awaited<ReturnType<Connection["getTransaction"]>>;

/** True when `address` is a required signer of this transaction. */
function txSignedBy(tx: NonNullable<ConfirmedTx>, address: string): boolean {
  const message = tx.transaction.message;
  const numSigners = message.header.numRequiredSignatures;
  // Legacy messages expose accountKeys; v0 messages expose static keys
  // (required signers are always the first static keys).
  const keys =
    "accountKeys" in message
      ? message.accountKeys
      : message.getAccountKeys().staticAccountKeys;
  return keys.slice(0, numSigners).some((k) => k.toBase58() === address);
}

async function subscriptionFromSignature(
  conn: Connection,
  address: string,
  signature: string,
  cluster: AlertCluster
): Promise<AlertSubscription | null> {
  const tx = await conn.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx || tx.meta?.err) return null;
  // The record only counts when the queried wallet actually signed it —
  // a memo that merely mentions an address is not that wallet's record.
  if (!txSignedBy(tx, address)) return null;
  const memo = extractMemoFromLogs(tx.meta?.logMessages);
  if (!memo) return null;
  const parsed = parseAlertMemo(memo);
  if (!parsed) return null;
  return { ...parsed, signature, slot: tx.slot, cluster };
}

/**
 * Find the newest alert subscription written by `address` on this
 * connection's cluster. Scans at most `limit` recent signatures, using
 * the RPC `memo` field to skip non-memo transactions without extra
 * round-trips, then verifies the signer on the matching transaction.
 * Returns null when none is found — the caller must say so honestly
 * instead of inventing one.
 */
export async function findAlertSubscription(
  conn: Connection,
  address: string,
  cluster: AlertCluster = DEFAULT_CLUSTER,
  limit = 25,
  signatureHint?: string
): Promise<AlertSubscription | null> {
  if (signatureHint) {
    const hinted = await subscriptionFromSignature(
      conn,
      address,
      signatureHint,
      cluster
    );
    if (hinted) return hinted;
  }
  const sigs = await conn.getSignaturesForAddress(
    new PublicKey(address),
    { limit },
    "confirmed"
  );
  for (const s of sigs) {
    if (s.err) continue;
    if (s.signature === signatureHint) continue; // already checked above
    if (s.memo !== undefined && s.memo !== null) {
      const memo = extractMemoFromSignatureMemo(s.memo);
      if (!memo || !parseAlertMemo(memo)) continue;
    } else if (s.memo === null) {
      continue; // RPC says: no memo in this transaction
    }
    // s.memo === undefined: provider omitted the field — verify by fetch.
    const sub = await subscriptionFromSignature(conn, address, s.signature, cluster);
    if (sub) return sub;
  }
  return null;
}

/** Status card metadata: shows the subscription found, or honestly says none. */
export function alertStatusMetadata(
  sub: AlertSubscription | null,
  address: string,
  cluster: AlertCluster = DEFAULT_CLUSTER
): Record<string, unknown> {
  const label = clusterLabel(cluster);
  const description = sub
    ? `Subscribed on ${label}: wallet ${sub.wallet} — ${sub.market}, alert when 24h liquidations exceed ${formatUsd(sub.threshold)}. ` +
      `Recorded on-chain: tx ${sub.signature} (slot ${sub.slot}). ` +
      `Solscan: ${solscanTxUrl(sub.signature, cluster)} · Solana Explorer: ${explorerTxUrl(sub.signature, cluster)}. ` +
      `${MAINNET_MEMO_DISCLOSURE} The on-chain record IS the subscription.`
    : `No alert subscription found yet for ${address} on Solana ${label}. ` +
      `Sign the Memo transaction from the Subscribe card first, wait a few seconds for confirmation, then check again. ` +
      `${MAINNET_MEMO_DISCLOSURE} The on-chain record IS the subscription.`;
  const actions: Record<string, unknown>[] = [];
  if (sub) {
    actions.push(
      { label: "View Memo on Solscan", href: solscanTxUrl(sub.signature, cluster) },
      {
        label: "View Memo on Solana Explorer",
        href: explorerTxUrl(sub.signature, cluster),
      }
    );
  }
  actions.push(subscribeAction(cluster), {
    label: "Open the Radar",
    href: ALERT_DEMO_URL,
  });
  return {
    title: sub
      ? "SolPerp Radar — Alert subscription confirmed"
      : "SolPerp Radar — No alert subscription yet",
    icon: ALERT_ICON_URL,
    description,
    label: "Check status",
    links: { actions },
  };
}

/** Solana Actions response headers (Phantom/Solflare Blink unfurl). */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.4",
  // Both clusters are served by this endpoint (cluster query parameter);
  // mainnet-beta first because it is the default.
  "X-Blockchain-Ids": X_BLOCKCHAIN_IDS,
};
