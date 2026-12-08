// Bound a promise that has no AbortSignal of its own (notably
// @solana/web3.js Connection reads) so a hung public RPC cannot hold a
// judge-facing route open indefinitely. The underlying request may finish
// later; callers only stop waiting for it.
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
