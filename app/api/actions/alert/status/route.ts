// Solana Actions (Blink): read back an alert subscription Memo.
// GET  ?address=<pubkey>[&cluster=devnet][&signature=<sig>]
// POST {account, signature?}    -> same card, used as the `links.next`
//                                  step after the wallet signs the Memo.
//
// Cluster: mainnet-beta RPC by default, devnet RPC with ?cluster=devnet
// (lib/clusters.ts). When a subscription Memo is found, the card carries
// clickable Solscan + Solana Explorer links for that signature. Invalid
// cluster/address/signature input is a clean 400 — never a 500.
import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import {
  ACTION_HEADERS,
  alertStatusMetadata,
  findAlertSubscription,
  isValidPubkey,
  type AlertCluster,
} from "@/lib/alerts";
import { isValidSolanaSignature } from "@/lib/address";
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

async function statusCard(
  address: string,
  cluster: AlertCluster,
  signature?: string
): Promise<NextResponse> {
  if (!isValidPubkey(address)) {
    return actionError("Enter a valid Solana wallet address.");
  }
  if (signature !== undefined && !isValidSolanaSignature(signature)) {
    return actionError("signature is not a valid Solana transaction signature.");
  }
  try {
    // Public RPC egress from serverless hosts is intermittent: try the
    // configured endpoint (if any), the official endpoint, and keyless
    // public fallbacks for THIS cluster before giving up.
    const sub = await withClusterRpc(cluster, (url) =>
      findAlertSubscription(
        new Connection(url, "confirmed"),
        address,
        cluster,
        25,
        signature
      )
    );
    return actionJson(alertStatusMetadata(sub, address, cluster));
  } catch (e) {
    console.error(`[actions/alert/status] ${cluster} read failed`, e);
    return actionError(
      `${clusterLabel(cluster)} RPC is unreachable right now. Try again in a moment.`,
      502
    );
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  const params = new URL(req.url).searchParams;
  const cluster = parseCluster(params.get("cluster"));
  if (!cluster) return actionError(INVALID_CLUSTER_MESSAGE);
  const address = params.get("address") ?? "";
  const signature = params.get("signature") ?? undefined;
  return statusCard(address, cluster, signature);
}

export async function POST(req: Request): Promise<NextResponse> {
  const params = new URL(req.url).searchParams;
  const cluster = parseCluster(params.get("cluster"));
  if (!cluster) return actionError(INVALID_CLUSTER_MESSAGE);
  const address = params.get("address") ?? "";
  let body: { account?: unknown; signature?: unknown } | null = null;
  try {
    body = (await req.json()) as { account?: unknown; signature?: unknown };
  } catch {
    body = null;
  }
  const account =
    address ||
    (body && typeof body.account === "string" ? body.account : "");
  if (!account) {
    return actionError(
      "Enter a valid Solana wallet address (POST body `account` or ?address=)."
    );
  }
  const signature =
    params.get("signature") ??
    (body && typeof body.signature === "string" ? body.signature : undefined);
  return statusCard(account, cluster, signature);
}
