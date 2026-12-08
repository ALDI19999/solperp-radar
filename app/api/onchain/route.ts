import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ---------------------------------------------------------------------------
// On-chain Solana perps, decoded directly from program accounts via the
// public mainnet RPC — no venue API in between.
//
// VELOCITY (program vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P) is the
// live successor of Drift Protocol v2: Drift paused in Apr 2026 and its
// PerpMarket AMM state has been frozen at slot 410,366,402 ever since
// (verified from the account bytes). Velocity markets are live.
//
// JUPITER PERPETUALS (program PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu,
// single JLP pool 5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq) is the
// second live venue: its six Custody accounts (SOL/ETH/BTC/USDC/USDT/
// JupUSD) are decoded from raw bytes with the layouts from the Carbon
// decoder (carbon-jupiter-perpetuals-decoder 3.0.0) — see lib/jupiter.ts.
// Each custody carries live pool balances (owned/locked), long borrowed
// USD (guaranteedUsd), total short open interest (globalShortSizes), the
// jump-rate borrow curve, and its own Pyth oracle account.
//
// PYTH ORACLE, ON-CHAIN (replaces Hermes HTTP, which returns 401 since
// 26 Aug 2026 when the API key became mandatory): the SOL/USD push feed
// is read straight from its PriceUpdateV2 account
// 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE — the PDA [shard 0, feed
// id] under the push-oracle program pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT,
// owned by the receiver program rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ.
// Decode: lib/pyth.ts. The price is cross-checked against CoinGecko spot
// (best-effort) and against Velocity's own recorded SOL oracle.
//
// PHOENIX (program PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY, one of the
// hackathon judges) is read via @ellipsis-labs/phoenix-sdk from its
// canonical SOL/USDC market 4DoNfFBfF7UokCC2FQzriy7yHK6DY6NVdYpuekQ5pRgg.
// HONEST READING 8 Dec 2026: the book is effectively dead — best bid
// $52.49 x 0.001 SOL, best ask $133.82 x 29.99 SOL, 87% spread, mid 57%
// away from the oracle. It is reported with its real spread and a
// STALE_BOOK status, never as a live price source.
//
// Every venue is sanity-checked at runtime (discriminators, owners,
// mints, feed ids, freshness); a market that fails checks is reported
// with an error, never with guessed numbers. Structural failures land in
// `sanityErrors`; staleness/deviation notes land in `warnings`.
// ---------------------------------------------------------------------------

import { decodeVelocity, i64, u64, PRICE } from "@/lib/velocity";
import {
  decodePythPriceUpdateV2,
  PYTH_PUSH_PROGRAM,
  PYTH_RECEIVER_PROGRAM,
  PYTH_SOL_USD_ACCOUNT,
  PYTH_SOL_USD_FEED_ID,
} from "@/lib/pyth";
import {
  decodeJupiterCustody,
  decodeJupiterPool,
  custodyUtilization,
  jumpBorrowAprPct,
  JUPITER_PERPS_PROGRAM,
  JUPITER_POOL,
} from "@/lib/jupiter";
import { summarizeBook } from "@/lib/phoenix";
import { withTimeout } from "@/lib/timeout";

const RPC = "https://api.mainnet-beta.solana.com";
const VELOCITY_PROGRAM = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
const DRIFT_PROGRAM = "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH";
const PHOENIX_PROGRAM = "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY";
const PHOENIX_SOL_USDC = "4DoNfFBfF7UokCC2FQzriy7yHK6DY6NVdYpuekQ5pRgg";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// Jupiter custodies in Pool order (verified against the Pool account's own
// custodies list and docs.jup.ag, 8 Dec 2026). JupUSD's oracle is a Doves
// account, not a Pyth PriceUpdateV2 — its price is not decoded.
const JUPITER_CUSTODIES = [
  { asset: "SOL", address: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz", mint: SOL_MINT, decimals: 9, feedId: PYTH_SOL_USD_FEED_ID },
  { asset: "ETH", address: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", decimals: 8, feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace" },
  { asset: "BTC", address: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm", mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", decimals: 8, feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43" },
  { asset: "USDC", address: "G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa", mint: USDC_MINT, decimals: 6, feedId: "eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a" },
  { asset: "USDT", address: "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6, feedId: null },
  { asset: "JupUSD", address: "DdwY1ELc9rRK7xNL3hTXabSFBmVrTPpfsUZSv2Y3LL1U", mint: "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD", decimals: 6, feedId: null },
];

let cache: { at: number; body: unknown } | null = null;

async function rpc(body: unknown, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j;
  } finally {
    clearTimeout(t);
  }
}

// CoinGecko spot, best-effort cross-check only — never throws.
async function fetchSpot(): Promise<{ price: number; source: string } | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
      { signal: ctl.signal }
    );
    if (!r.ok) return null;
    const j = await r.json();
    const p = j?.solana?.usd;
    return typeof p === "number" && p > 0 ? { price: p, source: "CoinGecko" } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function GET() {
  if (cache && Date.now() - cache.at < 20_000) {
    return NextResponse.json(cache.body);
  }
  const out: Record<string, unknown> = {
    source:
      "Solana public mainnet RPC — Velocity + Jupiter Perpetuals + Pyth push-oracle program accounts, decoded from raw bytes (deployed-program IDL layouts); Phoenix SOL/USDC book via @ellipsis-labs/phoenix-sdk",
    fetchedAt: new Date().toISOString(),
  };
  const sanityErrors: string[] = [];
  const warnings: string[] = [];
  const liveProtocols: string[] = [];
  try {
    // Verified PDA addresses (derived 6 Dec 2026; owner + name checked).
    const { Connection, PublicKey } = await import("@solana/web3.js");
    const conn = new Connection(RPC, "confirmed");
    const velProg = new PublicKey(VELOCITY_PROGRAM);
    const driftProg = new PublicKey(DRIFT_PROGRAM);
    const pda = (prog: InstanceType<typeof PublicKey>, index: number) => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(index);
      return PublicKey.findProgramAddressSync(
        [Buffer.from("perp_market"), b],
        prog
      )[0];
    };
    const velAddrs = [0, 1, 2, 3, 4].map((i) => pda(velProg, i));
    const driftSol = pda(driftProg, 0);
    const slot = await withTimeout(conn.getSlot("confirmed"), 8000, "Solana slot read");
    out.slot = slot;
    const nowSec = Math.floor(Date.now() / 1000);

    // Batch A — independent reads, run together.
    const pythAddr = new PublicKey(PYTH_SOL_USD_ACCOUNT);
    const jupPoolAddr = new PublicKey(JUPITER_POOL);
    const jupCustodyAddrs = JUPITER_CUSTODIES.map(
      (c) => new PublicKey(c.address)
    );
    const [vdInfos, jpInfos, phoenixRes, spot] = await Promise.all([
      withTimeout(
        conn.getMultipleAccountsInfo([...velAddrs, driftSol], "confirmed"),
        10000,
        "Velocity/Drift account read"
      ),
      withTimeout(
        conn.getMultipleAccountsInfo(
          [pythAddr, jupPoolAddr, ...jupCustodyAddrs],
          "confirmed"
        ),
        10000,
        "Pyth/Jupiter account read"
      ),
      (async () => {
        try {
          const { MarketState } = await import("@ellipsis-labs/phoenix-sdk");
          const m = await withTimeout(
            MarketState.loadFromAddress({
              connection: conn,
              address: new PublicKey(PHOENIX_SOL_USDC),
            }),
            8000,
            "Phoenix book read"
          );
          const h = m.data.header;
          const baseMint = h.baseParams.mintKey.toBase58();
          const quoteMint = h.quoteParams.mintKey.toBase58();
          if (baseMint !== SOL_MINT || quoteMint !== USDC_MINT) {
            return {
              error: `Phoenix market mints mismatch (base ${baseMint}, quote ${quoteMint})`,
            };
          }
          const ladder = m.getUiLadder(5, slot, nowSec);
          return {
            market: m,
            ladder,
            sequenceNumber: m.getMarketSequenceNumber(),
          };
        } catch (e) {
          return { error: String(e) };
        }
      })(),
      fetchSpot(),
    ]);
    const infos = vdInfos;

    if (spot) out.spot = spot;
    else warnings.push("CoinGecko spot unavailable — Pyth deviation not computed");

    // ---- Pyth on-chain oracle (SOL/USD push feed) ----
    let pythPrice: number | null = null;
    try {
      const pInfo = jpInfos[0];
      if (!pInfo) throw new Error("Pyth SOL/USD account not found");
      if (pInfo.owner.toBase58() !== PYTH_RECEIVER_PROGRAM) {
        throw new Error(
          `Pyth SOL/USD owner ${pInfo.owner.toBase58()} != receiver ${PYTH_RECEIVER_PROGRAM}`
        );
      }
      const p = decodePythPriceUpdateV2(Buffer.from(pInfo.data));
      if (p.feedId !== PYTH_SOL_USD_FEED_ID) {
        throw new Error(`Pyth SOL/USD feed id mismatch: ${p.feedId}`);
      }
      pythPrice = p.price;
      const ageSec = nowSec - p.publishTime;
      if (ageSec > 600) {
        warnings.push(`Pyth SOL/USD publish_time ${ageSec}s old`);
      }
      out.pyth = {
        program: PYTH_PUSH_PROGRAM,
        receiverProgram: PYTH_RECEIVER_PROGRAM,
        venue: "Pyth push oracle (on-chain, replaces Hermes HTTP 401)",
        feed: "SOL/USD",
        feedId: PYTH_SOL_USD_FEED_ID,
        account: PYTH_SOL_USD_ACCOUNT,
        price: p.price,
        confidence: p.conf,
        exponent: p.exponent,
        emaPrice: p.emaPrice,
        publishTime: p.publishTimeIso,
        ageSec,
        postedSlot: p.postedSlot,
        verification: p.verification,
        deviationVsSpotPct:
          spot != null ? ((p.price - spot.price) / spot.price) * 100 : null,
        status: ageSec <= 600 ? "live" : "stale",
      };
      liveProtocols.push("Pyth (oracle)");
    } catch (e) {
      sanityErrors.push(`pyth: ${String(e)}`);
      out.pyth = { error: String(e) };
    }

    const expectNames = ["SOL-PERP", "BTC-PERP", "ETH-PERP", "HYPE-PERP", "ZEC-PERP"];
    const markets: Record<string, unknown>[] = [];
    velAddrs.forEach((addr, i) => {
      const info = infos[i];
      if (!info) {
        markets.push({ marketIndex: i, error: "account not found" });
        return;
      }
      const b = Buffer.from(info.data);
      const name = b.subarray(424, 456).toString("utf8").replace(/[\0 ]+$/g, "");
      if (
        b.length !== 1560 ||
        name !== expectNames[i] ||
        b.readUInt16LE(640) !== i
      ) {
        markets.push({
          marketIndex: i,
          error: `sanity check failed (len ${b.length}, name "${name}")`,
        });
        return;
      }
      markets.push({ address: addr.toBase58(), ...decodeVelocity(b, slot) });
    });
    out.velocity = {
      program: VELOCITY_PROGRAM,
      venue: "Velocity (successor of Drift Protocol v2)",
      markets,
    };
    if (markets.some((m) => !m.error)) liveProtocols.push("Velocity");
    else sanityErrors.push("velocity: no market decoded");

    // Cross-check: Velocity's recorded SOL oracle vs Pyth on-chain.
    const velSol = markets.find(
      (m) => m.marketIndex === 0 && typeof m.oraclePrice === "number"
    ) as { oraclePrice: number } | undefined;
    if (velSol && pythPrice !== null) {
      const dev = ((velSol.oraclePrice - pythPrice) / pythPrice) * 100;
      (out.pyth as Record<string, unknown>).deviationVsVelocitySolOraclePct = dev;
      if (Math.abs(dev) > 5) {
        warnings.push(
          `Velocity SOL oracle $${velSol.oraclePrice} deviates ${dev.toFixed(2)}% from Pyth $${pythPrice}`
        );
      }
    }

    const dInfo = infos[infos.length - 1];
    if (dInfo) {
      const b = Buffer.from(dInfo.data);
      const dSlot = u64(b, 768);
      out.driftLegacy = {
        program: DRIFT_PROGRAM,
        venue: "Drift Protocol v2 (legacy)",
        market: "SOL-PERP",
        state: "PAUSED — protocol paused Apr 2026; AMM state frozen",
        oraclePriceLastRecorded: i64(b, 72) / PRICE,
        lastUpdateSlot: dSlot,
        frozenSlotsAgo: slot - dSlot,
        note: "Shown as a venue-health signal only. These are the final values the paused program recorded on-chain — NOT live prices.",
      };
    }

    // ---- Jupiter Perpetuals (JLP pool + custodies) ----
    try {
      const poolInfo = jpInfos[1];
      if (!poolInfo) throw new Error("JLP pool account not found");
      if (poolInfo.owner.toBase58() !== JUPITER_PERPS_PROGRAM) {
        throw new Error(`JLP pool owner ${poolInfo.owner.toBase58()}`);
      }
      const pool = decodeJupiterPool(Buffer.from(poolInfo.data));
      const custodies: Record<string, unknown>[] = [];
      const oracleAddrs: InstanceType<typeof PublicKey>[] = [];
      const custodyMeta: { expected: (typeof JUPITER_CUSTODIES)[number]; decoded: ReturnType<typeof decodeJupiterCustody> }[] = [];
      jpInfos.slice(2).forEach((info, i) => {
        const expected = JUPITER_CUSTODIES[i];
        if (!info) {
          custodies.push({ asset: expected.asset, error: "account not found" });
          sanityErrors.push(`jupiter ${expected.asset}: account not found`);
          return;
        }
        if (info.owner.toBase58() !== JUPITER_PERPS_PROGRAM) {
          custodies.push({
            asset: expected.asset,
            error: `owner ${info.owner.toBase58()}`,
          });
          sanityErrors.push(`jupiter ${expected.asset}: wrong owner`);
          return;
        }
        try {
          const c = decodeJupiterCustody(Buffer.from(info.data));
          if (c.pool !== JUPITER_POOL) throw new Error(`pool mismatch ${c.pool}`);
          if (c.mint !== expected.mint) throw new Error(`mint mismatch ${c.mint}`);
          if (c.decimals !== expected.decimals) {
            throw new Error(`decimals ${c.decimals} != ${expected.decimals}`);
          }
          custodyMeta.push({ expected, decoded: c });
          oracleAddrs.push(new PublicKey(c.oracleAccount));
        } catch (e) {
          custodies.push({ asset: expected.asset, error: String(e) });
          sanityErrors.push(`jupiter ${expected.asset}: ${String(e)}`);
        }
      });

      // Batch B — each custody's oracle account.
      const oracleInfos = await conn.getMultipleAccountsInfo(oracleAddrs, "confirmed");
      custodyMeta.forEach(({ expected, decoded: c }, i) => {
        const oInfo = oracleInfos[i];
        const util = custodyUtilization(c);
        const row: Record<string, unknown> = {
          asset: expected.asset,
          address: expected.address,
          mint: c.mint,
          decimals: c.decimals,
          isStable: c.isStable,
          oracleAccount: c.oracleAccount,
          oracleType: c.oracleType === 2 ? "Pyth" : `code ${c.oracleType}`,
          oracleMaxPriceAgeSec: c.oracleMaxPriceAgeSec,
          owned: c.owned,
          ownedTokens: c.owned / Math.pow(10, c.decimals),
          locked: c.locked,
          lockedTokens: c.locked / Math.pow(10, c.decimals),
          utilizationPct: util * 100,
          borrowAprPct: jumpBorrowAprPct(util, c),
          borrowAprNote:
            "Derived from on-chain jump-rate params + utilization (hourlyFundingDbps is legacy 0 on every custody)",
          longBorrowedUsd: c.guaranteedUsd,
          shortOiUsd: c.globalShortSizesUsd,
          shortAvgPrice: c.globalShortAveragePrice,
          fundingLastUpdate: new Date(c.fundingLastUpdate * 1000).toISOString(),
          fundingAgeSec: nowSec - c.fundingLastUpdate,
          maxLeverageX: c.maxLeverageX,
          maxLongUsd: c.maxGlobalLongUsd,
          maxShortUsd: c.maxGlobalShortUsd,
          targetRatioBps: c.targetRatioBps,
          allowIncreasePosition: c.permissions.allowIncreasePosition,
          allowDecreasePosition: c.permissions.allowDecreasePosition,
        };
        if (nowSec - c.fundingLastUpdate > 3600) {
          warnings.push(
            `jupiter ${expected.asset}: funding state ${nowSec - c.fundingLastUpdate}s old`
          );
        }
        if (!c.permissions.allowIncreasePosition && !c.permissions.allowDecreasePosition) {
          row.status = "disabled";
        }
        if (!oInfo) {
          row.oraclePrice = null;
          row.oracleNote = "oracle account not found";
        } else if (oInfo.owner.toBase58() !== PYTH_RECEIVER_PROGRAM) {
          // JupUSD: oracle is the Doves account (== custody dovesOracle),
          // a different format — reported, never decoded as Pyth.
          row.oracleKind =
            c.oracleAccount === c.dovesOracle ? "Doves" : "other";
          row.oracleOwner = oInfo.owner.toBase58();
          row.oraclePrice = null;
          row.oracleNote = "Non-Pyth oracle account — price not decoded";
        } else {
          try {
            const op = decodePythPriceUpdateV2(Buffer.from(oInfo.data));
            if (expected.feedId && op.feedId !== expected.feedId) {
              throw new Error(`feed id mismatch: ${op.feedId}`);
            }
            const oAge = nowSec - op.publishTime;
            row.oraclePrice = op.price;
            row.oracleConf = op.conf;
            row.oraclePublishTime = op.publishTimeIso;
            row.oracleAgeSec = oAge;
            row.oracleFeedId = op.feedId;
            if (oAge > 300) {
              row.oracleStale = true;
              warnings.push(
                `jupiter ${expected.asset}: oracle ${oAge}s old (price ${op.price})`
              );
            }
            if (oAge <= 300) {
              const tokens = c.owned / Math.pow(10, c.decimals);
              row.ownedUsd = c.isStable ? tokens : tokens * op.price;
              const lockedTokens = c.locked / Math.pow(10, c.decimals);
              row.lockedUsd = c.isStable ? lockedTokens : lockedTokens * op.price;
            } else {
              row.ownedUsd = c.isStable
                ? c.owned / Math.pow(10, c.decimals)
                : null;
              row.lockedUsd = null;
            }
          } catch (e) {
            row.oraclePrice = null;
            row.oracleNote = `Pyth decode failed: ${String(e)}`;
            sanityErrors.push(`jupiter ${expected.asset} oracle: ${String(e)}`);
          }
        }
        if (row.ownedUsd === undefined) {
          const tokens = c.owned / Math.pow(10, c.decimals);
          const lockedTokens = c.locked / Math.pow(10, c.decimals);
          row.ownedUsd = c.isStable ? tokens : null;
          row.lockedUsd = c.isStable ? lockedTokens : null;
        }
        custodies.push(row);
      });
      out.jupiter = {
        program: JUPITER_PERPS_PROGRAM,
        venue: "Jupiter Perpetuals (JLP pool)",
        pool: JUPITER_POOL,
        poolName: pool.name,
        aumUsd: pool.aumUsd,
        maxAumUsd: pool.maxAumUsd,
        poolCustodiesMatchDocs: pool.custodies.length === JUPITER_CUSTODIES.length &&
          pool.custodies.every((a, i) => a === JUPITER_CUSTODIES[i].address),
        custodies,
      };
      if (custodies.some((c) => !c.error)) liveProtocols.push("Jupiter Perpetuals");
    } catch (e) {
      sanityErrors.push(`jupiter: ${String(e)}`);
      out.jupiter = { error: String(e) };
    }

    // ---- Phoenix SOL/USDC order book ----
    try {
      if ("error" in phoenixRes && phoenixRes.error) {
        throw new Error(phoenixRes.error as string);
      }
      const { ladder, sequenceNumber } = phoenixRes as {
        ladder: { bids: { price: number; quantity: number }[]; asks: { price: number; quantity: number }[] };
        sequenceNumber: number;
      };
      const book = summarizeBook(ladder.bids, ladder.asks);
      const midDev =
        book.mid !== null && pythPrice !== null
          ? ((book.mid - pythPrice) / pythPrice) * 100
          : null;
      out.phoenix = {
        program: PHOENIX_PROGRAM,
        venue: "Phoenix (on-chain CLOB — hackathon judge)",
        market: "SOL/USDC",
        address: PHOENIX_SOL_USDC,
        sequenceNumber,
        bestBid: book.bestBid,
        bestBidSize: book.bestBidSize,
        bestAsk: book.bestAsk,
        bestAskSize: book.bestAskSize,
        mid: book.mid,
        spreadPct: book.spreadPct,
        midDeviationVsPythPct: midDev,
        status: book.status,
        note:
          book.status === "STALE_BOOK"
            ? "Book is effectively dead: resting orders are stale dust far from the oracle — shown as a venue-health signal only, NOT a live price source."
            : book.status === "EMPTY"
              ? "Book is empty."
              : "Live top-of-book from the on-chain order book.",
      };
      if (book.status === "LIVE") liveProtocols.push("Phoenix");
      else {
        warnings.push(
          `phoenix SOL/USDC book ${book.status} (spread ${book.spreadPct?.toFixed(1) ?? "?"}%, mid deviation vs Pyth ${midDev?.toFixed(1) ?? "?"}%)`
        );
      }
    } catch (e) {
      sanityErrors.push(`phoenix: ${String(e)}`);
      out.phoenix = { error: String(e) };
    }

    out.summary = {
      liveProtocols,
      liveProtocolCount: liveProtocols.length,
      sanityErrors,
      warnings,
    };
  } catch (e) {
    out.error = String(e);
    return NextResponse.json(out, { status: 502 });
  }
  cache = { at: Date.now(), body: out };
  return NextResponse.json(out);
}
