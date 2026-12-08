// RPC candidates for the optional liquidation-alert Blink, per cluster.
//
// Mainnet-Beta is the default (the real Memo record); devnet is the free
// test mode. The official public endpoint is first on each cluster. The
// keyless public fallbacks exist because serverless egress can be refused
// or rate-limited by one provider while another still answers. A keyed
// endpoint can still be supplied through MAINNET_RPC_URL / DEVNET_RPC_URL
// and is tried before all public candidates. This is resilience only —
// every candidate for a cluster reads that same cluster's ledger; a
// mainnet read is never silently served from devnet or vice versa.
import type { AlertCluster } from "./clusters.ts";

export const PUBLIC_MAINNET_RPC_URLS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
  "https://solana.api.onfinality.io/public",
] as const;

export const PUBLIC_DEVNET_RPC_URLS = [
  "https://api.devnet.solana.com",
  "https://solana-devnet.api.onfinality.io/public",
  "https://solana-devnet.public.blastapi.io",
] as const;

export function mainnetRpcUrls(
  configured = process.env.MAINNET_RPC_URL
): string[] {
  return [...new Set([configured, ...PUBLIC_MAINNET_RPC_URLS].filter(Boolean) as string[])];
}

export function devnetRpcUrls(
  configured = process.env.DEVNET_RPC_URL
): string[] {
  return [...new Set([configured, ...PUBLIC_DEVNET_RPC_URLS].filter(Boolean) as string[])];
}

export function clusterRpcUrls(cluster: AlertCluster): string[] {
  return cluster === "mainnet-beta" ? mainnetRpcUrls() : devnetRpcUrls();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`RPC timed out after ${ms}ms`)), ms)
    ),
  ]);
}

/** Try each RPC candidate in order; throw only if every one fails. */
export async function withRpcCandidates<T>(
  run: (url: string) => Promise<T>,
  urls: string[],
  timeoutMs = 6_000
): Promise<T> {
  let lastError: unknown = null;
  for (const url of urls) {
    try {
      return await withTimeout(run(url), timeoutMs);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("no RPC candidates configured");
}

/** Try each devnet RPC candidate in order; throw only if every one fails. */
export async function withDevnetRpc<T>(
  run: (url: string) => Promise<T>,
  urls = devnetRpcUrls(),
  timeoutMs = 6_000
): Promise<T> {
  return withRpcCandidates(run, urls, timeoutMs);
}

/** Run `run` against the given cluster's RPC candidates, in order. */
export async function withClusterRpc<T>(
  cluster: AlertCluster,
  run: (url: string) => Promise<T>,
  urls = clusterRpcUrls(cluster),
  timeoutMs = 6_000
): Promise<T> {
  return withRpcCandidates(run, urls, timeoutMs);
}
