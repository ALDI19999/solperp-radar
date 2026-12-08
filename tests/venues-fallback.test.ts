// Unit tests for the /api/venues liquidation fallback chain
// (lib/liquidation-fallback.ts) — the pure decision + aggregation logic
// the route orchestrates. No network access in these tests: the LS-dead
// simulation is exercised through pickLiquidState with null live input.
// Run: npm test  (Node's built-in test runner, no extra dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractOkxDetails,
  isValidSnapshotFile,
  mergeLiquidStateReading,
  mergeVenuesPayload,
  pickLiquidState,
  shapeLs,
  snapshotToLiquidState,
  sumOkxOrders,
} from "../lib/liquidation-fallback.ts";

const NOW = Date.parse("2026-12-08T05:30:00+07:00"); // 2026-12-07T22:30:00Z

const LIVE = { liquidations24h: { totalUsd: 123456 }, assets: [{ symbol: "SOL" }] };
const MEMORY = {
  at: NOW - 120_000,
  data: { liquidations24h: { totalUsd: 111111 }, assets: [{ symbol: "SOL" }] },
};
const SNAPSHOT_AT = NOW - 600_000; // 10 min old
const SNAPSHOT = {
  at: SNAPSHOT_AT,
  data: { liquidations24h: { totalUsd: 99999 }, assets: [{ symbol: "SOL" }] },
};

test("LS dead + snapshot present -> stale snapshot served, labelled", () => {
  const picked = pickLiquidState({ live: null, memory: null, snapshot: SNAPSHOT, now: NOW });
  assert.ok(picked.data);
  assert.equal(picked.data.stale, true);
  assert.equal(picked.data.source, "snapshot");
  assert.equal(
    picked.data.lastGoodAt,
    new Date(SNAPSHOT_AT).toISOString()
  );
  assert.equal(picked.data.ageSec, 600);
  assert.equal(
    (picked.data.liquidations24h as { totalUsd: number }).totalUsd,
    99999
  );
  assert.equal(picked.error, undefined);
});

test("live success -> fresh, snapshot ignored", () => {
  const picked = pickLiquidState({ live: LIVE, memory: MEMORY, snapshot: SNAPSHOT, now: NOW });
  assert.ok(picked.data);
  assert.equal(picked.data.stale, false);
  assert.equal(picked.data.source, "live");
  assert.equal(picked.data.ageSec, 0);
  assert.equal(
    (picked.data.liquidations24h as { totalUsd: number }).totalUsd,
    123456
  );
});

test("LS dead + memory present -> stale memory wins over snapshot", () => {
  const picked = pickLiquidState({ live: null, memory: MEMORY, snapshot: SNAPSHOT, now: NOW });
  assert.ok(picked.data);
  assert.equal(picked.data.stale, true);
  assert.equal(picked.data.source, "memory");
  assert.equal(picked.data.ageSec, 120);
  assert.equal(
    (picked.data.liquidations24h as { totalUsd: number }).totalUsd,
    111111
  );
});

test("LS dead + no memory + no/broken snapshot -> error, never invented numbers", () => {
  const picked = pickLiquidState({
    live: null,
    memory: null,
    snapshot: null,
    now: NOW,
    error: "fetch failed",
  });
  assert.equal(picked.data, undefined);
  assert.equal(picked.error, "fetch failed");
});

test("mergeVenuesPayload: payload without liquidState keeps last good reading, labelled stale", () => {
  const prev = {
    okx: [],
    liquidState: {
      asOf: "2026-12-08T02:27:40.408Z",
      liquidations24h: { totalUsd: 3456832 },
      regime: "Neutral",
      stale: false,
      ageSec: 0,
      source: "live",
    },
  };
  const next = { okx: [{ symbol: "SOL" }], liquidStateError: "boom" };
  const merged = mergeVenuesPayload(prev, next);
  const ls = merged.liquidState as Record<string, unknown>;
  assert.equal(
    (ls.liquidations24h as { totalUsd: number }).totalUsd,
    3456832
  );
  assert.equal(ls.stale, true);
  assert.equal(ls.ageSec, 15); // one 15s refresh cycle older
  assert.equal(ls.source, "live");
  assert.equal(ls.lastGoodAt, "2026-12-08T02:27:40.408Z"); // from asOf
  assert.equal((merged.okx as unknown[]).length, 1); // fresh legs kept
});

test("mergeVenuesPayload: stale reading ages by one cycle per failed payload", () => {
  const prev = {
    liquidState: {
      liquidations24h: { totalUsd: 99999 },
      stale: true,
      ageSec: 600,
      source: "snapshot",
      lastGoodAt: "2026-12-07T23:40:58.787Z",
    },
  };
  const merged = mergeVenuesPayload(prev, { liquidStateError: "boom" });
  const ls = merged.liquidState as Record<string, unknown>;
  assert.equal(ls.ageSec, 615);
  assert.equal(ls.stale, true);
  assert.equal(ls.source, "snapshot");
  assert.equal(ls.lastGoodAt, "2026-12-07T23:40:58.787Z");
});

test("mergeVenuesPayload: live payload with null liquidation total keeps last good reading (LS liq24h unavailable, 8 Dec 2026)", () => {
  const prev = {
    okx: [],
    liquidState: {
      asOf: "2026-12-08T02:45:52.466Z",
      liquidations24h: { totalUsd: 4116957, longPct: 30, topAsset: "BTC" },
      regime: "Neutral",
      stale: true,
      ageSec: 20131,
      source: "snapshot",
      lastGoodAt: "2026-12-08T02:45:51.505Z",
    },
  };
  const next = {
    okx: [{ symbol: "SOL" }],
    liquidState: {
      asOf: "2026-12-08T08:22:03.291Z",
      liquidations24h: { totalUsd: null, longPct: null, topAsset: null },
      regime: "Risk-on",
      assets: [{ symbol: "SOL", fundingRate8hPct: 0.0123 }],
      stale: false,
      ageSec: 0,
      source: "live",
    },
  };
  const merged = mergeVenuesPayload(prev, next);
  const ls = merged.liquidState as Record<string, unknown>;
  assert.equal(
    (ls.liquidations24h as { totalUsd: number }).totalUsd,
    4116957
  );
  assert.equal(ls.stale, true);
  assert.equal(ls.ageSec, 20146); // one 15s refresh cycle older
  assert.equal(ls.source, "snapshot");
  assert.equal(ls.lastGoodAt, "2026-12-08T02:45:51.505Z");
  assert.equal(ls.liquidationAsOf, "2026-12-08T02:45:51.505Z");
  assert.equal(ls.asOf, "2026-12-08T08:22:03.291Z"); // fresh LS fields win
  assert.equal(ls.regime, "Risk-on");
  assert.equal(
    (ls.assets as { fundingRate8hPct: number }[])[0].fundingRate8hPct,
    0.0123
  );
  assert.equal((merged.okx as unknown[]).length, 1); // fresh legs kept
});

test("mergeVenuesPayload: fresh payload wins; no previous reading -> pass through", () => {
  const fresh = {
    liquidState: { liquidations24h: { totalUsd: 123456 }, stale: false, ageSec: 0 },
  };
  assert.equal(mergeVenuesPayload(null, fresh), fresh);
  const empty = { liquidStateError: "boom" };
  assert.equal(mergeVenuesPayload(null, empty), empty);
  assert.equal(mergeVenuesPayload({ okx: [] }, empty), empty);
});

test("snapshotToLiquidState: valid snapshot -> shaped first-paint payload, stale + honest age", () => {
  const snap = {
    fetchedAt: "2026-12-08T02:35:33.101Z",
    source: "https://www.liquidstate.tech/api/agent/market-state",
    data: {
      as_of: "2026-12-08T02:35:34.076Z",
      citation: "Liquid State, liquidstate.tech/data, as of 2026-12-08T02:35:34.076Z.",
      regime: { label: "Neutral" },
      assets: [
        { symbol: "SOL", lastPrice: 59.65, fundingRatePct: 0.0052, openInterestUsd: 158063816, longAccountPct: 75.1, nextFundingTime: 1796745600000 },
      ],
      liq24h: { totalNotional: 3707769, longPct: 34, topAsset: "ETH" },
    },
  };
  const now = Date.parse("2026-12-08T02:45:33.101Z"); // exactly 10 min later
  const ls = snapshotToLiquidState(snap, now);
  assert.ok(ls);
  assert.equal(ls.stale, true);
  assert.equal(ls.source, "snapshot");
  assert.equal(ls.ageSec, 600);
  assert.equal(ls.lastGoodAt, "2026-12-08T02:35:33.101Z");
  assert.equal(ls.regime, "Neutral");
  assert.equal(
    (ls.liquidations24h as { totalUsd: number }).totalUsd,
    3707769
  );
  assert.equal(
    (ls.liquidations24h as { topAsset: string }).topAsset,
    "ETH"
  );
  assert.equal(
    (ls.assets as { symbol: string }[])[0].symbol,
    "SOL"
  );
});

test("snapshotToLiquidState: invalid snapshot -> null, never invented numbers", () => {
  assert.equal(snapshotToLiquidState(null, NOW), null);
  assert.equal(snapshotToLiquidState({ fetchedAt: "nope", source: "x", data: {} }, NOW), null);
  assert.equal(
    snapshotToLiquidState(
      { fetchedAt: "2026-12-08T02:35:33.101Z", source: "x", data: { assets: [], liq24h: { totalNotional: 1 } } },
      NOW
    ),
    null
  );
});

test("shapeLs: raw LS payload shapes exactly like the route served", () => {
  const shaped = shapeLs({
    as_of: "2026-12-08T02:35:34.076Z",
    citation: "c",
    regime: { label: "Neutral" },
    assets: [
      { symbol: "BTC", lastPrice: 47386.8, fundingRatePct: -0.00127, openInterestUsd: 1564513242, longAccountPct: 66.9, nextFundingTime: 1796745600000 },
    ],
    liq24h: { totalNotional: 3707769, longPct: 34, topAsset: "ETH" },
  });
  assert.equal(shaped.asOf, "2026-12-08T02:35:34.076Z");
  assert.equal(shaped.regime, "Neutral");
  assert.equal(
    (shaped.liquidations24h as { totalUsd: number }).totalUsd,
    3707769
  );
  const btc = (shaped.assets as Record<string, unknown>[])[0];
  assert.equal(btc.symbol, "BTC");
  assert.equal(btc.price, 47386.8);
  assert.equal(btc.change24hPct, null);
});

test("committed snapshot file public/last-good.json is valid", async () => {
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile(
    new URL("../public/last-good.json", import.meta.url),
    "utf8"
  );
  const parsed: unknown = JSON.parse(raw);
  assert.equal(isValidSnapshotFile(parsed), true);
  // Fresh enough to be a useful fallback (not days old).
  const ageMin =
    (Date.now() - Date.parse((parsed as { fetchedAt: string }).fetchedAt)) /
    60_000;
  assert.ok(ageMin < 24 * 60, `snapshot is ${ageMin.toFixed(0)} min old`);
});

test("snapshot file validation: accepts real shape, rejects broken ones", () => {
  const good = {
    fetchedAt: "2026-12-07T22:20:00.000Z",
    source: "https://www.liquidstate.tech/api/agent/market-state",
    data: { assets: [{ symbol: "SOL" }], liq24h: { totalNotional: 5 } },
  };
  assert.equal(isValidSnapshotFile(good), true);
  assert.equal(
    isValidSnapshotFile({ ...good, data: { assets: [], liq24h: { totalNotional: 5 } } }),
    false
  ); // empty assets
  assert.equal(
    isValidSnapshotFile({ ...good, data: { assets: [{ symbol: "SOL" }], liq24h: {} } }),
    false
  ); // no totalNotional
  assert.equal(isValidSnapshotFile({ ...good, fetchedAt: "not-a-date" }), false);
  assert.equal(isValidSnapshotFile({ ...good, data: null }), false);
  assert.equal(isValidSnapshotFile(null), false);
  assert.equal(isValidSnapshotFile("garbage"), false);
});

// Live OKX shape, probed 8 Dec 2026 (GET liquidation-orders?instType=SWAP
// &uly=SOL-USD&state=filled): { code: "0", data: [{ details: [
// { bkPx, sz, posSide, side, time, ts }, ... ], instId, uly }] }.
const OKX_SAMPLE = {
  code: "0",
  msg: "",
  data: [
    {
      details: [
        { bkPx: "59.32", sz: "284", posSide: "long", side: "sell", time: 1796675444848, ts: "1796675444848" },
        { bkPx: "60.91", sz: "847", posSide: "long", side: "sell", time: 1796596531986, ts: "1796596531986" },
      ],
      instFamily: "SOL-USD",
      instId: "SOL-USD-SWAP",
      instType: "SWAP",
      uly: "SOL-USD",
    },
  ],
};

test("OKX aggregation: inverse contracts sum sz*ctVal, never sz*bkPx", () => {
  const details = extractOkxDetails(OKX_SAMPLE);
  assert.ok(details);
  const sum = sumOkxOrders(details, 1); // SOL-USD-SWAP ctVal = $1/contract
  assert.equal(sum.ordersCount, 2);
  assert.equal(sum.totalUsd, 284 + 847);
  assert.equal(sum.windowStart, "2026-12-06T22:35:31.986Z");
  assert.equal(sum.windowEnd, "2026-12-07T20:30:44.848Z");
});

test("OKX aggregation: orders missing sz are skipped, never zero-filled", () => {
  const sum = sumOkxOrders(
    [
      { bkPx: "10", sz: "5", ts: 1000 },
      { bkPx: null, sz: "5", ts: 2000 },
      { sz: "5", ts: 3000 },
      { bkPx: "abc", sz: "5", ts: 4000 },
      { bkPx: "10", ts: 5000 },
      null,
      "junk",
    ],
    100 // BTC-USD-SWAP ctVal = $100/contract
  );
  assert.equal(sum.ordersCount, 4);
  assert.equal(sum.totalUsd, 2000);
  assert.equal(sum.windowStart, new Date(1000).toISOString());
  assert.equal(sum.windowEnd, new Date(4000).toISOString());
});

test("OKX extraction: rejects non-zero code and missing details", () => {
  assert.equal(extractOkxDetails({ code: "50015", msg: "bad", data: [] }), null);
  assert.equal(extractOkxDetails({ code: "0", data: [] }), null);
  assert.equal(extractOkxDetails({ code: "0", data: [{ instId: "SOL-USD-SWAP" }] }), null);
  assert.equal(extractOkxDetails(null), null);
  assert.equal(extractOkxDetails({ code: 0, data: [{ details: [] }] })?.length, 0);
});

test("mergeLiquidStateReading: fresh funding wins, stale liquidation leg retained", () => {
  const merged = mergeLiquidStateReading(
    {
      asOf: "2026-12-08T09:39:00Z",
      regime: "Risk-on",
      assets: [{ symbol: "SOL", fundingRate8hPct: 0.01 }],
      liquidations24h: { totalUsd: null },
      stale: false,
      ageSec: 0,
      source: "live",
    },
    {
      asOf: "2026-12-08T02:45:51Z",
      regime: "Neutral",
      assets: [{ symbol: "SOL", fundingRate8hPct: 0.001 }],
      liquidations24h: { totalUsd: 4116957 },
      stale: true,
      ageSec: 24789,
      source: "snapshot",
      lastGoodAt: "2026-12-08T02:45:51Z",
    }
  );
  assert.equal(merged.asOf, "2026-12-08T09:39:00Z");
  assert.equal(merged.regime, "Risk-on");
  assert.equal((merged.assets as { fundingRate8hPct: number }[])[0].fundingRate8hPct, 0.01);
  assert.equal((merged.liquidations24h as { totalUsd: number }).totalUsd, 4116957);
  assert.equal(merged.stale, true);
  assert.equal(merged.liquidationAsOf, "2026-12-08T02:45:51Z");
});
