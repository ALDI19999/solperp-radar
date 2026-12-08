import assert from "node:assert/strict";
import test from "node:test";
import {
  PUBLIC_DEVNET_RPC_URLS,
  devnetRpcUrls,
  withDevnetRpc,
} from "../lib/devnet-rpc.ts";

test("devnet RPC candidates put configured endpoint first and dedupe", () => {
  assert.deepEqual(devnetRpcUrls(PUBLIC_DEVNET_RPC_URLS[0]), [
    ...PUBLIC_DEVNET_RPC_URLS,
  ]);
  assert.equal(devnetRpcUrls("https://example.invalid/rpc")[0], "https://example.invalid/rpc");
});

test("devnet RPC helper falls through failures to the next candidate", async () => {
  const seen: string[] = [];
  const value = await withDevnetRpc(
    async (url) => {
      seen.push(url);
      if (url.endsWith("first")) throw new Error("refused");
      return "ok";
    },
    ["https://example.invalid/first", "https://example.invalid/second"],
    100
  );
  assert.equal(value, "ok");
  assert.deepEqual(seen, [
    "https://example.invalid/first",
    "https://example.invalid/second",
  ]);
});
