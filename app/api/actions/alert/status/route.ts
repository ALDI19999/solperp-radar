// Solana Actions (Blink): read back an alert subscription from devnet.
// GET  ?address=<pubkey>        -> status card (found / honestly not found).
// POST {account, signature?}    -> same card, used as the `links.next` step
//                                  after the wallet signs the Memo transaction.
import { NextResponse } from "next/server";
import { Connection, clusterApiUrl } from "@solana/web3.js";
import {
  alertStatusMetadata,
  findAlertSubscription,
  isValidPubkey,
} from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "devnet",
};

function actionJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ACTION_HEADERS });
}

function actionError(message: string, status = 400): NextResponse {
  return actionJson({ error: message }, status);
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

async function statusCard(address: string): Promise<NextResponse> {
  if (!isValidPubkey(address)) {
    return actionError("Enter a valid Solana wallet address.");
  }
  try {
    const sub = await readSubscription(address);
    return actionJson(alertStatusMetadata(sub, address));
  } catch (e) {
    console.error("[actions/alert/status] devnet read failed", e);
    return actionError("Devnet RPC is unreachable right now. Try again in a moment.", 500);
  }
}

// api.devnet.solana.com refused every status read from Vercel on 8 Dec 2026
// (HTTP 500 x3, while the same RPC answers getHealth from elsewhere), so a
// second public devnet RPC is tried before giving up. No key needed either
// way; the fallback only runs when the primary throws. The primary is
// overridable via DEVNET_RPC_URL — set a keyed Helius/Alchemy devnet URL in
// Vercel env vars if the public endpoints keep refusing Vercel egress.
const FALLBACK_DEVNET_RPC = "https://rpc.ankr.com/solana_devnet";

async function readSubscription(address: string) {
  const primary = process.env.DEVNET_RPC_URL || clusterApiUrl("devnet");
  const urls = [primary, FALLBACK_DEVNET_RPC];
  let lastErr: unknown = null;
  for (const url of urls) {
    try {
      const conn = new Connection(url, "confirmed");
      return await findAlertSubscription(conn, address);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function GET(req: Request): Promise<NextResponse> {
  const address = new URL(req.url).searchParams.get("address") ?? "";
  return statusCard(address);
}

export async function POST(req: Request): Promise<NextResponse> {
  const address =
    new URL(req.url).searchParams.get("address") ?? "";
  if (address) return statusCard(address);
  try {
    const body = (await req.json()) as { account?: unknown };
    if (typeof body.account === "string") return statusCard(body.account);
  } catch {
    // fall through to the error below
  }
  return actionError("POST body must be JSON with an `account` field.");
}
