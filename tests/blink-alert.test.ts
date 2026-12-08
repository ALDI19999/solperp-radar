// Tests for the liquidation-alert Blink (lib/alerts.ts) — the exact code the
// GET/POST action routes call. Run: npm test (Node's built-in test runner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Transaction } from "@solana/web3.js";
import {
  ALERT_DEFAULT_THRESHOLD,
  ALERT_MEMO_PROGRAM_ID,
  ALERT_THRESHOLDS,
  MAINNET_MEMO_DISCLOSURE,
  alertActionMetadata,
  alertStatusMetadata,
  buildAlertMemo,
  buildAlertTransaction,
  extractMemoFromLogs,
  extractMemoFromSignatureMemo,
  isValidPubkey,
  parseAlertMemo,
  parseThreshold,
} from "../lib/alerts.ts";

const WATCH = "DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3"; // real Drift user (public)

test("memo: build/parse round-trip for every allowed threshold", () => {
  for (const t of ALERT_THRESHOLDS) {
    const memo = buildAlertMemo(WATCH, t);
    assert.equal(memo, `solperp-radar:alert:v1:${WATCH}:SOL:${t}`);
    const parsed = parseAlertMemo(memo);
    assert.deepEqual(parsed, { wallet: WATCH, market: "SOL", threshold: t });
  }
});

test("memo: parse rejects garbage, wrong prefix, bad threshold, bad market", () => {
  assert.equal(parseAlertMemo("hello world"), null);
  assert.equal(parseAlertMemo("solperp-radar:alert:v1:xxx:SOL:250000"), null); // bad wallet
  assert.equal(parseAlertMemo(`solperp-radar:alert:v1:${WATCH}:SOL:123`), null); // not allowlisted
  assert.equal(parseAlertMemo(`solperp-radar:alert:v1:${WATCH}:BTC:250000`), null);
  assert.equal(parseAlertMemo(`solperp-radar:alert:v2:${WATCH}:SOL:250000`), null);
  assert.equal(parseAlertMemo(""), null);
});

test("threshold param: null/empty -> default, valid -> value, junk -> null", () => {
  assert.equal(parseThreshold(null), ALERT_DEFAULT_THRESHOLD);
  assert.equal(parseThreshold(undefined), ALERT_DEFAULT_THRESHOLD);
  assert.equal(parseThreshold(""), ALERT_DEFAULT_THRESHOLD);
  assert.equal(parseThreshold("100000"), 100_000);
  assert.equal(parseThreshold("1000000"), 1_000_000);
  assert.equal(parseThreshold("123"), null);
  assert.equal(parseThreshold("abc"), null);
  assert.equal(parseThreshold("250000.5"), null);
  // Negative / NaN / extreme / coerced forms are rejected, never clamped.
  assert.equal(parseThreshold("-100000"), null);
  assert.equal(parseThreshold("NaN"), null);
  assert.equal(parseThreshold("Infinity"), null);
  assert.equal(parseThreshold("999999999999999999999"), null);
  assert.equal(parseThreshold("1e6"), null);
  assert.equal(parseThreshold(" 250000 "), null);
  assert.equal(parseThreshold("+250000"), null);
});

test("pubkey validation: real address passes, junk fails", () => {
  assert.equal(isValidPubkey(WATCH), true);
  assert.equal(isValidPubkey("not-a-key"), false);
  assert.equal(isValidPubkey(""), false);
  assert.equal(isValidPubkey("11111111111111111111111111111111"), true); // system program
});

test("action metadata: shape a Blink client needs", () => {
  const m = alertActionMetadata() as {
    title: string;
    icon: string;
    description: string;
    label: string;
    links: {
      actions: Array<{
        label: string;
        href: string;
        parameters: Array<{ name: string; required?: boolean; type?: string; pattern?: string; patternDescription?: string; options?: Array<{ label: string; value: string; selected?: boolean }> }>;
      }>;
    };
  };
  assert.match(m.title, /SolPerp Radar/);
  assert.ok(m.icon.startsWith("https://solperp-radar.vercel.app/"));
  assert.ok(m.icon.endsWith(".png"));
  // Default card is mainnet-beta, with the exact prominent disclosure.
  assert.ok(m.description.startsWith(MAINNET_MEMO_DISCLOSURE));
  assert.match(m.description, /Mainnet-Beta mode \(default\)/);
  assert.match(m.description, /0 SOL transferred/);
  assert.match(m.description, /~0\.000005 SOL network fee/);
  assert.match(m.description, /Devnet free test mode available/);
  assert.equal(m.label, "Subscribe");
  const action = m.links.actions[0];
  assert.equal(
    action.href,
    "https://solperp-radar.vercel.app/api/actions/alert?cluster=mainnet-beta&wallet={wallet}&threshold={threshold}"
  );
  // The free devnet test mode is offered as the second action.
  const devnet = m.links.actions[1];
  assert.equal(
    devnet.href,
    "https://solperp-radar.vercel.app/api/actions/alert?cluster=devnet&wallet={wallet}&threshold={threshold}"
  );
  assert.match(devnet.label, /Devnet free test/);
  const wallet = action.parameters.find((p) => p.name === "wallet");
  assert.ok(wallet && wallet.required === true);
  assert.equal(wallet.pattern, "^[1-9A-HJ-NP-Za-km-z]{32,44}$");
  assert.equal(
    wallet.patternDescription,
    "A valid Solana wallet address (base58, 32-44 characters)"
  );
  const walletPattern = new RegExp(wallet.pattern);
  assert.equal(walletPattern.test("DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3"), true);
  assert.equal(walletPattern.test("not-a-key"), false);
  assert.equal(walletPattern.test("0".repeat(44)), false); // '0' is not base58
  const threshold = action.parameters.find((p) => p.name === "threshold");
  assert.ok(threshold && threshold.type === "select");
  assert.equal(threshold.options?.length, 4);
  const selected = threshold.options?.filter((o) => o.selected);
  assert.equal(selected?.length, 1);
  assert.equal(selected?.[0].value, String(ALERT_DEFAULT_THRESHOLD));
});

test("transaction: one Memo instruction, exact bytes, feePayer = account", () => {
  const payer = Keypair.generate().publicKey.toBase58();
  const blockhash = "11111111111111111111111111111111";
  const tx = buildAlertTransaction({
    account: payer,
    wallet: WATCH,
    threshold: 250_000,
    blockhash,
  });
  const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const decoded = Transaction.from(bytes);
  assert.equal(decoded.instructions.length, 1);
  const ix = decoded.instructions[0];
  assert.equal(ix.programId.toBase58(), ALERT_MEMO_PROGRAM_ID);
  assert.equal(ix.data.toString("utf8"), buildAlertMemo(WATCH, 250_000));
  // 0 SOL transferred: no account keys, no System Program instruction.
  assert.equal(ix.keys.length, 0);
  assert.notEqual(
    ix.programId.toBase58(),
    "11111111111111111111111111111111"
  );
  assert.equal(decoded.feePayer?.toBase58(), payer);
  assert.equal(decoded.recentBlockhash, blockhash);
});

test("logs: extract memo text from program logs, null when absent", () => {
  const memo = buildAlertMemo(WATCH, 500_000);
  const logs = [
    "Program MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr invoke [1]",
    `Program log: Memo (len ${memo.length}): "${memo}"`,
    "Program MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr success",
  ];
  assert.equal(extractMemoFromLogs(logs), memo);
  assert.equal(extractMemoFromLogs(["Program log: hello"]), null);
  assert.equal(extractMemoFromLogs([]), null);
  assert.equal(extractMemoFromLogs(null), null);
});

test("actions.json: maps /alert to the action endpoint", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const raw = readFileSync(join(root, "public", "actions.json"), "utf8");
  const doc = JSON.parse(raw) as {
    rules: Array<{ pathPattern: string; apiPath: string }>;
  };
  const alert = doc.rules.find((r) => r.pathPattern === "/alert");
  assert.ok(alert);
  assert.equal(alert.apiPath, "/api/actions/alert");
  const api = doc.rules.find((r) => r.pathPattern === "/api/actions/**");
  assert.ok(api);
});

test("status metadata: found subscription is quoted, missing one is honest", () => {
  const withSub = alertStatusMetadata(
    {
      wallet: WATCH,
      market: "SOL",
      threshold: 250_000,
      signature: "5abcDEF1234567890abcdef1234567890abcdef1234567890abcdef12",
      slot: 478759832,
      cluster: "mainnet-beta",
    },
    WATCH,
    "mainnet-beta"
  ) as {
    title: string;
    description: string;
    links: { actions: Array<{ label: string; href: string }> };
  };
  assert.match(withSub.title, /confirmed/);
  assert.match(withSub.description, /\$250,000/);
  assert.match(withSub.description, /5abcDEF1/);
  assert.match(withSub.description, /478759832/);
  assert.match(withSub.description, /Mainnet-Beta/);
  assert.ok(withSub.description.includes(MAINNET_MEMO_DISCLOSURE));
  // Clickable explorer links for the found Memo signature (mainnet form).
  const solscan = withSub.links.actions.find((a) => a.label === "View Memo on Solscan");
  assert.ok(solscan);
  assert.equal(
    solscan.href,
    "https://solscan.io/tx/5abcDEF1234567890abcdef1234567890abcdef1234567890abcdef12"
  );
  const explorer = withSub.links.actions.find(
    (a) => a.label === "View Memo on Solana Explorer"
  );
  assert.ok(explorer);
  assert.equal(
    explorer.href,
    "https://explorer.solana.com/tx/5abcDEF1234567890abcdef1234567890abcdef1234567890abcdef12"
  );
  // Status-card linked action must be absolute (same as the main action href).
  const subscribe = withSub.links.actions.find((a) => a.label.startsWith("Subscribe"));
  assert.ok(subscribe);
  assert.equal(
    subscribe.href,
    "https://solperp-radar.vercel.app/api/actions/alert?cluster=mainnet-beta&wallet={wallet}&threshold={threshold}"
  );
  const openRadar = withSub.links.actions.find((a) => a.label === "Open the Radar");
  assert.ok(openRadar);
  assert.ok(openRadar.href.startsWith("https://solperp-radar.vercel.app"));

  const without = alertStatusMetadata(null, WATCH) as {
    title: string;
    description: string;
    links: { actions: Array<{ label: string; href: string }> };
  };
  assert.match(without.title, /No alert subscription yet/);
  assert.match(without.description, /No alert subscription found yet/);
  const subscribeEmpty = without.links.actions.find((a) => a.label.startsWith("Subscribe"));
  assert.ok(subscribeEmpty);
  assert.equal(
    subscribeEmpty.href,
    "https://solperp-radar.vercel.app/api/actions/alert?cluster=mainnet-beta&wallet={wallet}&threshold={threshold}"
  );
  // No signature found -> no explorer links are invented.
  assert.equal(
    without.links.actions.some((a) => a.href.includes("solscan.io/tx/")),
    false
  );
});

test("devnet metadata + status: free test mode, devnet explorer links", () => {
  const m = alertActionMetadata("devnet") as {
    description: string;
    links: { actions: Array<{ label: string; href: string }> };
  };
  assert.match(m.description, /Devnet free test mode/);
  assert.ok(m.description.includes(MAINNET_MEMO_DISCLOSURE));
  assert.match(m.links.actions[0].href, /cluster=devnet/);
  assert.match(m.links.actions[1].href, /cluster=mainnet-beta/);

  const sig = "5abcDEF1234567890abcdef1234567890abcdef1234567890abcdef12";
  const st = alertStatusMetadata(
    { wallet: WATCH, market: "SOL", threshold: 100_000, signature: sig, slot: 1, cluster: "devnet" },
    WATCH,
    "devnet"
  ) as { description: string; links: { actions: Array<{ label: string; href: string }> } };
  assert.match(st.description, /Devnet \(free test\)/);
  const solscan = st.links.actions.find((a) => a.label === "View Memo on Solscan");
  assert.equal(solscan?.href, `https://solscan.io/tx/${sig}?cluster=devnet`);
  const explorer = st.links.actions.find(
    (a) => a.label === "View Memo on Solana Explorer"
  );
  assert.equal(explorer?.href, `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
});

test("signature memo field: RPC '[len] text' form is unwrapped", () => {
  const memo = buildAlertMemo(WATCH, 250_000);
  assert.equal(extractMemoFromSignatureMemo(`[${memo.length}] ${memo}`), memo);
  assert.equal(extractMemoFromSignatureMemo(memo), memo);
  assert.equal(extractMemoFromSignatureMemo(null), null);
  assert.equal(extractMemoFromSignatureMemo(undefined), null);
  assert.equal(extractMemoFromSignatureMemo(""), null);
});
