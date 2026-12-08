// Devnet RPC candidates for the optional liquidation-alert Blink.
//
// The official public endpoint is first. The two public fallbacks exist
// because serverless egress can be refused or rate-limited by one provider
// while another still answers; none requires a key. A keyed endpoint can
// still be supplied through DEVNET_RPC_URL and is tried before all public
// candidates. This is resilience only — every candidate reads the same
// Solana devnet ledger.
export const PUBLIC_DEVNET_RPC_URLS = [
  "https://api.devnet.solana.com",
  "https://solana-devnet.api.onfinality.io/public",
  "https://solana-devnet.public.blastapi.io",
] as const;

export function devnetRpcUrls(
  configured = process.env.DEVNET_RPC_URL
): string[] {
  return [...new Set([configured, ...PUBLIC_DEVNET_RPC_URLS].filter(Boolean) as string[])];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`devnet RPC timed out after ${ms}ms`)), ms)
    ),
  ]);
}

/** Try each devnet RPC candidate in order; throw only if every one fails. */
export async function withDevnetRpc<T>(
  run: (url: string) => Promise<T>,
  urls = devnetRpcUrls(),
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
  throw lastError ?? new Error("no devnet RPC candidates configured");
}
