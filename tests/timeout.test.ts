import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLIENT_LEG_TIMEOUT_MS,
  LS_WORST_CASE_MS,
  withTimeout,
} from "../lib/timeout.ts";

test("withTimeout resolves a fast promise", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 100, "read"), 42);
});

test("withTimeout rejects a hung promise with its label", async () => {
  await assert.rejects(
    withTimeout(new Promise(() => {}), 5, "Solana RPC read"),
    /Solana RPC read timed out after 5ms/
  );
});

test("venues upstream worst case fits inside the client leg budget", () => {
  // Regression: 2 Liquid State attempts at the old 8s timeout + 1.2s
  // retry delay = 17.2s > 12s client abort -> homepage DEGRADED flash.
  assert.ok(
    LS_WORST_CASE_MS < CLIENT_LEG_TIMEOUT_MS,
    `${LS_WORST_CASE_MS}ms must stay under ${CLIENT_LEG_TIMEOUT_MS}ms`
  );
});
