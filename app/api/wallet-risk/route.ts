import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ---------------------------------------------------------------------------
// Wallet position-risk check — READ-ONLY. No wallet connection, no signing,
// no transaction, no funds: the caller pastes any Solana address and this
// route reads that wallet's Drift / Velocity User accounts from the public
// mainnet RPC and scores each open perp position.
//
//   GET /api/wallet-risk?address=<base58>   (canonical parameter)
//   GET /api/wallet-risk?wallet=<base58>    (accepted alias)
//
// Missing/invalid address on either spelling is a clean 400 JSON error,
// never a 500: ?address=invalid and ?wallet=invalid both answer
// { error: "address is not a valid Solana address …" } with status 400.

// Per wallet, sub-accounts 0-2 are checked on both programs (one
// getMultipleAccountsInfo round-trip, 12 accounts total):
//   Velocity (live):  User accounts decoded with the Velocity IDL layout
//                     (lib/user.ts), marks + max leverage from the live
//                     PerpMarket oracle (lib/velocity.ts).
//   Drift (legacy):   User accounts decoded with the Drift IDL layout.
//                     The protocol paused Apr 2026 and its AMM state is
//                     frozen — positions are shown with entry + size only,
//                     at the last recorded (frozen) price, and get NO risk
//                     score. Never presented as live risk.
//
// Risk numbers come from lib/user.ts positionFacts: entry =
// |quoteEntry| / |base|, unrealised PnL vs the oracle mark, closest-case
// liquidation at the market's maximum leverage, and the survival
// leverage L* (the highest isolated leverage the position could have
// carried without liquidating). See lib/user.ts for the model + labels.
// An address with no User account on either program returns 200 with
// positions: [] — that is a real answer, not an error.
// ---------------------------------------------------------------------------

import { decodeVelocity, i64, PRICE, base58 } from "@/lib/velocity";
import {
  decodeDriftUser,
  decodeVelocityUser,
  positionFacts,
  type PositionFacts,
} from "@/lib/user";
import { withTimeout } from "@/lib/timeout";
import { isValidSolanaAddress } from "@/lib/address";

const RPC = "https://api.mainnet-beta.solana.com";
const VELOCITY_PROGRAM = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
const DRIFT_PROGRAM = "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH";
const SUBACCOUNTS = [0, 1, 2];
const VEL_MARKETS = [0, 1, 2, 3, 4];

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  // Canonical parameter is address=; wallet= is an accepted alias so a
  // hand-typed ?wallet=invalid gets the same clean 400, not a surprise.
  const address = params.get("address") || params.get("wallet") || "";
  if (!isValidSolanaAddress(address)) {
    return NextResponse.json(
      {
        error:
          "address is not a valid Solana address (base58, 32 bytes) — pass ?address=<base58>",
      },
      { status: 400 }
    );
  }
  const { Connection, PublicKey } = await import("@solana/web3.js");
  const authority = new PublicKey(address);

  try {
    const conn = new Connection(RPC, "confirmed");
    const velProg = new PublicKey(VELOCITY_PROGRAM);
    const driftProg = new PublicKey(DRIFT_PROGRAM);
    const userPda = (
      prog: InstanceType<typeof PublicKey>,
      sub: number
    ) => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(sub);
      return PublicKey.findProgramAddressSync(
        [Buffer.from("user"), authority.toBuffer(), b],
        prog
      )[0];
    };
    const marketPda = (
      prog: InstanceType<typeof PublicKey>,
      index: number
    ) => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(index);
      return PublicKey.findProgramAddressSync(
        [Buffer.from("perp_market"), b],
        prog
      )[0];
    };

    const velUserAddrs = SUBACCOUNTS.map((s) => userPda(velProg, s));
    const driftUserAddrs = SUBACCOUNTS.map((s) => userPda(driftProg, s));
    const velMarketAddrs = VEL_MARKETS.map((i) => marketPda(velProg, i));
    const driftMarketAddr = marketPda(driftProg, 0);
    const all = [
      ...velUserAddrs,
      ...driftUserAddrs,
      ...velMarketAddrs,
      driftMarketAddr,
    ];
    const slot = await withTimeout(conn.getSlot("confirmed"), 8000, "Solana slot read");
    const infos = await withTimeout(
      conn.getMultipleAccountsInfo(all, "confirmed"),
      10000,
      "Solana account read"
    );

    // Live Velocity markets: oracle price + max leverage per market.
    const velMarkets: {
      name: string;
      oraclePrice: number;
      maxLeverage: number | null;
    }[] = [];
    VEL_MARKETS.forEach((i, k) => {
      const info = infos[6 + k];
      if (!info) {
        velMarkets.push({ name: `market ${i}`, oraclePrice: NaN, maxLeverage: null });
        return;
      }
      const m = decodeVelocity(Buffer.from(info.data), slot);
      velMarkets.push({
        name: m.name,
        oraclePrice: m.oraclePrice,
        maxLeverage: m.maxLeverage,
      });
    });
    // Frozen Drift SOL-PERP mark (last recorded price, Apr 2026).
    const driftInfo = infos[infos.length - 1];
    const driftFrozenPrice = driftInfo
      ? i64(Buffer.from(driftInfo.data), 72) / PRICE
      : NaN;

    const positions: (PositionFacts & {
      venue: "velocity" | "drift";
      market: string;
      subAccountId: number;
      userAccount: string;
      live: boolean;
    })[] = [];
    const accounts: Record<string, unknown>[] = [];
    let skipped = 0;

    const scanUsers = (
      venue: "velocity" | "drift",
      addrs: InstanceType<typeof PublicKey>[],
      base: number
    ) => {
      addrs.forEach((addr, k) => {
        const info = infos[base + k];
        const entry: Record<string, unknown> = {
          venue,
          subAccountId: SUBACCOUNTS[k],
          address: addr.toBase58(),
          found: !!info,
        };
        if (!info) {
          accounts.push(entry);
          return;
        }
        try {
          const u =
            venue === "velocity"
              ? decodeVelocityUser(Buffer.from(info.data), base58)
              : decodeDriftUser(Buffer.from(info.data), base58);
          entry.positions = u.positions.length;
          entry.authorityMatches = u.authority === address;
          if (!entry.authorityMatches) {
            entry.error =
              "decoded authority does not match the queried address — not trusted";
            accounts.push(entry);
            return;
          }
          for (const p of u.positions) {
            if (venue === "velocity") {
              const m = velMarkets[p.marketIndex];
              if (!m || !isFinite(m.oraclePrice)) {
                skipped++;
                continue;
              }
              positions.push({
                ...positionFacts(p, m.oraclePrice, m.maxLeverage),
                venue,
                market: m.name,
                subAccountId: SUBACCOUNTS[k],
                userAccount: addr.toBase58(),
                live: true,
              });
            } else {
              // Only Drift SOL-PERP (market 0) has a frozen reference price
              // in this route. Never label or value another market as SOL.
              if (p.marketIndex !== 0 || !isFinite(driftFrozenPrice)) {
                skipped++;
                continue;
              }
              const facts = positionFacts(p, driftFrozenPrice, null);
              positions.push({
                ...facts,
                // Frozen venue: entry/size at the last recorded price
                // only — never a live risk score or liquidation price.
                riskScore: null,
                riskBand: "FROZEN",
                liqPrice: null,
                liqDistancePct: null,
                survivalLeverage: null,
                venue,
                market: "SOL-PERP (frozen)",
                subAccountId: SUBACCOUNTS[k],
                userAccount: addr.toBase58(),
                live: false,
              });
            }
          }
        } catch (e) {
          entry.error = String(e);
        }
        accounts.push(entry);
      });
    };
    scanUsers("velocity", velUserAddrs, 0);
    scanUsers("drift", driftUserAddrs, 3);

    const live = positions.filter((p) => p.live);
    const scored = live.filter((p) => p.riskScore != null);
    const worst = scored.length
      ? Math.max(...scored.map((p) => p.riskScore as number))
      : null;
    const totalNotional = positions.reduce((s, p) => s + p.notionalUsd, 0);
    const liveNotional = live.reduce((s, p) => s + p.notionalUsd, 0);
    const frozenNotional = totalNotional - liveNotional;
    const netPnl = live.reduce((s, p) => s + (p.pnlUsd ?? 0), 0);

    return NextResponse.json({
      address,
      fetchedAt: new Date().toISOString(),
      slot,
      source:
        "Solana public mainnet RPC — Drift + Velocity User accounts, decoded from raw bytes (deployed-program IDL layouts)",
      model:
        "Per-position isolated-margin model at the market's maximum leverage (closest-case liquidation) + survival leverage L*. Cross-margin collateral is NOT valued — see lib/user.ts. Drift positions are frozen Apr 2026 and carry no risk score.",
      accounts,
      positions,
      skippedUnknownMarket: skipped,
      summary: {
        accountsFound: accounts.filter((a) => a.found).length,
        totalPositions: positions.length,
        livePositions: live.length,
        frozenPositions: positions.length - live.length,
        totalNotionalUsd: totalNotional,
        liveNotionalUsd: liveNotional,
        frozenNotionalUsd: frozenNotional,
        netLivePnlUsd: netPnl,
        worstRiskScore: worst,
        worstBand:
          worst == null
            ? "UNKNOWN"
            : worst >= 75
              ? "CRITICAL"
              : worst >= 50
                ? "HIGH"
                : worst >= 25
                  ? "ELEVATED"
                  : "OK",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
