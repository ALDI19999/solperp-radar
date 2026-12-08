// Solana Actions (Blink): liquidation-alert subscription.
// GET  -> ActionGetResponse metadata card.
// POST -> builds the unsigned SPL Memo transaction for the wallet to sign.
//        0 SOL transferred; the memo IS the subscription (read back via
//        /api/actions/alert/status).
//
// Cluster parameter (lib/clusters.ts): mainnet-beta is the default;
// ?cluster=devnet is the free test mode. It rides in the Action href, so
// the cluster the user picked is the cluster whose RPC supplies the
// blockhash. Invalid cluster/wallet/threshold/account input is a clean
// 400 JSON error — never a 500.
import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import {
  ACTION_HEADERS,
  MAINNET_MEMO_DISCLOSURE,
  THRESHOLD_ERROR_MESSAGE,
  alertActionMetadata,
  buildAlertTransaction,
  isValidPubkey,
  parseThreshold,
} from "@/lib/alerts";
import {
  INVALID_CLUSTER_MESSAGE,
  clusterLabel,
  parseCluster,
} from "@/lib/clusters";
import { withClusterRpc } from "@/lib/devnet-rpc";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function actionJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ACTION_HEADERS });
}

function actionError(message: string, status = 400): NextResponse {
  return actionJson({ error: message }, status);
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: Request): Promise<NextResponse> {
  const params = new URL(req.url).searchParams;
  const cluster = parseCluster(params.get("cluster"));
  if (!cluster) return actionError(INVALID_CLUSTER_MESSAGE);
  // A shared handoff link may carry wallet/threshold into the unfurl GET;
  // validate what was supplied instead of silently ignoring bad input.
  const wallet = params.get("wallet");
  if (wallet !== null && !isValidPubkey(wallet)) {
    return actionError("Enter a valid Solana wallet address to watch.");
  }
  const thresholdRaw = params.get("threshold");
  if (thresholdRaw !== null && parseThreshold(thresholdRaw) === null) {
    return actionError(THRESHOLD_ERROR_MESSAGE);
  }
  return actionJson(alertActionMetadata(cluster));
}

export async function POST(req: Request): Promise<NextResponse> {
  const params = new URL(req.url).searchParams;
  const cluster = parseCluster(params.get("cluster"));
  if (!cluster) return actionError(INVALID_CLUSTER_MESSAGE);
  const wallet = params.get("wallet");
  const thresholdRaw = params.get("threshold");

  if (!wallet || !isValidPubkey(wallet)) {
    return actionError("Enter a valid Solana wallet address to watch.");
  }
  const threshold = parseThreshold(thresholdRaw);
  if (threshold === null) {
    return actionError(THRESHOLD_ERROR_MESSAGE);
  }

  let account: string;
  try {
    const body = (await req.json()) as { account?: unknown } | null;
    if (
      !body ||
      typeof body !== "object" ||
      typeof body.account !== "string" ||
      !isValidPubkey(body.account)
    ) {
      return actionError("Connect a wallet first — a valid account is required.");
    }
    account = body.account;
  } catch {
    return actionError("POST body must be JSON with an `account` field.");
  }

  let blockhash: string;
  try {
    ({ blockhash } = await withClusterRpc(cluster, (url) =>
      new Connection(url, "confirmed").getLatestBlockhash("confirmed")
    ));
  } catch (e) {
    console.error(`[actions/alert] ${cluster} blockhash failed`, e);
    return actionError(
      `${clusterLabel(cluster)} RPC is unreachable right now. Try again in a moment.`,
      502
    );
  }

  const tx = buildAlertTransaction({ account, wallet, threshold, blockhash });
  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const base64 = Buffer.from(serialized).toString("base64");

  return actionJson({
    type: "transaction",
    transaction: base64,
    message:
      `Ready to record (${clusterLabel(cluster)}): watching ${wallet.slice(0, 4)}…${wallet.slice(-4)} ` +
      `at a $${threshold.toLocaleString("en-US")} 24h-liquidation threshold. ` +
      `${MAINNET_MEMO_DISCLOSURE} Sign the Memo transaction to record it.`,
    links: {
      next: {
        type: "post",
        href: `/api/actions/alert/status?cluster=${cluster}&address=${account}`,
      },
    },
  });
}
