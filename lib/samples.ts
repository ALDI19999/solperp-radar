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
//   drift-frozen-3: 3 Drift v2 positions, all frozen, no risk score.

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
    id: "drift-frozen-3",
    label: "1-Click: 3 frozen Drift v2 positions",
    address: "HBEgiWM5z2ARWAMSsFDxQzKH2SQ7e6BWJDA2HJL4AUy7",
    kind: "drift-frozen",
  },
];

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Parse ?wallet= from a query string; null when absent or not base58-shaped. */
export function parseWalletParam(
  search: string | URLSearchParams
): string | null {
  const q =
    typeof search === "string" ? new URLSearchParams(search) : search;
  const w = q.get("wallet")?.trim() ?? "";
  return BASE58_RE.test(w) ? w : null;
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

/** /alert handoff URL carrying the checked wallet + armed threshold. */
export function alertHandoffPath(
  wallet: string,
  worstRiskScore: number | null
): string {
  const q = new URLSearchParams({
    wallet: wallet.trim(),
    threshold: String(thresholdFromRiskScore(worstRiskScore)),
  });
  return `/alert?${q.toString()}`;
}
