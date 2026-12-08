import { test } from "node:test";
import assert from "node:assert/strict";
import { withTimeout } from "../lib/timeout.ts";

test("withTimeout resolves a fast promise", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 100, "read"), 42);
});

test("withTimeout rejects a hung promise with its label", async () => {
  await assert.rejects(
    withTimeout(new Promise(() => {}), 5, "Solana RPC read"),
    /Solana RPC read timed out after 5ms/
  );
});
