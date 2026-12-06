// Liquidation model math — pure functions, unit-tested in
// tests/liqmath.test.ts. Transparent and labelled as a model in the UI:
// isolated-margin liquidation price with 0.5% maintenance margin:
//   long :  P_liq = entry * (1 - 1/L) / (1 - mm)
//   short:  P_liq = entry * (1 + 1/L) / (1 + mm)
// Positions are assumed to have been opened at many different entries, so
// each leverage bucket's open interest is spread uniformly over the price
// distance from spot out to that bucket's liquidation distance.
// Leverage mix is an explicit assumption, shown in the UI.

export const MM = 0.005;
export const LEV_BUCKETS = [
  { lev: 5, share: 0.2 },
  { lev: 10, share: 0.3 },
  { lev: 20, share: 0.3 },
  { lev: 40, share: 0.15 },
  { lev: 100, share: 0.05 },
];

export function liqPriceLong(entry: number, lev: number, mm = MM) {
  return (entry * (1 - 1 / lev)) / (1 - mm);
}
export function liqPriceShort(entry: number, lev: number, mm = MM) {
  return (entry * (1 + 1 / lev)) / (1 + mm);
}

export function liqDistanceLong(lev: number) {
  return 1 - (1 - 1 / lev) / (1 - MM);
}
export function liqDistanceShort(lev: number) {
  return (1 + 1 / lev) / (1 + MM) - 1;
}

export function heatmapBands(spot: number, oiUsd: number | null) {
  const step = 0.005; // 0.5% bands
  const bands: {
    fromPct: number;
    toPct: number;
    price: number;
    share: number;
    usd: number | null;
  }[] = [];
  for (let i = 1; i <= 20; i++) {
    const fromPct = (i - 1) * step;
    const toPct = i * step;
    // long side (below spot)
    let shareLong = 0;
    for (const b of LEV_BUCKETS) {
      const d = liqDistanceLong(b.lev);
      if (toPct <= d) shareLong += (b.share * step) / d;
      else if (fromPct < d) shareLong += (b.share * (d - fromPct)) / d;
    }
    bands.push({
      fromPct: -toPct,
      toPct: -fromPct,
      price: spot * (1 - (fromPct + toPct) / 2),
      share: shareLong,
      usd: oiUsd != null ? shareLong * oiUsd : null,
    });
    // short side (above spot)
    let shareShort = 0;
    for (const b of LEV_BUCKETS) {
      const d = liqDistanceShort(b.lev);
      if (toPct <= d) shareShort += (b.share * step) / d;
      else if (fromPct < d) shareShort += (b.share * (d - fromPct)) / d;
    }
    bands.push({
      fromPct,
      toPct,
      price: spot * (1 + (fromPct + toPct) / 2),
      share: shareShort,
      usd: oiUsd != null ? shareShort * oiUsd : null,
    });
  }
  return bands;
}
