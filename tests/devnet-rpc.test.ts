import assert from "node:assert/strict";
import test from "node:test";
import {
  PUBLIC_DEVNET_RPC_URLS,
  PUBLIC_MAINNET_RPC_URLS,
  clusterRpcUrls,
  devnetRpcUrls,
  mainnetRpcUrls,
  withClusterRpc,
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

test("mainnet RPC candidates put configured endpoint first and dedupe", () => {
  assert.deepEqual(mainnetRpcUrls(PUBLIC_MAINNET_RPC_URLS[0]), [
    ...PUBLIC_MAINNET_RPC_URLS,
  ]);
  assert.equal(
    mainnetRpcUrls("https://example.invalid/rpc")[0],
    "https://example.invalid/rpc"
  );
  assert.equal(PUBLIC_MAINNET_RPC_URLS[0], "https://api.mainnet-beta.solana.com");
});

test("cluster RPC selection never crosses clusters", async () => {
  assert.ok(clusterRpcUrls("mainnet-beta").every((u) => !u.includes("devnet")));
  assert.ok(clusterRpcUrls("devnet").every((u) => u.includes("devnet")));
  const seen: string[] = [];
  const value = await withClusterRpc(
    "mainnet-beta",
    async (url) => {
      seen.push(url);
      return "ok";
    },
    ["https://example.invalid/mainnet"],
    100
  );
  assert.equal(value, "ok");
  assert.deepEqual(seen, ["https://example.invalid/mainnet"]);
});
