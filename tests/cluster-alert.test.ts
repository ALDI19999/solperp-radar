// Tests for cluster selection (lib/clusters.ts), strict address/signature
// validation (lib/address.ts), and the Memo read-back signer check
// (lib/alerts.ts findAlertSubscription) on both clusters.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  CLUSTER_CHAIN_IDS,
  MAINNET_MEMO_DISCLOSURE,
  MEMO_FEE_SOL_ESTIMATE,
  explorerTxUrl,
  parseCluster,
  solscanTxUrl,
} from "../lib/clusters.ts";
import {
  isValidSolanaAddress,
  isValidSolanaSignature,
} from "../lib/address.ts";
import {
  ACTION_HEADERS,
  buildAlertMemo,
  findAlertSubscription,
} from "../lib/alerts.ts";

const WATCH = "DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3";
const SIGNER = "EKWDgGW1Jr8QoCK29qHCoHpx4ZEJbfJDiPeVA2wPcb6g";
const SIG = "5VfESisNvRU4SNbz7PkNfkcJotwjdHEEgrpXGfTSkE37B9bcwmaMARMndsKhQm1zBKaLgqrzGSnpcqJKCdWXZLSm";

test("cluster param: mainnet-beta default, devnet test, junk invalid", () => {
  assert.equal(parseCluster(null), "mainnet-beta");
  assert.equal(parseCluster(undefined), "mainnet-beta");
  assert.equal(parseCluster(""), "mainnet-beta");
  assert.equal(parseCluster("mainnet-beta"), "mainnet-beta");
  assert.equal(parseCluster("mainnet"), "mainnet-beta");
  assert.equal(parseCluster("devnet"), "devnet");
  assert.equal(parseCluster("testnet"), null);
  assert.equal(parseCluster("invalid"), null);
  assert.equal(parseCluster("mainnet-beta-2"), null);
});

test("disclosure wording and fee estimate are exact", () => {
  assert.equal(
    MAINNET_MEMO_DISCLOSURE,
    "Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL network fee, no push/email delivery; Devnet free test mode available."
  );
  assert.equal(MEMO_FEE_SOL_ESTIMATE, 0.000005);
});

test("chain ids + headers advertise both clusters with CORS", () => {
  assert.equal(
    CLUSTER_CHAIN_IDS["mainnet-beta"],
    "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
  );
  assert.equal(
    CLUSTER_CHAIN_IDS.devnet,
    "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1"
  );
  assert.equal(
    ACTION_HEADERS["X-Blockchain-Ids"],
    "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp,solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1"
  );
  assert.equal(ACTION_HEADERS["Access-Control-Allow-Origin"], "*");
  assert.match(ACTION_HEADERS["Access-Control-Allow-Methods"], /GET, POST, OPTIONS/);
  assert.ok(ACTION_HEADERS["X-Action-Version"]);
});

test("explorer urls: mainnet plain, devnet carries ?cluster=devnet", () => {
  assert.equal(solscanTxUrl(SIG, "mainnet-beta"), `https://solscan.io/tx/${SIG}`);
  assert.equal(
    solscanTxUrl(SIG, "devnet"),
    `https://solscan.io/tx/${SIG}?cluster=devnet`
  );
  assert.equal(
    explorerTxUrl(SIG, "mainnet-beta"),
    `https://explorer.solana.com/tx/${SIG}`
  );
  assert.equal(
    explorerTxUrl(SIG, "devnet"),
    `https://explorer.solana.com/tx/${SIG}?cluster=devnet`
  );
});

test("address validation: strict 32-byte base58, junk rejected", () => {
  assert.equal(isValidSolanaAddress(WATCH), true);
  assert.equal(isValidSolanaAddress("invalid-pubkey-123"), false);
  assert.equal(isValidSolanaAddress("invalid"), false);
  assert.equal(isValidSolanaAddress(""), false);
  assert.equal(isValidSolanaAddress("z".repeat(44)), false); // >32 bytes
  assert.equal(isValidSolanaAddress(` ${WATCH}`), false); // no silent trim
  assert.equal(isValidSolanaAddress(123), false);
  assert.equal(isValidSolanaAddress(null), false);
});

test("signature validation: strict 64-byte base58", () => {
  assert.equal(isValidSolanaSignature(SIG), true);
  assert.equal(isValidSolanaSignature("invalid"), false);
  assert.equal(isValidSolanaSignature(WATCH), false); // address is not a sig
  assert.equal(isValidSolanaSignature(""), false);
});

function fakeConn(opts: {
  signer: string;
  memo: string;
  slot?: number;
  sigMemo?: string | null;
}) {
  const calls: string[] = [];
  return {
    calls,
    async getSignaturesForAddress() {
      calls.push("sigs");
      return [
        { signature: "otherSig", slot: 1, err: null, memo: null },
        {
          signature: SIG,
          slot: opts.slot ?? 42,
          err: null,
          memo:
            opts.sigMemo === undefined
              ? `[${opts.memo.length}] ${opts.memo}`
              : opts.sigMemo,
        },
      ];
    },
    async getTransaction(signature: string) {
      calls.push(`tx:${signature}`);
      if (signature !== SIG) return null;
      return {
        slot: opts.slot ?? 42,
        meta: {
          err: null,
          logMessages: [
            `Program log: Memo (len ${opts.memo.length}): "${opts.memo}"`,
          ],
        },
        transaction: {
          message: {
            header: { numRequiredSignatures: 1 },
            accountKeys: [{ toBase58: () => opts.signer }],
          },
        },
      };
    },
  };
}

test("read-back mainnet: memo-field scan + signer verification", async () => {
  const memo = buildAlertMemo(WATCH, 250_000);
  const conn = fakeConn({ signer: SIGNER, memo });
  const sub = await findAlertSubscription(
    conn as never,
    SIGNER,
    "mainnet-beta"
  );
  assert.deepEqual(sub, {
    wallet: WATCH,
    market: "SOL",
    threshold: 250_000,
    signature: SIG,
    slot: 42,
    cluster: "mainnet-beta",
  });
  // Non-memo signature was skipped via the RPC memo field, not fetched.
  assert.deepEqual(conn.calls, ["sigs", `tx:${SIG}`]);
});

test("read-back devnet: same record, devnet cluster tag", async () => {
  const memo = buildAlertMemo(WATCH, 100_000);
  const conn = fakeConn({ signer: SIGNER, memo, slot: 7 });
  const sub = await findAlertSubscription(conn as never, SIGNER, "devnet");
  assert.equal(sub?.cluster, "devnet");
  assert.equal(sub?.threshold, 100_000);
  assert.equal(sub?.slot, 7);
});

test("read-back: memo signed by someone else is not the wallet's record", async () => {
  const memo = buildAlertMemo(WATCH, 250_000);
  const conn = fakeConn({ signer: WATCH, memo }); // signer != queried
  const sub = await findAlertSubscription(
    conn as never,
    SIGNER,
    "mainnet-beta"
  );
  assert.equal(sub, null);
});

test("read-back: signature hint resolves directly; bad hint falls to scan", async () => {
  const memo = buildAlertMemo(WATCH, 500_000);
  const conn = fakeConn({ signer: SIGNER, memo });
  const sub = await findAlertSubscription(
    conn as never,
    SIGNER,
    "mainnet-beta",
    25,
    SIG
  );
  assert.equal(sub?.signature, SIG);
  assert.equal(sub?.threshold, 500_000);
  assert.deepEqual(conn.calls, [`tx:${SIG}`]); // no scan needed

  const conn2 = fakeConn({ signer: SIGNER, memo });
  const sub2 = await findAlertSubscription(
    conn2 as never,
    SIGNER,
    "devnet",
    25,
    "unknownSig"
  );
  assert.equal(sub2?.signature, SIG);
});

test("next.config headers stay in sync with lib ACTION_HEADERS", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const cfg = readFileSync(join(root, "next.config.mjs"), "utf8");
  // Config headers override route headers in Next — a stale "devnet"
  // value here would silently break mainnet Blink unfurls.
  assert.ok(cfg.includes(ACTION_HEADERS["X-Blockchain-Ids"]));
  assert.ok(cfg.includes(`value: "${ACTION_HEADERS["X-Action-Version"]}"`));
  assert.ok(!cfg.includes('value: "devnet"'));
});
