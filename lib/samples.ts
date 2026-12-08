// 1-click real mainnet sample wallets + shareable-link / Blink handoff
// helpers for the Wallet Risk Check. Pure functions, unit-tested in
// tests/samples.test.ts.
//
// Every sample below is a real public mainnet wallet verified live via
// /api/wallet-risk on 8 Dec 2026 — never a mock address:
//   velocity-live : 3 open Velocity positions (ETH/SOL/HYPE-PERP).
//   drift-frozen  : 1 Drift v2 SOL-PERP long, frozen since the protocol
//                   paused (AMM state frozen at slot 410,366,402);
//                   shown with NO risk score.
//   drift-frozen-partial: Drift account holds 3 frozen positions, but only
//                   the SOL-PERP one has a frozen reference price in this
//                   route; the 2 non-SOL positions are excluded and the UI
//                   labels the result a partial read. Never claim 3 shown.
import { isValidSolanaAddress } from "./address.ts";
import type { AlertCluster } from "./clusters.ts";

export interface SampleWallet {
  id: string;
  label: string;
  address: string;
  kind: "velocity-live" | "drift-frozen";
}

export const SAMPLE_WALLETS: SampleWallet[] = [
  {
    id: "velocity-live",
    label: "1-Click: live Velocity positions",
    address: "DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3",
    kind: "velocity-live",
  },
  {
    id: "drift-frozen",
    label: "1-Click: frozen Drift v2 position",
    address: "EKWDgGW1Jr8QoCK29qHCoHpx4ZEJbfJDiPeVA2wPcb6g",
    kind: "drift-frozen",
  },
  {
    id: "drift-frozen-partial",
    label: "1-Click: frozen Drift v2 SOL-PERP (partial read)",
    address: "HBEgiWM5z2ARWAMSsFDxQzKH2SQ7e6BWJDA2HJL4AUy7",
    kind: "drift-frozen",
  },
];

/** Parse ?wallet= from a query string; null when absent or not a valid address. */
export function parseWalletParam(
  search: string | URLSearchParams
): string | null {
  const q =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const w = q.get("wallet")?.trim() ?? "";
  return isValidSolanaAddress(w) ? w : null;
}

export type WalletParamState =
  | { kind: "absent" }
  | { kind: "valid"; wallet: string }
  | { kind: "invalid"; raw: string; message: string };

/**
 * Classify ?wallet= so the UI can SAY when a shared link carries a bad
 * address instead of silently ignoring it (/?wallet=invalid-pubkey-123
 * must show a clear message, not a blank check). Absent and empty are
 * "absent" (nothing was asked); present-but-invalid is its own state.
 */
export function walletParamState(
  search: string | URLSearchParams
): WalletParamState {
  const q =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const raw = q.get("wallet");
  if (raw === null || raw.trim() === "") return { kind: "absent" };
  const w = raw.trim();
  if (isValidSolanaAddress(w)) return { kind: "valid", wallet: w };
  return {
    kind: "invalid",
    raw: w,
    message:
      `"${w}" is not a valid Solana wallet address — paste a base58 ` +
      `address (32–44 characters) or tap a 1-Click sample. No check was run.`,
  };
}

/** Shareable risk-check link for a wallet (relative path). */
export function shareableRiskPath(wallet: string): string {
  return `/?wallet=${encodeURIComponent(wallet.trim())}`;
}

/**
 * Map a worst risk score (0..100, null = unknown/frozen-only) to the
 * Blink alert threshold handed off to /alert. Higher risk -> lower
 * 24h-liquidation threshold so the alert arms earlier. Thresholds are
 * the allowlist in lib/alerts.ts ALERT_THRESHOLDS.
 */
export function thresholdFromRiskScore(score: number | null): number {
  if (score == null || !isFinite(score)) return 250_000;
  if (score >= 75) return 100_000;
  if (score >= 50) return 250_000;
  if (score >= 25) return 500_000;
  return 1_000_000;
}

/**
 * /alert handoff URL carrying the checked wallet + armed threshold.
 * Cluster defaults to mainnet-beta on /alert, so it is only spelled out
 * when the caller explicitly wants the devnet free test mode.
 */
export function alertHandoffPath(
  wallet: string,
  worstRiskScore: number | null,
  cluster?: AlertCluster
): string {
  const q = new URLSearchParams({
    wallet: wallet.trim(),
    threshold: String(thresholdFromRiskScore(worstRiskScore)),
  });
  if (cluster) q.set("cluster", cluster);
  return `/alert?${q.toString()}`;
}
