// Solana Actions (Blink): liquidation-alert subscription, devnet only.
// GET  -> ActionGetResponse metadata card.
// POST -> builds the unsigned Memo transaction for the wallet to sign.
//        No funds move; the memo IS the subscription (read back via /status).
import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import {
  alertActionMetadata,
  buildAlertTransaction,
  isValidPubkey,
  parseThreshold,
} from "@/lib/alerts";
import { withDevnetRpc } from "@/lib/devnet-rpc";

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

export async function GET(): Promise<NextResponse> {
  return actionJson(alertActionMetadata());
}

export async function POST(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const wallet = url.searchParams.get("wallet");
  const thresholdRaw = url.searchParams.get("threshold");

  if (!wallet || !isValidPubkey(wallet)) {
    return actionError("Enter a valid Solana wallet address to watch.");
  }
  const threshold = parseThreshold(thresholdRaw);
  if (threshold === null) {
    return actionError(
      `Threshold must be one of 100000, 250000, 500000, 1000000 (USD).`
    );
  }

  let account: string;
  try {
    const body = (await req.json()) as { account?: unknown };
    if (typeof body.account !== "string" || !isValidPubkey(body.account)) {
      return actionError("Connect a wallet first — a valid account is required.");
    }
    account = body.account;
  } catch {
    return actionError("POST body must be JSON with an `account` field.");
  }

  let blockhash: string;
  try {
    ({ blockhash } = await withDevnetRpc((url) =>
      new Connection(url, "confirmed").getLatestBlockhash("confirmed")
    ));
  } catch (e) {
    console.error("[actions/alert] devnet blockhash failed", e);
    return actionError("Devnet RPC is unreachable right now. Try again in a moment.", 500);
  }

  const tx = buildAlertTransaction({ account, wallet, threshold, blockhash });
  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const base64 = Buffer.from(serialized).toString("base64");

  return actionJson({
    type: "transaction",
    transaction: base64,
    message:
      `Ready to record (devnet): watching ${wallet.slice(0, 4)}…${wallet.slice(-4)} ` +
      `at a $${threshold.toLocaleString("en-US")} 24h-liquidation threshold. ` +
      `Sign the Memo transaction to record it; no funds move and no push/email delivery is provided.`,
    links: {
      next: {
        type: "post",
        href: `/api/actions/alert/status?address=${account}`,
      },
    },
  });
}
