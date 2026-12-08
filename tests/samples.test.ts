// Tests for the Wallet Risk Check connected workflow (lib/samples.ts),
// Solana Actions headers/metadata (lib/alerts.ts), and the OKX
// ctVal x ctMult regression guard. Run: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE_WALLETS,
  alertHandoffPath,
  parseWalletParam,
  shareableRiskPath,
  thresholdFromRiskScore,
} from "../lib/samples.ts";
import {
  ACTION_HEADERS,
  ALERT_THRESHOLDS,
  alertActionMetadata,
  isValidPubkey,
} from "../lib/alerts.ts";
import { sumOkxOrders } from "../lib/liquidation-fallback.ts";

test("sample wallets: 3 real presets, valid pubkeys, both kinds present", () => {
  assert.equal(SAMPLE_WALLETS.length, 3);
  for (const s of SAMPLE_WALLETS) {
    assert.equal(isValidPubkey(s.address), true, s.id);
    assert.ok(s.label.startsWith("1-Click"), s.id);
  }
  assert.ok(SAMPLE_WALLETS.some((s) => s.kind === "velocity-live"));
  assert.ok(SAMPLE_WALLETS.some((s) => s.kind === "drift-frozen"));
  const addrs = new Set(SAMPLE_WALLETS.map((s) => s.address));
  assert.equal(addrs.size, SAMPLE_WALLETS.length);
});

test("?wallet= parsing: valid passes, junk/absent -> null", () => {
  const w = SAMPLE_WALLETS[0].address;
  assert.equal(parseWalletParam(`?wallet=${w}`), w);
  assert.equal(parseWalletParam(new URLSearchParams({ wallet: w })), w);
  assert.equal(parseWalletParam("?wallet=not-a-key"), null);
  assert.equal(parseWalletParam("?wallet="), null);
  assert.equal(parseWalletParam(""), null);
  assert.equal(parseWalletParam("?side=long"), null);
});

test("shareable risk path round-trips through the parser", () => {
  for (const s of SAMPLE_WALLETS) {
    const path = shareableRiskPath(s.address);
    assert.equal(parseWalletParam(path.slice(1)), s.address);
  }
});

test("threshold mapping: higher risk arms a lower alert threshold", () => {
  assert.equal(thresholdFromRiskScore(90), 100_000);
  assert.equal(thresholdFromRiskScore(75), 100_000);
  assert.equal(thresholdFromRiskScore(50), 250_000);
  assert.equal(thresholdFromRiskScore(25), 500_000);
  assert.equal(thresholdFromRiskScore(0), 1_000_000);
  assert.equal(thresholdFromRiskScore(null), 250_000); // frozen/unknown
  for (const score of [null, 0, 25, 50, 75, 100]) {
    assert.ok(ALERT_THRESHOLDS.includes(thresholdFromRiskScore(score)));
  }
});

test("/alert handoff carries wallet + allowlisted threshold", () => {
  const w = SAMPLE_WALLETS[0].address;
  const path = alertHandoffPath(w, 66);
  const q = new URLSearchParams(path.split("?")[1]);
  assert.equal(path.startsWith("/alert?"), true);
  assert.equal(q.get("wallet"), w);
  assert.equal(q.get("threshold"), "250000");
});

test("Solana Action headers: CORS + version + blockchain ids", () => {
  assert.equal(ACTION_HEADERS["Access-Control-Allow-Origin"], "*");
  assert.equal(ACTION_HEADERS["X-Action-Version"], "2.4");
  assert.equal(ACTION_HEADERS["X-Blockchain-Ids"], "devnet");
  assert.match(ACTION_HEADERS["Access-Control-Allow-Methods"], /GET/);
  assert.match(ACTION_HEADERS["Access-Control-Allow-Methods"], /POST/);
  assert.match(
    ACTION_HEADERS["Access-Control-Allow-Headers"],
    /X-Accept-Action-Version/
  );
});

test("Blink metadata: icon, honest devnet/no-delivery copy, linked action", () => {
  const m = alertActionMetadata() as Record<string, any>;
  assert.match(m.icon, /^https:\/\/solperp-radar\.vercel\.app\/.+\.png$/);
  assert.match(m.description, /devnet/i);
  assert.match(m.description, /No push\/email delivery/i);
  const action = m.links.actions[0];
  assert.match(action.href, /^https:\/\//);
  assert.ok(action.parameters.some((p: any) => p.name === "wallet"));
  assert.ok(action.parameters.some((p: any) => p.name === "threshold"));
});

test("OKX regression: USD = contracts x ctVal x ctMult, never x bkPx", () => {
  // The 8 Dec production bug multiplied sz by bkPx ($165M). Guard both
  // factors: ctVal and a non-1 ctMult must both apply, bkPx must not.
  const details = [
    { sz: "100", bkPx: "60000", ts: "1765000000000" },
    { sz: "50", bkPx: "60000", ts: "1765000060000" },
  ];
  const sum = sumOkxOrders(details, 100, 1); // BTC ctVal $100
  assert.equal(sum.totalUsd, 15_000);
  assert.equal(sum.ordersCount, 2);
  const sumMult = sumOkxOrders(details, 100, 0.1);
  assert.equal(sumMult.totalUsd, 1_500);
});
