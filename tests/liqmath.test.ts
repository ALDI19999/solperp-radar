// Unit tests for the liquidation model math (lib/liqmath.ts) — the exact
// functions the calculator and heatmap in app/page.tsx call.
// Run: npm test  (Node's built-in test runner, no extra dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LEV_BUCKETS,
  heatmapBands,
  liqDistanceLong,
  liqDistanceShort,
  liqPriceLong,
  liqPriceShort,
} from "../lib/liqmath.ts";

const near = (a: number, b: number, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("liquidation prices: long/short formulas at 10x, mm 0.5%", () => {
  near(liqPriceLong(100, 10), 90.45226130653266); // 100*0.9/0.995
  near(liqPriceShort(100, 10), 109.45273631840797); // 100*1.1/1.005
  near(liqPriceLong(200, 5), 160.8040201005025); // 200*0.8/0.995
  near(liqPriceShort(200, 5), 238.80597014925373); // 200*1.2/1.005
});

test("liquidation prices: 1x long cannot be liquidated above zero", () => {
  // entry*(1-1)/0.995 = 0 — a 1x long is only liquidated at $0.
  assert.equal(liqPriceLong(100, 1), 0);
  near(liqPriceShort(100, 1), 199.00497512437812); // 100*2/1.005
});

test("liquidation distances shrink as leverage falls", () => {
  near(liqDistanceLong(5), 0.19597989949748743);
  near(liqDistanceShort(5), 0.19402985074626866);
  assert.ok(liqDistanceLong(100) < liqDistanceLong(10));
  assert.ok(liqDistanceLong(10) < liqDistanceLong(5));
  assert.ok(liqDistanceShort(100) < liqDistanceShort(10));
});

test("leverage mix is a complete distribution", () => {
  const sum = LEV_BUCKETS.reduce((s, b) => s + b.share, 0);
  near(sum, 1, 1e-12);
});

test("heatmap bands: shape, prices and USD scaling", () => {
  const bands = heatmapBands(100, 1_000_000);
  assert.equal(bands.length, 40); // 20 bands x 2 sides
  const firstShort = bands.find((b) => b.fromPct === 0);
  assert.ok(firstShort);
  near(firstShort.price, 100.25); // band centre +0.25%
  near(firstShort.usd ?? -1, firstShort.share * 1_000_000);
  const totalShare = bands.reduce((s, b) => s + b.share, 0);
  // Buckets whose liquidation distance exceeds 10% are only partly inside
  // the window, so the captured share is below the full 2.0 (both sides).
  assert.ok(totalShare > 1.5 && totalShare < 2, `totalShare=${totalShare}`);
});

test("heatmap bands: null OI keeps shares, drops USD (never fabricates)", () => {
  const bands = heatmapBands(100, null);
  assert.equal(bands.length, 40);
  assert.ok(bands.every((b) => b.usd === null));
  assert.ok(bands.some((b) => b.share > 0));
});
