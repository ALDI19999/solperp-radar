// Pure fallback logic for the /api/venues liquidation leg — no Next.js
// imports here, so it can be unit-tested with plain node --test.
//
// Chain (decided by pickLiquidState, highest priority first):
//   1. live Liquid State reading (fresh)
//   2. in-memory last-good reading (stale, labelled with its age)
//   3. persistent snapshot file public/last-good.json (stale, labelled)
//   4. error — numbers are never extrapolated or invented.
//
// OKX liquidation-orders (second liquidation source, OKX-only):
//   Verified live 8 Dec 2026: GET /api/v5/public/liquidation-orders does
//   NOT accept `instId` (HTTP 400, code 50015). The working form is
//   `instType=SWAP&uly=SOL-USD&state=filled` (uly=BTC-USD / ETH-USD for
//   the other assets). Response: { code: "0", data: [{ details: [
//   { bkPx, sz, posSide, side, time, ts }, ... ], instId, uly, ... }] }.
//   One page per asset returned 8 (SOL), 44 (BTC), 27 (ETH) orders
//   spanning ~16-22h back from the probe — i.e. a single page of recent
//   filled orders, NOT a guaranteed complete 24h total. The aggregation
//   below therefore sums exactly what the page returned and the route
//   labels it "OKX only — partial coverage" with ordersCount and the
//   observed window, so nobody mistakes it for global liquidations.

// Merge a fresh /api/venues payload into the panel state without ever
// letting a payload that lost its liquidState leg wipe the last good
// liquidation reading the panel already shows.
//
// Why: the route answers HTTP 200 even when the Liquid State leg failed
// (liquidStateError), so a naive setVenues(payload) blanks a filled panel
// on exactly the cycles the feed hiccups — the panel flaps between a real
// number and "unavailable". A thrown fetch already keeps the old state;
// this covers the 200-with-error case. The retained reading is labelled
// stale and its age grows by one refresh cycle (15s) per failed cycle,
// so the "as of" stamp stays honest. Numbers are never invented: only
// when no reading has EVER succeeded does the panel show "unavailable".
export function mergeVenuesPayload(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown>,
  cycleSec = 15
): Record<string, unknown> {
  const nextLs = next.liquidState as Record<string, unknown> | undefined;
  const nextLiq = nextLs?.liquidations24h as
    | { totalUsd?: unknown }
    | undefined;
  // A live reading counts as a replacement ONLY when it carries a real
  // liquidation total. Since 8 Dec 2026 the Liquid State feed answers
  // live with liq24h {available:false} -> totalUsd null; accepting that
  // object wholesale used to blank the panel to "—" right after the
  // $4.1M first-paint snapshot, with the stale label gone. Keep the last
  // good reading (labelled stale, aged one cycle) instead.
  if (typeof nextLiq?.totalUsd === "number" && Number.isFinite(nextLiq.totalUsd)) return next;
  const prevLs = prev?.liquidState as Record<string, unknown> | undefined;
  if (!prevLs?.liquidations24h) return next;
  const prevAge =
    typeof prevLs.ageSec === "number" && Number.isFinite(prevLs.ageSec)
      ? prevLs.ageSec
      : 0;
  const lastGoodAt =
    (prevLs.lastGoodAt as string | undefined) ??
    (prevLs.asOf as string | undefined) ??
    null;
  return {
    ...next,
    liquidState: {
      // Fresh non-liquidation fields (assets/funding/regime/asOf) win when
      // the live payload has them; only the liquidation leg is retained.
      ...prevLs,
      ...(nextLs ?? {}),
      liquidations24h: prevLs.liquidations24h,
      stale: true,
      ageSec: prevAge + cycleSec,
      source: (prevLs.source as string | undefined) ?? "memory",
      liquidationSource: (prevLs.source as string | undefined) ?? "memory",
      liquidationAsOf: lastGoodAt,
      lastGoodAt,
    },
  };
}


// Merge a live Liquid State payload whose liq24h leg is unavailable with
// the last good liquidation reading. Fresh assets/funding/regime/asOf stay
// live; only liquidations24h is retained and explicitly labelled stale.
export function mergeLiquidStateReading(
  fresh: Record<string, unknown>,
  fallback: Record<string, unknown>
): Record<string, unknown> {
  const lastGoodAt =
    (fallback.lastGoodAt as string | undefined) ??
    (fallback.asOf as string | undefined) ??
    null;
  return {
    ...fallback,
    ...fresh,
    liquidations24h: fallback.liquidations24h,
    stale: true,
    ageSec: fallback.ageSec,
    source: fallback.source,
    liquidationSource: fallback.source,
    liquidationAsOf: lastGoodAt,
    lastGoodAt,
  };
}

export interface LastGoodReading {
  at: number; // epoch ms of the reading
  data: Record<string, unknown>; // already-shaped liquidState payload
}

// Shape a raw Liquid State payload into the liquidState leg the panel
// renders. Moved here from app/api/venues/route.ts so the server page
// wrapper can shape the bundled snapshot for first paint with the exact
// same code the route uses (one source of truth, no drift).
// Verified shape (6 Dec 2026): assets[] have lastPrice, fundingRatePct
// (percent per 8h), openInterestUsd, longAccountPct; liquidations are a
// market total in liq24h, not per asset.
export function shapeLs(ls: Record<string, any>): Record<string, unknown> {
  return {
    asOf: ls?.as_of ?? null,
    citation: ls?.citation ?? null,
    regime: ls?.regime?.label ?? null,
    liquidations24h: ls?.liq24h
      ? {
          totalUsd: ls.liq24h.totalNotional ?? null,
          longPct: ls.liq24h.longPct ?? null,
          topAsset: ls.liq24h.topAsset ?? null,
        }
      : null,
    assets: (ls?.assets ?? []).map((a: Record<string, unknown>) => ({
      symbol: a.symbol,
      price: a.lastPrice ?? null,
      change24hPct: null,
      fundingRate8hPct:
        a.fundingRatePct != null ? Number(a.fundingRatePct) : null,
      openInterestUsd:
        a.openInterestUsd != null ? Number(a.openInterestUsd) : null,
      longAccountPct:
        a.longAccountPct != null ? Number(a.longAccountPct) : null,
      nextFundingTime: a.nextFundingTime
        ? new Date(Number(a.nextFundingTime)).toISOString()
        : null,
    })),
  };
}

// Build the first-paint liquidState payload from the bundled snapshot
// (public/last-good.json): the shaped reading, labelled stale with its
// honest age. Returns null when the snapshot is missing/invalid — the
// panel then renders its "unavailable" note, exactly as before. Never
// invents numbers: only the snapshot's own last real reading is served.
export function snapshotToLiquidState(
  snapshot: unknown,
  now: number
): Record<string, unknown> | null {
  if (!isValidSnapshotFile(snapshot)) return null;
  const picked = pickLiquidState({
    live: null,
    memory: null,
    snapshot: {
      at: Date.parse(snapshot.fetchedAt),
      data: shapeLs(snapshot.data),
    },
    now,
  });
  return picked.data ?? null;
}

export interface SnapshotFile {
  fetchedAt: string; // ISO timestamp of the fetch
  source: string;
  data: Record<string, unknown>; // RAW Liquid State payload (shaped by route)
}

export type LiquidStatePick =
  | { data: Record<string, unknown>; error?: undefined }
  | { data?: undefined; error: string };

export function pickLiquidState(input: {
  live: Record<string, unknown> | null;
  memory: LastGoodReading | null;
  snapshot: LastGoodReading | null;
  now: number;
  error?: string;
}): LiquidStatePick {
  const { live, memory, snapshot, now } = input;
  if (live) {
    return { data: { ...live, stale: false, ageSec: 0, source: "live" } };
  }
  if (memory) {
    const ageSec = Math.max(0, Math.round((now - memory.at) / 1000));
    return {
      data: {
        ...memory.data,
        stale: true,
        ageSec,
        source: "memory",
        lastGoodAt: new Date(memory.at).toISOString(),
      },
    };
  }
  if (snapshot) {
    const ageSec = Math.max(0, Math.round((now - snapshot.at) / 1000));
    return {
      data: {
        ...snapshot.data,
        stale: true,
        ageSec,
        source: "snapshot",
        lastGoodAt: new Date(snapshot.at).toISOString(),
      },
    };
  }
  return { error: input.error ?? "liquidation feed unavailable" };
}

// A snapshot file is only usable when it is a real Liquid State reading:
// fetchedAt must parse, and the raw payload must have a non-empty assets
// array plus liq24h.totalNotional. Anything else is rejected so a corrupt
// or half-written file can never become a served number.
export function isValidSnapshotFile(value: unknown): value is SnapshotFile {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.fetchedAt !== "string") return false;
  if (!Number.isFinite(Date.parse(v.fetchedAt))) return false;
  if (typeof v.source !== "string" || v.source.length === 0) return false;
  const data = v.data;
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  if (!Array.isArray(d.assets) || d.assets.length === 0) return false;
  const liq = d.liq24h as Record<string, unknown> | undefined;
  if (!liq || liq.totalNotional == null) return false;
  return true;
}

// Pull the details array out of a live OKX liquidation-orders response.
// Returns null for any unexpected shape (non-"0" code, missing data/details)
// so the caller can report an error instead of aggregating garbage.
export function extractOkxDetails(json: unknown): unknown[] | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (String(j.code) !== "0") return null;
  const data = j.data;
  if (!Array.isArray(data) || data.length === 0) return null;
  const first = data[0] as Record<string, unknown> | undefined;
  const details = first?.details;
  return Array.isArray(details) ? details : null;
}

export interface OkxOrderSum {
  totalUsd: number;
  ordersCount: number;
  windowStart: string | null; // ISO of oldest order seen (ts/time field)
  windowEnd: string | null; // ISO of newest order seen
}

// Aggregate one inverse-contract asset's OKX liquidation orders.
// `sz` is a contract count, not base units: USD notional is
// sz * ctVal (USD per contract) * ctMult. Multiplying by bkPx would
// count the price twice (the 8 Dec production bug: $165M instead of a
// partial-page total in the hundreds of thousands). Orders missing a
// finite sz are skipped, never zero-filled.
export function sumOkxOrders(
  details: unknown[],
  contractValueUsd: number,
  contractMultiplier = 1
): OkxOrderSum {
  let totalUsd = 0;
  let ordersCount = 0;
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const d of details) {
    if (!d || typeof d !== "object") continue;
    const rec = d as Record<string, unknown>;
    // Reject null/boolean/empty values BEFORE Number(): Number(null) is 0
    // and Number("") is 0, which would silently count a broken order.
    const szRaw = rec.sz;
    if (typeof szRaw !== "string" && typeof szRaw !== "number") continue;
    if (typeof szRaw === "string" && szRaw.trim() === "") continue;
    const sz = Number(szRaw);
    if (
      !Number.isFinite(sz) ||
      !Number.isFinite(contractValueUsd) ||
      contractValueUsd <= 0 ||
      !Number.isFinite(contractMultiplier) ||
      contractMultiplier <= 0
    )
      continue;
    totalUsd += sz * contractValueUsd * contractMultiplier;
    ordersCount++;
    const ts = Number(rec.ts ?? rec.time);
    if (Number.isFinite(ts)) {
      if (ts < minTs) minTs = ts;
      if (ts > maxTs) maxTs = ts;
    }
  }
  return {
    totalUsd,
    ordersCount,
    windowStart: Number.isFinite(minTs) ? new Date(minTs).toISOString() : null,
    windowEnd: Number.isFinite(maxTs) ? new Date(maxTs).toISOString() : null,
  };
}
