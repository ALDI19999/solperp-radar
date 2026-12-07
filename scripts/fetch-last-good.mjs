// Fetch Liquid State's free agent market-state and persist it as
// public/last-good.json — the persistent fallback the /api/venues route
// serves (labelled stale) when the live feed is down and the in-memory
// last-good reading is gone (e.g. after a Vercel cold start).
//
// Safety: the file is written ONLY when the payload validates (non-empty
// assets array + liq24h.totalNotional present). A bad or partial response
// exits non-zero WITHOUT touching the file, so a corrupt snapshot can
// never be committed by the scheduled workflow.
//
// Node builtins only (global fetch + fs). No credentials, no fees.
// Run: node scripts/fetch-last-good.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LS_URL = "https://www.liquidstate.tech/api/agent/market-state";
const OUT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
  "last-good.json"
);

async function fetchJson(url, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function isValid(ls) {
  return (
    ls &&
    typeof ls === "object" &&
    Array.isArray(ls.assets) &&
    ls.assets.length > 0 &&
    ls.liq24h &&
    ls.liq24h.totalNotional != null
  );
}

let lastErr = null;
let ls = null;
for (let attempt = 0; attempt < 2; attempt++) {
  try {
    ls = await fetchJson(LS_URL);
    break;
  } catch (e) {
    lastErr = e;
    if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
  }
}
if (!ls) {
  console.error(`fetch-last-good: Liquid State fetch failed: ${lastErr}`);
  process.exit(1);
}
if (!isValid(ls)) {
  console.error(
    "fetch-last-good: payload failed validation (assets non-empty + liq24h.totalNotional required); NOT writing snapshot."
  );
  process.exit(1);
}

const snapshot = {
  fetchedAt: new Date().toISOString(),
  source: LS_URL,
  data: ls,
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(snapshot, null, 2) + "\n");
console.log(
  `fetch-last-good: wrote ${OUT} (assets=${ls.assets.length}, liq24h.totalNotional=${ls.liq24h.totalNotional})`
);
