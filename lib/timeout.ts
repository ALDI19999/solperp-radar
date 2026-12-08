// Bound a promise that has no AbortSignal of its own (notably
// @solana/web3.js Connection reads) so a hung public RPC cannot hold a
// judge-facing route open indefinitely. The underlying request may finish
// later; callers only stop waiting for it.
// Client leg budget vs /api/venues upstream budget. The venues route
// retries Liquid State once; with the old 8s per-attempt timeout the
// worst case was 2×8s + 1.2s = 17.2s, past the client's 12s abort —
// the homepage flashed DEGRADED/AbortError even though the route would
// have answered with its labelled stale fallback. Keep the server
// worst case strictly inside the client budget (regression-tested).
export const CLIENT_LEG_TIMEOUT_MS = 12_000;
export const LS_ATTEMPT_TIMEOUT_MS = 4_000;
export const LS_RETRY_DELAY_MS = 1_200;
export const LS_WORST_CASE_MS = 2 * LS_ATTEMPT_TIMEOUT_MS + LS_RETRY_DELAY_MS;

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
