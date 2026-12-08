// Cluster selection for the liquidation-alert Blink (Solana Actions).
//
// Design: one optional query parameter, `cluster`, on every Blink surface
// (/alert, /api/actions/alert, /api/actions/alert/status):
//
//   (absent)            -> mainnet-beta   (the default, real record)
//   ?cluster=mainnet-beta -> mainnet-beta (canonical explicit form)
//   ?cluster=mainnet    -> mainnet-beta   (accepted alias)
//   ?cluster=devnet     -> devnet         (free test mode, faucet SOL)
//   anything else       -> invalid; callers answer 400, never 500
//
// The parameter rides in the Action href itself
// (/api/actions/alert?cluster=devnet&wallet={wallet}&threshold={threshold}),
// which is plain Solana Actions: the wallet POSTs to the href the card
// gave it, so the cluster the user picked is the cluster whose RPC builds
// the blockhash and whose ledger the status read-back checks. No header
// negotiation, no state, nothing custodial — the transaction is one SPL
// Memo instruction on either cluster, 0 SOL transferred.

export type AlertCluster = "mainnet-beta" | "devnet";

export const DEFAULT_CLUSTER: AlertCluster = "mainnet-beta";

/** CAIP-2 chain ids advertised in X-Blockchain-Ids (both clusters). */
export const CLUSTER_CHAIN_IDS: Record<AlertCluster, string> = {
  "mainnet-beta": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  devnet: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

export const X_BLOCKCHAIN_IDS = [
  CLUSTER_CHAIN_IDS["mainnet-beta"],
  CLUSTER_CHAIN_IDS.devnet,
].join(",");

/**
 * Prominent disclosure shown on the Blink card, the /alert page and the
 * README. Exact wording is a product requirement — keep verbatim.
 */
export const MAINNET_MEMO_DISCLOSURE =
  "Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL network fee, no push/email delivery; Devnet free test mode available.";

/** Estimated network fee for one single-signature Memo transaction. */
export const MEMO_FEE_SOL_ESTIMATE = 0.000005;

/**
 * Parse the `cluster` query parameter.
 * Absent/empty -> the mainnet-beta default. Unknown -> null (invalid).
 */
export function parseCluster(
  raw: string | null | undefined
): AlertCluster | null {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_CLUSTER;
  const v = raw.trim().toLowerCase();
  if (v === "mainnet-beta" || v === "mainnet") return "mainnet-beta";
  if (v === "devnet") return "devnet";
  return null;
}

export const INVALID_CLUSTER_MESSAGE =
  "cluster must be mainnet-beta (default) or devnet (free test mode).";

export function clusterLabel(cluster: AlertCluster): string {
  return cluster === "mainnet-beta" ? "Mainnet-Beta" : "Devnet (free test)";
}

/** The other cluster — used to offer the alternative action on a card. */
export function otherCluster(cluster: AlertCluster): AlertCluster {
  return cluster === "mainnet-beta" ? "devnet" : "mainnet-beta";
}

/** Clickable Solscan link for a Memo transaction signature. */
export function solscanTxUrl(signature: string, cluster: AlertCluster): string {
  const base = `https://solscan.io/tx/${signature}`;
  return cluster === "devnet" ? `${base}?cluster=devnet` : base;
}

/** Clickable Solana Explorer link for a Memo transaction signature. */
export function explorerTxUrl(signature: string, cluster: AlertCluster): string {
  const base = `https://explorer.solana.com/tx/${signature}`;
  return cluster === "devnet" ? `${base}?cluster=devnet` : base;
}
