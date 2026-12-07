// Unit tests for the Phoenix book summary (lib/phoenix.ts).
// Run: npm test  (Node's built-in test runner, no extra dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeBook } from "../lib/phoenix.ts";

test("summary: tight book is LIVE", () => {
  const s = summarizeBook(
    [{ price: 59.3, quantity: 10 }],
    [{ price: 59.35, quantity: 8 }]
  );
  assert.equal(s.status, "LIVE");
  assert.equal(s.bestBid, 59.3);
  assert.equal(s.bestAsk, 59.35);
  assert.ok(Math.abs((s.mid ?? 0) - 59.325) < 1e-9);
  assert.ok((s.spreadPct ?? 99) < 1);
});

test("summary: live Phoenix SOL/USDC book 8 Dec 2026 is STALE_BOOK", () => {
  // Real ladder read 8 Dec 2026 ~22:05 UTC: best bid $52.49 x 0.001 SOL,
  // best ask $133.822 x 29.99 SOL. Mid $93.16 vs oracle ~$59.35.
  const s = summarizeBook(
    [{ price: 52.49, quantity: 0.001 }],
    [{ price: 133.822, quantity: 29.99 }]
  );
  assert.equal(s.status, "STALE_BOOK");
  assert.ok(Math.abs((s.mid ?? 0) - 93.156) < 1e-9);
  assert.ok(Math.abs((s.spreadPct ?? 0) - 87.31) < 0.05);
  assert.equal(s.bestBidSize, 0.001);
  assert.equal(s.bestAskSize, 29.99);
});

test("summary: mid-range spread is THIN, empty book is EMPTY", () => {
  const thin = summarizeBook(
    [{ price: 59, quantity: 1 }],
    [{ price: 62, quantity: 1 }]
  );
  assert.equal(thin.status, "THIN");
  const empty = summarizeBook([], []);
  assert.equal(empty.status, "EMPTY");
  assert.equal(empty.mid, null);
  assert.equal(empty.spreadPct, null);
  const oneSided = summarizeBook([{ price: 59, quantity: 1 }], []);
  assert.equal(oneSided.status, "EMPTY");
  assert.equal(oneSided.bestBid, 59);
  assert.equal(oneSided.bestAsk, null);
});
