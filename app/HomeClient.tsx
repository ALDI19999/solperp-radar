"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MM,
  heatmapBands,
  liqPriceLong,
  liqPriceShort,
} from "@/lib/liqmath";
import { mergeVenuesPayload } from "@/lib/liquidation-fallback";
import {
  SAMPLE_WALLETS,
  alertHandoffPath,
  shareableRiskPath,
  walletParamState,
} from "@/lib/samples";
import { isValidSolanaAddress } from "@/lib/address";
import { CLIENT_LEG_TIMEOUT_MS } from "@/lib/timeout";

type AnyRec = Record<string, any>;

const fmtUsd = (n: number | null | undefined, dp = 0) =>
  n == null || !isFinite(n)
    ? "—"
    : `${n < 0 ? "-$" : "$"}${Math.abs(n).toLocaleString("en-US", {
        minimumFractionDigits: dp,
        maximumFractionDigits: dp,
      })}`;
const fmtNum = (n: number | null | undefined, dp = 2) =>
  n == null || !isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", {
        minimumFractionDigits: dp,
        maximumFractionDigits: dp,
      });
const fmtPct = (n: number | null | undefined, dp = 2) =>
  n == null || !isFinite(n) ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(dp)}%`;
const fmtCompact = (n: number | null | undefined) => {
  if (n == null || !isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return abs >= 1e9
    ? `${sign}$${(abs / 1e9).toFixed(2)}B`
    : abs >= 1e6
      ? `${sign}$${(abs / 1e6).toFixed(1)}M`
      : fmtUsd(n);
};
const timeOf = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "UTC" }) : "—";


const pillCls = (band: string) =>
  band === "OK" ? "green" : band === "CRITICAL" ? "red" : "amber";

// Liquidation model math lives in lib/liqmath.ts (unit-tested):
// isolated-margin liquidation prices, leverage-mix heatmap bands.

export default function HomeClient({
  initialVenues,
}: {
  // First-paint liquidation reading, computed at request time by the
  // server page wrapper from the bundled last-good snapshot (labelled
  // stale, honest "as of"). Null only when the snapshot is invalid —
  // then the panel renders its "unavailable" note, as before.
  initialVenues: AnyRec | null;
}) {
  const [price, setPrice] = useState<AnyRec | null>(null);
  const [chain, setChain] = useState<AnyRec | null>(null);
  const [drift, setDrift] = useState<AnyRec | null>(null);
  const [onchain, setOnchain] = useState<AnyRec | null>(null);
  const [venues, setVenues] = useState<AnyRec | null>(initialVenues);
  const [errors, setErrors] = useState<string[]>([]);
  const [history, setHistory] = useState<number[]>([]);
  const [lastUpdate, setLastUpdate] = useState<string>("");

  // calculator state — shareable: it is mirrored into the URL query string
  // (side/entry/lev/size) and restored from it on load, so a copied link
  // reproduces the exact calculation for whoever opens it.
  const [side, setSide] = useState<"long" | "short">("long");
  const [entry, setEntry] = useState<string>("");
  const [lev, setLev] = useState<number>(10);
  const [size, setSize] = useState<string>("1000");
  const [copied, setCopied] = useState<string>("");
  const calcHydrated = useRef(false);

  // wallet risk check — read-only: paste any Solana address, no connect,
  // no signing. The checked address is mirrored into ?wallet= so a copied
  // link reproduces the exact check.
  const [wallet, setWallet] = useState<string>("");
  const [walletResult, setWalletResult] = useState<AnyRec | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletErr, setWalletErr] = useState<string>("");
  const walletAutoRan = useRef(false);
  const walletRequestId = useRef(0);
  const fetchInFlight = useRef(false);

  const checkWallet = useCallback(async (addr: string) => {
    const a = addr.trim();
    if (!a) {
      setWalletErr(
        "Enter a Solana wallet address first — or tap a 1-Click sample below."
      );
      return;
    }
    if (!isValidSolanaAddress(a)) {
      // Clear local message, no doomed API call, no silent blank.
      setWallet(a);
      setWalletResult(null);
      setWalletErr(
        `"${a}" is not a valid Solana wallet address — paste a base58 ` +
          `address (32–44 characters) or tap a 1-Click sample. No check was run.`
      );
      return;
    }
    const requestId = ++walletRequestId.current;
    setWallet(a);
    setWalletLoading(true);
    setWalletErr("");
    setWalletResult(null);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 15_000);
      let r: Response;
      try {
        r = await fetch(`/api/wallet-risk?address=${encodeURIComponent(a)}`, {
          signal: ctl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      if (requestId === walletRequestId.current) setWalletResult(j);
    } catch (e) {
      if (requestId === walletRequestId.current)
        setWalletErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (requestId === walletRequestId.current) setWalletLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const s = q.get("side");
    if (s === "long" || s === "short") setSide(s);
    if (q.get("entry")) setEntry(q.get("entry") as string);
    const l = Number(q.get("lev"));
    if (l >= 1 && l <= 50) setLev(l);
    if (q.get("size")) setSize(q.get("size") as string);
    const w = walletParamState(q);
    if (w.kind === "valid") {
      setWallet(w.wallet);
      walletAutoRan.current = true;
      checkWallet(w.wallet);
    } else if (w.kind === "invalid") {
      // A shared link with a bad ?wallet= must say so, not load blank.
      setWallet(w.raw);
      setWalletErr(w.message);
    }
    calcHydrated.current = true;
  }, [checkWallet]);

  useEffect(() => {
    if (!calcHydrated.current) return;
    const q = new URLSearchParams();
    q.set("side", side);
    if (entry) q.set("entry", entry);
    q.set("lev", String(lev));
    if (size) q.set("size", size);
    if (wallet) q.set("wallet", wallet);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${q.toString()}`
    );
  }, [side, entry, lev, size, wallet]);

  const copyText = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tag);
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(""), 2500);
  };

  const fetchAll = useCallback(async () => {
    if (fetchInFlight.current) return;
    fetchInFlight.current = true;
    let successes = 0;
    const setLegError = (leg: string, error?: unknown) =>
      setErrors((prev) => {
        const rest = prev.filter((e) => !e.startsWith(`${leg}:`));
        return error ? [...rest, `${leg}: ${String(error)}`] : rest;
      });
    const get = async (path: string) => {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), CLIENT_LEG_TIMEOUT_MS);
      try {
        const r = await fetch(path, { signal: ctl.signal });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        return j;
      } finally {
        clearTimeout(timer);
      }
    };
    const leg = async (
      name: string,
      path: string,
      apply: (value: AnyRec) => void
    ) => {
      try {
        const value = await get(path);
        successes++;
        apply(value);
        setLegError(name);
      } catch (e) {
        setLegError(name, e);
      }
    };
    try {
      // Each panel updates as its own leg lands; one slow feed no longer
      // holds every other panel behind a Promise.allSettled barrier.
      await Promise.all([
        leg("price", "/api/price", (value) => {
          setPrice(value);
          if (typeof value.price === "number")
            setHistory((h) => [...h.slice(-59), value.price]);
        }),
        leg("chain", "/api/chain", setChain),
        leg("drift", "/api/drift", setDrift),
        leg("onchain", "/api/onchain", setOnchain),
        leg("venues", "/api/venues", (value) =>
          setVenues((prev) => mergeVenuesPayload(prev, value))
        ),
      ]);
      if (successes > 0)
        setLastUpdate(
          new Date().toLocaleTimeString("en-GB", { timeZone: "UTC" })
        );
    } finally {
      fetchInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const t = setInterval(fetchAll, 15_000);
    return () => clearInterval(t);
  }, [fetchAll]);

  const spot: number | null =
    typeof price?.price === "number" ? price.price : null;
  const entryNum = parseFloat(entry) || spot || 0;
  const sizeNum = parseFloat(size) || 0;

  const driftSol = useMemo(
    () =>
      (drift?.markets as AnyRec[] | undefined)?.find(
        (m) => m.symbol === "SOL"
      ) ?? null,
    [drift]
  );
  const solOi: number | null =
    driftSol?.openInterestTotalUsd ??
    (venues?.liquidState?.assets as AnyRec[] | undefined)?.find(
      (a) => a.symbol === "SOL"
    )?.openInterestUsd ??
    null;

  // Heatmap degradation path: if the price or OI feed drops mid-session,
  // the model keeps rendering from the last good reading — explicitly
  // labelled with its age — instead of going blank or half-empty.
  const [lastOi, setLastOi] = useState<{ v: number; at: number } | null>(null);
  const [lastSpot, setLastSpot] = useState<{ v: number; at: number } | null>(
    null
  );
  useEffect(() => {
    if (solOi != null) setLastOi({ v: solOi, at: Date.now() });
  }, [solOi]);
  useEffect(() => {
    if (spot != null) setLastSpot({ v: spot, at: Date.now() });
  }, [spot]);
  const effSpot = spot ?? lastSpot?.v ?? null;
  const effOi = solOi ?? lastOi?.v ?? null;
  const spotStale = spot == null && lastSpot != null;
  const oiStale = solOi == null && lastOi != null;
  const ageMinOf = (at: number) =>
    Math.max(1, Math.round((Date.now() - at) / 60_000));

  const bands = useMemo(
    () => (effSpot ? heatmapBands(effSpot, effOi) : []),
    [effSpot, effOi]
  );
  const maxShare = useMemo(
    () => Math.max(0.0001, ...bands.map((b) => b.share)),
    [bands]
  );
  const shortBands = bands
    .filter((b) => b.fromPct >= 0)
    .sort((a, b) => b.fromPct - a.fromPct);
  const longBands = bands
    .filter((b) => b.fromPct < 0)
    .sort((a, b) => b.fromPct - a.fromPct);
  const shortTotal = shortBands.reduce((s, b) => s + b.share, 0);
  const longTotal = longBands.reduce((s, b) => s + b.share, 0);

  // calculator math
  const margin = sizeNum / lev;
  const liqPrice =
    entryNum > 0
      ? side === "long"
        ? liqPriceLong(entryNum, lev, MM)
        : liqPriceShort(entryNum, lev, MM)
      : 0;
  const distPct =
    entryNum > 0 && spot
      ? side === "long"
        ? ((spot - liqPrice) / spot) * 100
        : ((liqPrice - spot) / spot) * 100
      : null;
  const health =
    distPct == null
      ? null
      : distPct > 15
        ? { label: "SAFE", cls: "green" }
        : distPct > 5
          ? { label: "WATCH", cls: "amber" }
          : { label: "DANGER", cls: "red" };
  const pnlAt = (movePct: number) =>
    side === "long" ? sizeNum * (movePct / 100) : -sizeNum * (movePct / 100);

  // sparkline
  const spark = useMemo(() => {
    if (history.length < 2) return "";
    const min = Math.min(...history);
    const max = Math.max(...history);
    const range = max - min || 1;
    const w = 260;
    const h = 48;
    return history
      .map(
        (v, i) =>
          `${((i / (history.length - 1)) * w).toFixed(1)},${(
            h - 4 - ((v - min) / range) * (h - 8)
          ).toFixed(1)}`
      )
      .join(" ");
  }, [history]);

  const lsAssets = (venues?.liquidState?.assets ?? []) as AnyRec[];
  const okx = (venues?.okx ?? []) as AnyRec[];

  // ---- on-chain (Velocity) derived state + risk alerts ------------------
  const velMarkets = (onchain?.velocity?.markets ?? []) as AnyRec[];
  const velSol = velMarkets.find((m) => m.name === "SOL-PERP") ?? null;
  // ---- on-chain (Jupiter / Pyth / Phoenix) ------------------------------
  const jupCustodies = (onchain?.jupiter?.custodies ?? []) as AnyRec[];
  const pyth = (onchain?.pyth ?? null) as AnyRec | null;
  const phoenix = (onchain?.phoenix ?? null) as AnyRec | null;
  const alerts: { level: "red" | "amber" | "green"; text: string }[] = [];
  if (
    velSol?.fundingPremiumPct != null &&
    Math.abs(velSol.fundingPremiumPct) >= 0.1
  ) {
    alerts.push({
      level: Math.abs(velSol.fundingPremiumPct) >= 0.25 ? "red" : "amber",
      text: `On-chain SOL-PERP mark trades ${fmtPct(velSol.fundingPremiumPct)} vs its oracle (alert threshold ±0.10%) — ${
        velSol.fundingPremiumPct > 0
          ? "longs are crowded on Solana's own perps venue"
          : "shorts are crowded on Solana's own perps venue"
      }.`,
    });
  }
  const nearBands = bands.filter(
    (b) => Math.abs(b.toPct) <= 0.03 && b.usd != null
  );
  const topBand = [...nearBands].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0];
  if (topBand && (topBand.usd ?? 0) >= 250_000) {
    alerts.push({
      level: "amber",
      text: `Largest modelled liquidation cluster within ±3% of spot: ~${fmtCompact(topBand.usd)} near ${fmtUsd(topBand.price, 2)} (heatmap model on OKX open interest, threshold $250K${oiStale ? `; OI is the last good reading, ~${ageMinOf(lastOi!.at)} min old` : ""}).`,
    });
  }
  const liqTot = venues?.liquidState?.liquidations24h?.totalUsd as
    | number
    | null
    | undefined;
  const lsStale = venues?.liquidState?.stale === true;
  const lsAgeMin = lsStale
    ? Math.max(1, Math.round((venues?.liquidState?.ageSec ?? 0) / 60))
    : 0;
  const lsStaleSuffix = lsStale
    ? ` Based on the last good Liquid State reading (~${lsAgeMin} min old) — the live feed is currently unavailable.`
    : "";
  if (liqTot != null && liqTot >= 5_000_000) {
    alerts.push({
      level: "red",
      text: `24h liquidations are elevated: ${fmtCompact(liqTot)} across tracked venues (alert threshold $5.0M).${lsStaleSuffix}`,
    });
  } else if (liqTot != null && liqTot >= 1_000_000) {
    alerts.push({
      level: "amber",
      text: `24h liquidations ${fmtCompact(liqTot)} across tracked venues — above the $1.0M watch level.${lsStaleSuffix}`,
    });
  }
  if (velSol?.dataAgeSecApprox != null && velSol.dataAgeSecApprox > 300) {
    alerts.push({
      level: "amber",
      text: `Velocity SOL-PERP AMM state is ~${Math.round(velSol.dataAgeSecApprox / 60)} min old on-chain — treat its values as stale.`,
    });
  }

  return (
    <div className="wrap">
      <header className="top">
        <div className="brand">
          <h1>
            SolPerp <span className="radar">Radar</span>
          </h1>
          <p>
            Live liquidation, margin, funding &amp; open-interest monitor for
            Solana perpetuals. Live price, funding and open interest —
            read-only, no wallet, no sign-up.
          </p>
        </div>
        <div className="badge-row">
          <span
            className={`badge ${!lastUpdate || errors.length > 0 ? "warn" : "live"}`}
          >
            <span className="ok-dot" />{" "}
            {!lastUpdate
              ? "CONNECTING"
              : errors.length > 0
                ? "DEGRADED"
                : lsStale
                  ? "MAINNET LIVE · 1 secondary feed stale"
                  : "LIVE"}{" "}
            · auto-refresh 15s
          </span>
          <span className="badge">Solana mainnet</span>
          <span className="badge">Last update {lastUpdate ? `${lastUpdate} UTC` : "…"}</span>
        </div>
      </header>

      {errors.length > 0 && (
        <p className="err">
          Some feeds failed this cycle ({errors.join("; ")}). Panels below show
          the last good data — nothing here is fabricated.
        </p>
      )}

      <div className="alerts">
        {alerts.length === 0 ? (
          <span
            className={`alert ${!lastUpdate || errors.length > 0 || lsStale ? "amber" : "green"}`}
          >
            {!lastUpdate
              ? "Connecting to live feeds — risk signals are not confirmed yet."
              : errors.length > 0 || lsStale
                ? "No threshold break is confirmed in the available data, but at least one feed is degraded or stale — treat this as incomplete, not an all-clear."
                : "No elevated risk signals right now."}{" "}
            Alerts fire only when a threshold breaks: on-chain mark premium
            ±0.10%, 24h liquidations $1.0M / $5.0M, a modelled liquidation
            cluster ≥ $250K within ±3% of spot, or on-chain AMM state older
            than ~5 minutes.
          </span>
        ) : (
          alerts.map((a, i) => (
            <span key={i} className={`alert ${a.level}`}>
              {a.text}
            </span>
          ))
        )}
      </div>

      <p className="sub" style={{ marginTop: 8 }}>
        Want this on-chain?{" "}
        <a href="/alert">Subscribe to liquidation alerts as a Blink</a>{" "}
        (Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL
        network fee, no push/email delivery; Devnet free test mode
        available).
      </p>

      <div className="card guide">
        <b>New here? Use this page in 60 seconds:</b> ① Read the alert strip
        above — it only speaks when a threshold breaks. ② Check the on-chain
        panel: if the mark trades far above the oracle, longs are crowded on
        Solana&apos;s own perps venue (and the reverse below it). ③ Before
        opening a perp, run your size through the risk calculator below and
        look at which heatmap band your liquidation price lands in. ④ Paste
        any wallet address into the wallet risk check to see its real
        positions and how close each one is to liquidation.
      </div>

      <details className="card" style={{ marginTop: 14 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          On-Chain Proof &amp; Methodology — how every number is read
        </summary>
        <ul style={{ lineHeight: 1.7, margin: "10px 0 0", paddingLeft: 18 }}>
          <li>
            Mainnet slot{" "}
            <b className="mono">{fmtNum(chain?.slot, 0)}</b> · on-chain panel
            read at slot{" "}
            <b className="mono">{fmtNum(onchain?.slot, 0)}</b> · Pyth SOL/USD{" "}
            {pyth?.price != null ? fmtUsd(pyth.price, 2) : "—"} published{" "}
            {pyth?.publishTime ? `${timeOf(pyth.publishTime)} UTC` : "—"} (
            {pyth?.ageSec != null ? `${pyth.ageSec}s` : "—"} old), read from
            Pyth&apos;s on-chain push-feed account.
          </li>
          <li>
            Velocity PerpMarket accounts are decoded from raw mainnet bytes
            with runtime validation: account length{" "}
            <b>1,560 bytes</b>, market name at byte offset <b>424</b>,
            market index sanity-checked before display. No indexer, no
            venue API.
          </li>
          <li>
            Jupiter Perpetuals: JLP pool + 6 Custody accounts decoded
            on-chain. Guardrail: a custody whose oracle is stale is{" "}
            <b>excluded from USD valuation</b> — the stale price is never
            used.
          </li>
          <li>
            Drift v2 is frozen: AMM state last updated at slot{" "}
            <b className="mono">
              {fmtNum(onchain?.driftLegacy?.lastUpdateSlot, 0)}
            </b>
            , last recorded SOL oracle{" "}
            {fmtUsd(onchain?.driftLegacy?.oraclePriceLastRecorded, 2)}.
            Frozen positions are shown without a risk score.
          </li>
          <li>
            OKX partial liquidations: USD = contracts × ctVal × ctMult
            (inverse-contract conversion), labelled partial — never a
            global total. Liquid State 24h liquidations are shown as
            historical context with a stale-age badge whenever the feed
            stops publishing.
          </li>
          <li>
            Read-only &amp; non-custodial: no wallet connection, no signing,
            no funds on this dashboard. The only transaction anywhere is the
            optional Memo Blink subscription (mainnet-beta by default, 0 SOL
            transferred, ~0.000005 SOL network fee; devnet free test mode
            available).
          </li>
        </ul>
      </details>

      <div style={{ height: 14 }} />

      <div className="grid cols-3">
        <div className="card">
          <h2>
            SOL / USD{" "}
            <span className="sub">
              {price?.priceSource ?? "live price"} · 24h CoinGecko
            </span>
          </h2>
          <div className="price-big">
            {spot != null ? fmtUsd(spot, 2) : "—"}
          </div>
          <div className="price-sub">
            <span
              className={
                (price?.change24hPct ?? 0) >= 0 ? "up" : "down"
              }
            >
              {fmtPct(price?.change24hPct)}
            </span>{" "}
            24h · vol {fmtCompact(price?.volume24hUsd)} · conf ±
            {price?.confidence != null ? fmtUsd(price.confidence, 3) : "—"}
          </div>
          {spark && (
            <svg
              viewBox="0 0 260 48"
              width="100%"
              height="48"
              style={{ marginTop: 10 }}
              preserveAspectRatio="none"
            >
              <polyline
                points={spark}
                fill="none"
                stroke="#14f195"
                strokeWidth="1.5"
              />
            </svg>
          )}
          <div className="src">
            Source: {price?.priceSource ?? "—"} for the live price,
            CoinGecko for 24h stats. Pyth is read on-chain now (Hermes
            HTTP returns 401 without an API key) — so the on-chain
            panel below cross-checks this price against the oracle value
            Velocity records on-chain
            {velSol
              ? ` (SOL-PERP oracle: ${fmtUsd(velSol.oraclePrice, 2)})`
              : ""}
            . Session price history only — refresh resets it.
          </div>
        </div>

        <div className="card">
          <h2>
            Solana chain <span className="sub">public mainnet RPC</span>
          </h2>
          <div className="row">
            <span className="label">Slot</span>
            <b className="mono">{fmtNum(chain?.slot, 0)}</b>
          </div>
          <div className="row">
            <span className="label">Throughput</span>
            <b className="mono">
              {chain?.tps != null ? `${fmtNum(chain.tps, 0)} TPS` : "—"}
            </b>
          </div>
          <div className="row">
            <span className="label">Epoch</span>
            <b className="mono">
              {chain?.epoch != null
                ? `#${chain.epoch} · ${fmtNum(chain.epochProgressPct, 1)}%`
                : "—"}
            </b>
          </div>
          <div className="src">
            Source: api.mainnet-beta.solana.com — getSlot,
            getRecentPerformanceSamples, getEpochInfo.
          </div>
        </div>

        <div className="card">
          <h2>
            Liquidations — live partial{" "}
            <span className="sub">OKX inverse contracts</span>
          </h2>
          {(() => {
            const okx = venues?.okxLiquidationsPartial;
            if (!okx)
              return (
                <p className="note">
                  Live OKX liquidation page unavailable right now — nothing
                  here is estimated in the meantime.
                </p>
              );
            return (
              <>
                <div className="big-num">{fmtCompact(okx.totalUsd)}</div>
                <div className="price-sub">
                  recent filled OKX liquidation orders (partial page, not a
                  24h or global total)
                </div>
                {["SOL", "BTC", "ETH"].map((a) => (
                  <div className="kv" key={a} style={{ marginTop: 4 }}>
                    <span>{a}</span>
                    <b>
                      {fmtCompact(okx.perAsset?.[a]?.totalUsd)} ·{" "}
                      {okx.perAsset?.[a]?.ordersCount ?? "—"} orders
                    </b>
                  </div>
                ))}
              </>
            );
          })()}
          <div className="src">
            Source: OKX public liquidation-orders · USD = contracts × ctVal
            × ctMult · as of{" "}
            {venues?.okxLiquidationsPartial?.asOf
              ? `${timeOf(venues.okxLiquidationsPartial.asOf)} UTC`
              : "—"}
            . Partial coverage, labelled as such.
          </div>
        </div>
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          24h liquidations — historical context{" "}
          <span className="sub">Liquid State</span>
          {venues?.liquidState?.stale && (
            <span className="badge warn" style={{ marginLeft: 8 }}>
              STALE · ~{lsAgeMin} min old
            </span>
          )}
        </h2>
        {(() => {
          const liq = venues?.liquidState?.liquidations24h;
          if (!liq)
            return (
              <p className="note">
                Liquidation feed unavailable right now, and no earlier
                reading is cached yet. This panel recovers on its own when
                the feed returns — nothing here is estimated in the
                meantime.
              </p>
            );
          return (
            <>
              <div className="big-num">{fmtCompact(liq.totalUsd)}</div>
              <div className="price-sub">total liquidated across the venues Liquid State tracks, 24h</div>
              <div className="kv" style={{ marginTop: 8 }}>
                <span>Longs liquidated</span>
                <b>{liq.longPct != null ? `${liq.longPct}%` : "—"}</b>
              </div>
              <div className="kv">
                <span>Shorts liquidated</span>
                <b>{liq.longPct != null ? `${100 - liq.longPct}%` : "—"}</b>
              </div>
              <div className="kv">
                <span>Most liquidations</span>
                <b>{liq.topAsset ?? "—"}</b>
              </div>
              <div className="kv">
                <span>Market regime</span>
                <b>{venues?.liquidState?.regime ?? "—"}</b>
              </div>
            </>
          );
        })()}
        {venues?.liquidState?.stale && (
          <p className="err" style={{ marginTop: 8 }}>
            Liquid State liquidation feed is unavailable — showing its last good
            reading from {timeOf(venues.liquidState.lastGoodAt)} UTC (~
            {lsAgeMin} min old). These are the feed&apos;s own last real
            values, never extrapolated.
          </p>
        )}
        <div className="src">
          Source: liquidstate.tech free agent API
          {venues?.liquidState?.stale
            ? ` · liquidation reading as of ${timeOf(venues.liquidState.liquidationAsOf ?? venues.liquidState.lastGoodAt)} UTC`
            : venues?.liquidState?.asOf
              ? ` · as of ${timeOf(venues.liquidState.asOf)} UTC`
              : ""}
          . Totals across tracked venues.
        </div>
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          On-chain perps — Velocity{" "}
          <span className="sub">
            Solana-native · decoded live from program accounts
          </span>
        </h2>
        <p className="note">
          This panel reads Velocity&apos;s PerpMarket accounts straight from
          the Solana blockchain (public RPC, raw account bytes decoded with
          the program&apos;s deployed IDL layout) — no venue API in between.
          Velocity is the live successor of Drift Protocol v2. It is a young
          venue, so open interest is still small; every number below is shown
          exactly as recorded on-chain. Premium = mark TWAP vs oracle TWAP —
          the funding driver: positive means longs pay, negative means
          shorts pay. The “implied funding APR” column is an{" "}
          <b>estimate</b> derived from that premium with the Drift-family
          estimator (hourly
          rate ≈ premium / 24, so APR ≈ premium × 365) — the venue&apos;s
          own recorded funding rate is not decoded here, so treat the
          column as an estimate, never a venue quote.
        </p>
        {onchain?.error && (
          <p className="err">On-chain feed error: {onchain.error}</p>
        )}
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Market</th>
                <th className="num">Oracle (on-chain)</th>
                <th className="num">Mark TWAP</th>
                <th className="num">Bid / Ask TWAP</th>
                <th className="num">Premium</th>
                <th className="num">Implied funding APR (est.)</th>
                <th className="num">OI long</th>
                <th className="num">OI short</th>
                <th className="num">OI total</th>
                <th className="num">Users</th>
                <th className="num">Margin init / maint</th>
                <th className="num">Max lev</th>
              </tr>
            </thead>
            <tbody>
              {velMarkets.map((m) =>
                m.error ? (
                  <tr key={m.marketIndex}>
                    <td colSpan={12} style={{ color: "var(--muted)" }}>
                      Market {m.marketIndex}: {m.error}
                    </td>
                  </tr>
                ) : (
                  <tr key={m.marketIndex}>
                    <td>
                      <b>{m.name}</b>
                    </td>
                    <td className="num">{fmtUsd(m.oraclePrice, 2)}</td>
                    <td className="num">{fmtUsd(m.markPriceTwap, 2)}</td>
                    <td className="num">
                      {fmtUsd(m.bidPriceTwap, 2)} / {fmtUsd(m.askPriceTwap, 2)}
                    </td>
                    <td
                      className="num"
                      style={{
                        color:
                          (m.fundingPremiumPct ?? 0) >= 0
                            ? "var(--green)"
                            : "var(--red)",
                      }}
                    >
                      {fmtPct(m.fundingPremiumPct)}
                    </td>
                    <td
                      className="num"
                      style={{
                        color:
                          (m.fundingPremiumPct ?? 0) >= 0
                            ? "var(--green)"
                            : "var(--red)",
                      }}
                    >
                      {m.fundingPremiumPct != null
                        ? fmtPct(m.fundingPremiumPct * 365, 1)
                        : "—"}
                    </td>
                    <td className="num">{fmtCompact(m.oiLongUsd)}</td>
                    <td className="num">{fmtCompact(m.oiShortUsd)}</td>
                    <td className="num">
                      <b>{fmtCompact(m.oiTotalUsd)}</b>
                    </td>
                    <td className="num">{fmtNum(m.users, 0)}</td>
                    <td className="num">
                      {m.marginRatioInitialPct != null
                        ? `${m.marginRatioInitialPct.toFixed(1)}% / ${m.marginRatioMaintenancePct.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="num">
                      {m.maxLeverage != null ? `${m.maxLeverage}×` : "—"}
                    </td>
                  </tr>
                )
              )}
              {velMarkets.length === 0 && (
                <tr>
                  <td colSpan={12} style={{ color: "var(--muted)" }}>
                    {onchain?.error ? "On-chain markets unavailable." : "Loading on-chain markets…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="src">
          Source: Solana mainnet RPC · Velocity program{" "}
          {onchain?.velocity?.program ?? "vELoC1…BDZ1P"} · read at slot{" "}
          {onchain?.slot != null ? fmtNum(onchain.slot, 0) : "—"}
          {velSol
            ? ` · SOL-PERP AMM state is ${velSol.dataAgeSlots} slots (~${velSol.dataAgeSecApprox}s) old`
            : ""}{" "}
          · fetched {timeOf(onchain?.fetchedAt)}. Margin ratios and max
          leverage are the market&apos;s own on-chain parameters — a position
          is liquidated once its margin ratio falls to the maintenance value.
        </div>
        {onchain?.driftLegacy && (
          <p className="note" style={{ marginTop: 8 }}>
            Venue health: legacy <b>Drift Protocol v2</b> is{" "}
            <b>paused since Apr 2026</b> — its SOL-PERP AMM state has been
            frozen at slot{" "}
            {fmtNum(onchain.driftLegacy.lastUpdateSlot, 0)} with a last
            recorded oracle of{" "}
            {fmtUsd(onchain.driftLegacy.oraclePriceLastRecorded, 2)}. That is
            a frozen historical record, not a live price; trading moved to
            Velocity above.
          </p>
        )}
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          On-chain perps — Jupiter (JLP) + Pyth oracle{" "}
          <span className="sub">
            Solana-native · second live venue, decoded from program accounts
          </span>
        </h2>
        <p className="note">
          Jupiter Perpetuals is the second live Solana perps venue in this
          feed: its JLP pool and six Custody accounts are read straight from
          the Solana blockchain (public RPC, raw bytes decoded with the
          program&apos;s account layouts) — no venue API in between.{" "}
          <b>Pyth SOL/USD</b> below is read on-chain from Pyth&apos;s push-feed
          account, not from Hermes HTTP (which returns 401 without an API
          key since Aug 2026):{" "}
          {pyth?.price != null ? (
            <>
              <b>{fmtUsd(pyth.price, 2)}</b> ± {fmtUsd(pyth.confidence, 4)}{" "}
              (published {timeOf(pyth.publishTime)} UTC,{" "}
              {pyth.ageSec != null ? `${pyth.ageSec}s` : "—"} old; vs
              CoinGecko spot{" "}
              {pyth.deviationVsSpotPct != null
                ? fmtPct(pyth.deviationVsSpotPct)
                : "—"}
              ).
            </>
          ) : (
            "unavailable right now."
          )}{" "}
          Long borrowed = Σ (position size − collateral) over all longs;
          short OI is the custody&apos;s recorded total. Borrow APR is{" "}
          <b>derived</b> from the on-chain jump-rate curve + utilization
          (the legacy hourly rate field is 0 on every custody). A custody
          whose oracle is stale shows no USD value for its balances — the
          stale price is never used.
        </p>
        {onchain?.jupiter?.error && (
          <p className="err">Jupiter feed error: {onchain.jupiter.error}</p>
        )}
        {onchain?.pyth?.error && (
          <p className="err">Pyth oracle error: {onchain.pyth.error}</p>
        )}
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Asset</th>
                <th className="num">Oracle (on-chain)</th>
                <th className="num">Pool owned</th>
                <th className="num">Locked</th>
                <th className="num">Util.</th>
                <th className="num">Borrow APR (derived)</th>
                <th className="num">Long borrowed</th>
                <th className="num">Short OI</th>
                <th className="num">Short avg px</th>
                <th className="num">Max lev</th>
              </tr>
            </thead>
            <tbody>
              {jupCustodies.map((c) =>
                c.error ? (
                  <tr key={c.asset}>
                    <td colSpan={10} style={{ color: "var(--muted)" }}>
                      {c.asset}: {c.error}
                    </td>
                  </tr>
                ) : (
                  <tr key={c.asset}>
                    <td>
                      <b>{c.asset}</b>
                      {c.status === "disabled" && (
                        <span style={{ color: "var(--muted)" }}> · disabled</span>
                      )}
                      {c.oracleStale && (
                        <span style={{ color: "var(--red)" }}> · oracle stale</span>
                      )}
                    </td>
                    <td className="num">
                      {c.oraclePrice != null
                        ? fmtUsd(c.oraclePrice, c.asset === "BTC" ? 0 : 2)
                        : c.oracleKind === "Doves"
                          ? "Doves (not decoded)"
                          : "—"}
                    </td>
                    <td className="num">{fmtCompact(c.ownedUsd)}</td>
                    <td className="num">{fmtCompact(c.lockedUsd)}</td>
                    <td className="num">
                      {c.utilizationPct != null
                        ? `${c.utilizationPct.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="num">
                      {c.borrowAprPct != null
                        ? `${c.borrowAprPct.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="num">{fmtCompact(c.longBorrowedUsd)}</td>
                    <td className="num">{fmtCompact(c.shortOiUsd)}</td>
                    <td className="num">
                      {c.shortAvgPrice ? fmtUsd(c.shortAvgPrice, 2) : "—"}
                    </td>
                    <td className="num">
                      {c.maxLeverageX != null ? `${c.maxLeverageX}×` : "—"}
                    </td>
                  </tr>
                )
              )}
              {jupCustodies.length === 0 && (
                <tr>
                  <td colSpan={10} style={{ color: "var(--muted)" }}>
                    {onchain?.jupiter?.error ? "Jupiter custodies unavailable." : "Loading Jupiter custodies…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="src">
          Source: Solana mainnet RPC · Jupiter Perpetuals program{" "}
          {onchain?.jupiter?.program ?? "PERPHjGBq…2qQJu"} · JLP pool AUM{" "}
          {onchain?.jupiter?.aumUsd != null
            ? fmtCompact(onchain.jupiter.aumUsd)
            : "—"}{" "}
          (max {onchain?.jupiter?.maxAumUsd != null ? fmtCompact(onchain.jupiter.maxAumUsd) : "—"})
          · read at slot {onchain?.slot != null ? fmtNum(onchain.slot, 0) : "—"} ·
          fetched {timeOf(onchain?.fetchedAt)}.
        </div>
        {phoenix && (
          <p className="note" style={{ marginTop: 8 }}>
            <b>Phoenix — Venue Liquidity &amp; Spread Health Monitor</b>{" "}
            (on-chain CLOB): SOL/USDC book status{" "}
            <b>
              {phoenix.status === "STALE_BOOK"
                ? "stale book (no fresh two-sided liquidity)"
                : phoenix.status ?? "—"}
            </b>{" "}
            — best bid {fmtUsd(phoenix.bestBid, 2)} / best ask{" "}
            {fmtUsd(phoenix.bestAsk, 2)} (spread{" "}
            {phoenix.spreadPct != null
              ? `${phoenix.spreadPct.toFixed(1)}%`
              : "—"}
            , mid {phoenix.midDeviationVsPythPct != null
              ? `${phoenix.midDeviationVsPythPct.toFixed(1)}% away from the Pyth oracle`
              : "—"}
            ). Shown as a venue-health signal only, never as a live price
            source.
          </p>
        )}
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          Perp markets — live{" "}
          <span className="sub">last price, funding, open interest</span>
        </h2>
        <p className="note">
          CEX reference: SOL/BTC/ETH perpetuals from the OKX public API —
          last price, funding rate and open interest, refreshed every 15
          seconds. For Solana-native on-chain state, see the Velocity and
          Jupiter panels above.
        </p>
        {drift?.error && <p className="err">Drift feed error: {drift.error}</p>}
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Market</th>
                <th className="num">Last</th>
                <th className="num">Funding / 8h</th>
                <th className="num">Funding APR</th>
                <th className="num">OI total</th>
              </tr>
            </thead>
            <tbody>
              {((drift?.markets ?? []) as AnyRec[]).map((m) => (
                <tr key={m.market}>
                  <td>
                    <b>{m.symbol}-PERP</b>
                  </td>
                  <td className="num">{fmtUsd(m.lastPrice, 2)}</td>
                  <td className="num">{fmtPct(m.fundingRateHourlyPct * 8)}</td>
                  <td
                    className="num"
                    style={{
                      color:
                        (m.fundingAprPct ?? 0) >= 0
                          ? "var(--green)"
                          : "var(--red)",
                    }}
                  >
                    {fmtPct(m.fundingAprPct, 1)}
                  </td>
                  <td className="num">
                    <b>{fmtCompact(m.openInterestTotalUsd)}</b>
                  </td>
                </tr>
              ))}
              {(!drift?.markets || drift.markets.length === 0) && (
                <tr>
                  <td colSpan={5} style={{ color: "var(--muted)" }}>
                    {drift?.error ? "Market feed unavailable." : "Loading markets…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="src">
          Source: OKX public REST (ticker, funding-rate, open-interest) ·
          fetched {timeOf(drift?.fetchedAt)} · funding shown per 8h and
          annualised (×3/day ×365, no compounding).
        </div>
      </div>

      <div style={{ height: 14 }} />

      <div className="grid cols-2">
        <div className="card">
          <h2>
            Liquidation heatmap — SOL{" "}
            <span className="sub">model estimate, ±10% around spot</span>
          </h2>
          <p className="note">
            Estimated liquidation pressure by price band, from OKX SOL-PERP
            open interest ({effOi != null ? fmtCompact(effOi) : "OI unavailable"})
            and an explicit leverage mix (5× 20%, 10× 30%, 20× 30%, 40× 15%,
            100× 5%). This is a <b>model</b>, not exchange order-book data —
            no venue publishes real liquidation levels for free.
            {oiStale && (
              <>
                {" "}
                <b>
                  OI feed interrupted — bands are modelled from the last
                  good OI reading ({fmtCompact(lastOi!.v)},{" "}
                  {new Date(lastOi!.at).toLocaleTimeString("en-GB", { timeZone: "UTC" })} UTC, ~
                  {ageMinOf(lastOi!.at)} min old).
                </b>
              </>
            )}
            {spotStale && (
              <>
                {" "}
                <b>
                  Price feed interrupted — band prices use the last good
                  spot ({fmtUsd(lastSpot!.v, 2)}, ~{ageMinOf(lastSpot!.at)}{" "}
                  min old).
                </b>
              </>
            )}
            {effOi == null && (
              <> Dollar values appear as soon as an OI reading lands.</>
            )}
          </p>
          {effSpot == null && <p className="err">Waiting for SOL price…</p>}
          {effSpot != null && (
            <div className="heat">
              <div>
                <h3>
                  <span className="tag-short">▲ Short liquidations</span>{" "}
                  (price up)
                </h3>
                {shortBands.map((b) => (
                  <div className="bar-row" key={`s${b.fromPct}`}>
                    <span className="px">{fmtUsd(b.price, 2)}</span>
                    <span className="bar-track">
                      <span
                        className="bar-fill short"
                        style={{
                          display: "block",
                          width: `${(b.share / maxShare) * 100}%`,
                        }}
                      />
                    </span>
                    <span className="val">
                      {b.usd != null ? fmtCompact(b.usd) : fmtPct(b.share * 100, 1)}
                    </span>
                  </div>
                ))}
                <div className="kv" style={{ marginTop: 8 }}>
                  <span>Short-liq share within ±10%</span>
                  <b>{fmtPct(shortTotal * 100, 1)} of OI</b>
                </div>
              </div>
              <div>
                <h3>
                  <span className="tag-long">▼ Long liquidations</span>{" "}
                  (price down)
                </h3>
                {longBands.map((b) => (
                  <div className="bar-row" key={`l${b.fromPct}`}>
                    <span className="px">{fmtUsd(b.price, 2)}</span>
                    <span className="bar-track">
                      <span
                        className="bar-fill long"
                        style={{
                          display: "block",
                          width: `${(b.share / maxShare) * 100}%`,
                        }}
                      />
                    </span>
                    <span className="val">
                      {b.usd != null ? fmtCompact(b.usd) : fmtPct(b.share * 100, 1)}
                    </span>
                  </div>
                ))}
                <div className="kv" style={{ marginTop: 8 }}>
                  <span>Long-liq share within ±10%</span>
                  <b>{fmtPct(longTotal * 100, 1)} of OI</b>
                </div>
              </div>
            </div>
          )}
          <div className="midline">
            Current price {effSpot != null ? fmtUsd(effSpot, 2) : "—"}
            {spotStale ? " (last good)" : ""} · bands are 0.5% wide ·
            isolated margin, 0.5% maintenance margin assumed
            {oiStale ? ` · OI ~${ageMinOf(lastOi!.at)} min old` : ""}
          </div>
        </div>

        <div className="card">
          <h2>
            Position risk calculator{" "}
            <span className="sub">isolated margin · 0.5% maint. margin</span>
          </h2>
          <div className="field">
            <label>Side</label>
            <div className="seg">
              <button
                className={side === "long" ? "active" : ""}
                aria-pressed={side === "long"}
                onClick={() => setSide("long")}
              >
                Long
              </button>
              <button
                className={side === "short" ? "active" : ""}
                aria-pressed={side === "short"}
                onClick={() => setSide("short")}
              >
                Short
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="calc-entry">
              Entry price (USD) — defaults to live SOL price
            </label>
            <input
              id="calc-entry"
              type="number"
              min="0"
              step="any"
              value={entry}
              placeholder={spot != null ? fmtNum(spot, 2) : ""}
              onChange={(e) => setEntry(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="calc-leverage">Leverage: {lev}×</label>
            <input
              id="calc-leverage"
              type="range"
              min={1}
              max={50}
              value={lev}
              onChange={(e) => setLev(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="calc-size">Position size (USD)</label>
            <input
              id="calc-size"
              type="number"
              min="0"
              step="any"
              value={size}
              onChange={(e) => setSize(e.target.value)}
            />
          </div>
          {entryNum > 0 && sizeNum > 0 && (
            <>
              <div className="kv">
                <span>Margin required</span>
                <b>{fmtUsd(margin, 2)}</b>
              </div>
              <div className="kv">
                <span>Liquidation price</span>
                <b
                  style={{
                    color:
                      side === "long" ? "var(--red)" : "var(--green)",
                  }}
                >
                  {fmtUsd(liqPrice, 2)}
                </b>
              </div>
              <div className="kv">
                <span>Distance to liquidation</span>
                <b>{distPct != null ? fmtPct(distPct, 2) : "—"}</b>
              </div>
              <div className="kv">
                <span>Health</span>
                {health && (
                  <span className={`pill ${health.cls}`}>{health.label}</span>
                )}
              </div>
              <div className="gauge">
                <span
                  className="marker"
                  style={{
                    left: `${Math.min(
                      100,
                      Math.max(0, ((distPct ?? 0) / 30) * 100)
                    )}%`,
                  }}
                />
              </div>
              <div className="kv">
                <span>P&amp;L if SOL moves +5%</span>
                <b
                  style={{
                    color: pnlAt(5) >= 0 ? "var(--green)" : "var(--red)",
                  }}
                >
                  {fmtUsd(pnlAt(5), 2)}
                </b>
              </div>
              <div className="kv">
                <span>P&amp;L if SOL moves −5%</span>
                <b
                  style={{
                    color: pnlAt(-5) >= 0 ? "var(--green)" : "var(--red)",
                  }}
                >
                  {fmtUsd(pnlAt(-5), 2)}
                </b>
              </div>
              <p className="note" style={{ marginTop: 10 }}>
                Formula: long liq = entry·(1−1/L)/(1−mm); short liq =
                entry·(1+1/L)/(1+mm), mm = 0.5%. Real venues differ by
                margin mode and fees — this is an estimate, not a guarantee.
              </p>
              <div className="share-row">
                <button
                  onClick={() =>
                    copyText(
                      `SolPerp Radar risk check — SOL-PERP ${side.toUpperCase()} · entry ${fmtUsd(entryNum, 2)} · ${lev}x · size ${fmtUsd(sizeNum, 2)} → liquidation ${fmtUsd(liqPrice, 2)} (${distPct != null ? fmtPct(distPct, 2) : "—"} away), margin ${fmtUsd(margin, 2)}, health ${health?.label ?? "—"}. Live radar: https://solperp-radar.vercel.app`,
                      "summary"
                    )
                  }
                >
                  {copied === "summary" ? "Copied" : "Copy risk summary"}
                </button>
                <button
                  onClick={() => copyText(window.location.href, "link")}
                >
                  {copied === "link" ? "Copied" : "Copy shareable link"}
                </button>
              </div>
              {copied === "failed" && (
                <p className="err">
                  Clipboard was blocked by the browser — the address bar
                  already holds this exact calculation in its URL; copy it
                  from there.
                </p>
              )}
              <p className="note" style={{ marginTop: 6 }}>
                This calculation lives in the page URL — anyone opening the
                shared link sees the same side, entry, leverage and size.
                No wallet, no sign-up.
              </p>
            </>
          )}
        </div>
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          Check a wallet&apos;s perp risk{" "}
          <span className="sub">
            paste any address · read-only · no connect
          </span>
        </h2>
        <p className="note">
          Reads that wallet&apos;s Drift + Velocity User accounts on-chain
          (sub-accounts 0–2) and scores each open perp position against the
          live oracle mark. Nothing is signed, nothing is sent — the address
          is only used for a public RPC read.
        </p>
        <p className="note" style={{ marginTop: 6 }}>
          <b>Cross-margin collateral is not valued.</b> Scores use a
          per-position isolated-margin model; real cross-margin liquidation
          depends on the account&apos;s total collateral, which this read
          does not assess — a position past its closest-case liquidation
          price is NOT necessarily liquidated.
        </p>
        <div className="field">
          <label htmlFor="wallet-address">Solana wallet address</label>
          <input
            id="wallet-address"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={wallet}
            placeholder="e.g. DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3"
            onChange={(e) => setWallet(e.target.value.trim())}
            onKeyDown={(e) => {
              if (e.key === "Enter") checkWallet(wallet);
            }}
          />
        </div>
        <div className="share-row">
          <button
            onClick={() => checkWallet(wallet)}
            disabled={walletLoading || !wallet}
          >
            {walletLoading ? "Reading on-chain…" : "Check risk"}
          </button>
          {SAMPLE_WALLETS.map((s) => (
            <button
              key={s.id}
              onClick={() => checkWallet(s.address)}
              disabled={walletLoading}
              title={s.address}
            >
              {s.label}
            </button>
          ))}
        </div>
        {walletErr && (
          <p className="err" role="alert">
            {walletErr}
          </p>
        )}
        {walletResult && (
          <>
            {walletResult.summary?.totalPositions === 0 ? (
              <p className="note" style={{ marginTop: 10 }}>
                {walletResult.skippedUnknownMarket > 0 ||
                walletResult.accounts?.some((a: AnyRec) => a.error)
                  ? "No readable open perp positions were returned, but part of this wallet could not be decoded or priced — this is not proof that the wallet has no positions."
                  : "No open perp positions found for this address on Drift or Velocity (sub-accounts 0–2). Either the wallet never traded perps on these venues, or its positions are fully closed."}
              </p>
            ) : (
              <>
                <div className="kv" style={{ marginTop: 10 }}>
                  <span>Worst risk</span>
                  <span
                    className={`pill ${pillCls(walletResult.summary?.worstBand ?? "UNKNOWN")}`}
                  >
                    {walletResult.summary?.worstBand ?? "—"}
                    {walletResult.summary?.worstRiskScore != null
                      ? ` · ${walletResult.summary.worstRiskScore}/100`
                      : ""}
                  </span>
                </div>
                <div className="kv">
                  <span>Live positions</span>
                  <b>
                    {walletResult.summary?.livePositions ?? 0}
                    {walletResult.summary?.frozenPositions > 0
                      ? ` (+${walletResult.summary.frozenPositions} frozen Drift)`
                      : ""}
                  </b>
                </div>
                <div className="kv">
                  <span>Live notional</span>
                  <b>{fmtUsd(walletResult.summary?.liveNotionalUsd, 2)}</b>
                </div>
                <div className="kv">
                  <span>Net live P&amp;L</span>
                  <b
                    style={{
                      color:
                        (walletResult.summary?.netLivePnlUsd ?? 0) >= 0
                          ? "var(--green)"
                          : "var(--red)",
                    }}
                  >
                    {fmtUsd(walletResult.summary?.netLivePnlUsd, 2)}
                  </b>
                </div>
                {(walletResult.skippedUnknownMarket > 0 ||
                  walletResult.accounts?.some((a: AnyRec) => a.error)) && (
                  <p className="err" style={{ marginTop: 10 }}>
                    Partial read: some positions/accounts could not be decoded
                    or priced and are excluded below.
                  </p>
                )}
                <div style={{ overflowX: "auto", marginTop: 10 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Market</th>
                        <th>Side</th>
                        <th className="num">Size</th>
                        <th className="num">Entry</th>
                        <th className="num">Mark</th>
                        <th className="num">P&amp;L</th>
                        <th className="num">Survival lev</th>
                        <th>Risk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletResult.positions.map((p: AnyRec, i: number) => (
                        <tr key={i}>
                          <td>
                            {p.market}
                            {!p.live && (
                              <span className="sub"> · frozen</span>
                            )}
                          </td>
                          <td
                            style={{
                              color:
                                p.side === "long"
                                  ? "var(--green)"
                                  : "var(--red)",
                            }}
                          >
                            {p.side}
                          </td>
                          <td className="num mono">
                            {fmtNum(Math.abs(p.sizeBase), 4)}
                          </td>
                          <td className="num mono">
                            {p.entry != null ? fmtUsd(p.entry, 2) : "—"}
                          </td>
                          <td className="num mono">{fmtUsd(p.mark, 2)}</td>
                          <td
                            className="num mono"
                            style={{
                              color:
                                (p.pnlUsd ?? 0) >= 0
                                  ? "var(--green)"
                                  : "var(--red)",
                            }}
                          >
                            {p.pnlUsd != null ? fmtUsd(p.pnlUsd, 2) : "—"}
                          </td>
                          <td className="num mono">
                            {p.survivalLeverage != null
                              ? `${fmtNum(p.survivalLeverage, 1)}×`
                              : p.inProfit
                                ? "∞ (in profit)"
                                : "—"}
                          </td>
                          <td>
                            {p.riskScore != null ? (
                              <span className={`pill ${pillCls(p.riskBand)}`}>
                                {p.riskBand} · {p.riskScore}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="note" style={{ marginTop: 10 }}>
                  Survival leverage = the highest isolated leverage a
                  position could have carried without liquidating at the
                  current mark (0.5% maintenance margin). Closest-case
                  liquidation at each market&apos;s maximum leverage is in
                  the API response. Real cross-margin liquidation depends on
                  the account&apos;s total collateral, which this read does
                  not value — a position past its closest-case liquidation
                  price is NOT necessarily liquidated. Drift positions are
                  frozen since Apr 2026 and carry no risk score.
                </p>
                <div className="share-row">
                  <button
                    onClick={() =>
                      copyText(
                        `SolPerp Radar wallet risk — ${walletResult.address}: worst ${walletResult.summary?.worstBand ?? "—"}${walletResult.summary?.worstRiskScore != null ? ` ${walletResult.summary.worstRiskScore}/100` : ""} · ${walletResult.summary?.livePositions ?? 0} live positions · notional ${fmtUsd(walletResult.summary?.totalNotionalUsd, 2)} · net P&L ${fmtUsd(walletResult.summary?.netLivePnlUsd, 2)}. Live radar: https://solperp-radar.vercel.app`,
                        "wallet-summary"
                      )
                    }
                  >
                    {copied === "wallet-summary" ? "Copied" : "Copy risk summary"}
                  </button>
                  <button
                    onClick={() =>
                      copyText(
                        `${window.location.origin}${shareableRiskPath(walletResult.address)}`,
                        "wallet-link"
                      )
                    }
                  >
                    {copied === "wallet-link"
                      ? "Copied"
                      : "Copy Shareable Risk Link"}
                  </button>
                  <a
                    className="btn-link"
                    href={alertHandoffPath(
                      walletResult.address,
                      walletResult.summary?.worstRiskScore ?? null
                    )}
                  >
                    Set Liquidation Alert Blink →
                  </a>
                </div>
              </>
            )}
            <p className="note" style={{ marginTop: 10 }}>
              <b>Cross-margin collateral is not valued</b> in this result —
              including for the 1-Click samples. Real cross-margin
              liquidation depends on the account&apos;s total collateral,
              which this read does not assess.
            </p>
            <p className="note" style={{ marginTop: 6 }}>
              This check lives in the page URL — anyone opening the shared
              link sees the same wallet&apos;s risk. Source: public Solana
              RPC, slot {fmtNum(walletResult.slot, 0)} ·{" "}
              {timeOf(walletResult.fetchedAt)}.
            </p>
          </>
        )}
      </div>

      <div style={{ height: 14 }} />

      <div className="card">
        <h2>
          Funding rates by venue{" "}
          <span className="sub">OKX + Liquid State cross-check</span>
        </h2>
        <p className="note">
          What longs pay shorts (positive) or shorts pay longs (negative), per
          8 hours. Extreme funding + rising OI is the classic crowded-trade
          warning.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Asset</th>
                <th className="num">OKX funding / 8h</th>
                <th className="num">OKX APR</th>
                <th className="num">OKX OI</th>
                <th className="num">Next funding</th>
                <th className="num">Liquid State funding / 8h</th>
              </tr>
            </thead>
            <tbody>
              {okx.map((o) => {
                const ls = lsAssets.find((a) => a.symbol === o.symbol);
                return (
                  <tr key={o.symbol}>
                    <td>
                      <b>{o.symbol}</b>
                    </td>
                    <td
                      className="num"
                      style={{
                        color:
                          (o.fundingRate8hPct ?? 0) >= 0
                            ? "var(--green)"
                            : "var(--red)",
                      }}
                    >
                      {o.fundingRate8hPct != null
                        ? `${o.fundingRate8hPct.toFixed(4)}%`
                        : "—"}
                    </td>
                    <td className="num">{fmtPct(o.fundingAprPct, 1)}</td>
                    <td className="num">
                      {o.openInterestUsd != null
                        ? fmtCompact(o.openInterestUsd)
                        : o.openInterestContracts != null
                          ? `${fmtNum(o.openInterestContracts, 0)} contracts`
                          : "—"}
                    </td>
                    <td className="num">{timeOf(o.nextFundingTime)} UTC</td>
                    <td className="num">
                      {ls?.fundingRate8hPct != null
                        ? `${Number(ls.fundingRate8hPct).toFixed(4)}%`
                        : "—"}
                    </td>
                  </tr>
                );
              })}
              {okx.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ color: "var(--muted)" }}>
                    {errors.some((e) => e.startsWith("venues:")) ? "Venue data unavailable." : "Loading venue data…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="src">
          Source: OKX public REST, cross-checked against the independent
          Liquid State free agent API — those are the only two funding
          sources, and both are named wherever their numbers appear.
          Funding APR = 8h rate × 1,095, no compounding.
        </div>
      </div>

      <footer>
        <p>
          <b>SolPerp Radar</b> — built during the Solana “Perps and
          Prediction Markets” hackathon (1–8 Dec 2026) by ALDI FERDIANSYAH.
          Read-only dashboard: it never asks for a wallet, a key, or a
          signature. The optional Blink Memo record is the one explicit
          exception (0 SOL transferred).
        </p>
        <p>
          <b>Methodology.</b> Price: Pyth SOL/USD read on-chain from its
          push-feed account (replaces Hermes HTTP, which returns 401
          without an API key), with CoinGecko for 24h stats and OKX ticker
          fallback; the on-chain panel cross-checks the price
          against the oracle Velocity records on-chain. On-chain perps:
          Velocity PerpMarket accounts decoded directly from Solana RPC
          (layout from the program&apos;s deployed IDL, v2.169.0; computed
          account size 1560 bytes matches the live accounts exactly, and
          every market is sanity-checked before display). Second live venue:
          Jupiter Perpetuals JLP pool + Custody accounts decoded from raw
          bytes (Carbon decoder 3.0.0 layouts; borrow APR derived from the
          on-chain jump-rate curve + utilization). Phoenix SOL/USDC book
          read via the Phoenix SDK as a venue liquidity &amp; spread
          health monitor — its book is stale (87%
          spread on 8 Dec 2026) and is shown only as a venue-health signal.
          Implied funding
          APR in that panel is an estimate derived from the on-chain
          premium (hourly ≈ premium/24, APR ≈ premium × 365, the
          Drift-family estimator) — it is not the venue&apos;s recorded
          funding rate. Legacy Drift
          Protocol v2 paused in Apr 2026 — its PerpMarket state (decoded
          with the deployed Drift IDL v2.150.0) is frozen on-chain and is
          shown only as a venue-health signal, never as live data. Perp
          markets (CEX reference): OKX public REST (ticker, funding-rate,
          open-interest). Funding/OI cross-check + 24h liquidations: Liquid
          State free API. Liquidation heatmap: a transparent model
          (leverage mix + isolated margin math, maintenance margin 0.5%) —
          labelled as a model because no venue publishes true liquidation
          levels for free. Calculator: exact isolated-margin formulas shown
          in the panel.
        </p>
        <p>
          Information only — not financial advice. Data refreshes every 15
          seconds; each panel shows its own source and fetch time.
        </p>
      </footer>
    </div>
  );
}
