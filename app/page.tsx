// Server wrapper for the home page.
//
// Why this exists: the liquidation panel's first paint must already
// carry data. The client component used to start with a null venues
// state and fetch the venues leg LAST in a sequential 5-endpoint chain,
// so on every fresh load the panel showed "Liquidation feed unavailable"
// for ~10s (cold starts included) even though a last-good snapshot was
// available — judges opening the demo saw a failure message first.
//
// This wrapper computes the first-paint reading from the bundled
// last-good snapshot at REQUEST time (labelled stale, honest "as of")
// and hands it to the client as initial state, so the SSR HTML already
// contains the real number. The live fetch (now parallel in HomeClient)
// replaces it within ~1s when the feed is up; when the feed is down the
// panel keeps showing the snapshot, ageing honestly, instead of going
// blank. force-dynamic: the snapshot age must be computed at request
// time, not frozen at build time. The values travel to the client in the
// RSC payload, so there is no hydration mismatch.
import HomeClient from "./HomeClient";
import bundledSnapshot from "../public/last-good.json";
import { snapshotToLiquidState } from "@/lib/liquidation-fallback";

export const dynamic = "force-dynamic";

export default function Page() {
  const ls = snapshotToLiquidState(bundledSnapshot, Date.now());
  const initialVenues = ls ? { liquidState: ls } : null;
  return <HomeClient initialVenues={initialVenues} />;
}
