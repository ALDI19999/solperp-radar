import type { Metadata } from "next";
import { Connection } from "@solana/web3.js";
import {
  ALERT_THRESHOLDS,
  MAINNET_MEMO_DISCLOSURE,
  THRESHOLD_ERROR_MESSAGE,
  findAlertSubscription,
  formatUsd,
  isValidPubkey,
  parseThreshold,
  type AlertSubscription,
} from "@/lib/alerts";
import { isValidSolanaSignature } from "@/lib/address";
import {
  INVALID_CLUSTER_MESSAGE,
  clusterLabel,
  explorerTxUrl,
  otherCluster,
  parseCluster,
  solscanTxUrl,
  type AlertCluster,
} from "@/lib/clusters";
import { withClusterRpc } from "@/lib/devnet-rpc";
import SignMemoButton from "./SignMemoButton";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SolPerp Radar — Liquidation Alert Subscription (Blink)",
  description:
    "Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL network fee, no push/email delivery; Devnet free test mode available. Subscribe on-chain to liquidation alerts for a wallet you watch.",
  openGraph: {
    title: "SolPerp Radar — Liquidation Alert Subscription",
    description:
      "Mainnet Memo record only — 0 SOL transferred, ~0.000005 SOL network fee, no push/email delivery; Devnet free test mode available.",
    url: "https://solperp-radar.vercel.app/alert",
    images: [
      {
        url: "https://solperp-radar.vercel.app/alert-icon.png",
        width: 512,
        height: 512,
        alt: "SolPerp Radar",
      },
    ],
  },
};

const linkStyle = { color: "#4ade80" } as const;

export default async function AlertPage({
  searchParams,
}: {
  searchParams: Promise<{
    wallet?: string;
    threshold?: string;
    cluster?: string;
    address?: string;
    signature?: string;
  }>;
}) {
  const sp = await searchParams;
  const errors: string[] = [];

  const cluster: AlertCluster = parseCluster(sp.cluster) ?? "mainnet-beta";
  if (sp.cluster !== undefined && parseCluster(sp.cluster) === null) {
    errors.push(
      `Invalid cluster "${sp.cluster}": ${INVALID_CLUSTER_MESSAGE} Showing mainnet-beta.`
    );
  }

  let wallet: string | null = null;
  if (sp.wallet !== undefined) {
    if (sp.wallet.trim() === "") {
      errors.push(
        "The wallet parameter is empty — add ?wallet=<Solana address> for the wallet you want to watch."
      );
    } else if (!isValidPubkey(sp.wallet.trim())) {
      errors.push(
        `"${sp.wallet}" is not a valid Solana wallet address (base58, 32–44 characters). No subscription was prepared for it.`
      );
    } else {
      wallet = sp.wallet.trim();
    }
  }

  let threshold: number | null = null;
  if (sp.threshold !== undefined) {
    if (sp.threshold.trim() === "") {
      errors.push(
        `The threshold parameter is empty. ${THRESHOLD_ERROR_MESSAGE}`
      );
    } else {
      threshold = parseThreshold(sp.threshold);
      if (threshold === null) {
        errors.push(
          `Invalid threshold "${sp.threshold}". ${THRESHOLD_ERROR_MESSAGE}`
        );
      }
    }
  }

  // Optional status read-back: ?address=<signer>[&signature=<sig>] reads
  // that wallet's newest subscription Memo from the selected cluster's
  // RPC and shows clickable explorer links when a signature is found.
  let statusAddress: string | null = null;
  let subscription: AlertSubscription | null = null;
  let statusChecked = false;
  let statusError: string | null = null;
  if (sp.address !== undefined) {
    if (sp.address.trim() === "") {
      errors.push(
        "The address parameter is empty — enter the signer wallet whose subscription you want to check."
      );
    } else if (!isValidPubkey(sp.address.trim())) {
      errors.push(
        `"${sp.address}" is not a valid Solana wallet address (base58, 32–44 characters). No status check was run.`
      );
    } else {
      statusAddress = sp.address.trim();
    }
  }
  let signatureHint: string | undefined;
  if (sp.signature !== undefined) {
    if (isValidSolanaSignature(sp.signature.trim())) {
      signatureHint = sp.signature.trim();
    } else {
      errors.push(
        `"${sp.signature}" is not a valid Solana transaction signature. It was ignored.`
      );
    }
  }
  if (statusAddress) {
    statusChecked = true;
    try {
      subscription = await withClusterRpc(
        cluster,
        (url) =>
          findAlertSubscription(
            new Connection(url, "confirmed"),
            statusAddress as string,
            cluster,
            25,
            signatureHint
          ),
        undefined,
        5_000
      );
    } catch {
      statusError = `${clusterLabel(cluster)} RPC is unreachable right now — the subscription could not be checked. Try again in a moment.`;
    }
  }

  const alt = otherCluster(cluster);
  const modeParams = new URLSearchParams();
  if (wallet) modeParams.set("wallet", wallet);
  if (threshold) modeParams.set("threshold", String(threshold));
  const altParams = new URLSearchParams(modeParams);
  altParams.set("cluster", alt);
  const actionUrl =
    `https://solperp-radar.vercel.app/api/actions/alert?cluster=${cluster}` +
    (wallet ? `&wallet=${wallet}` : "") +
    (threshold ? `&threshold=${threshold}` : "");

  return (
    <main
      style={{
        background: "#0a0f1e",
        color: "#e6edf7",
        minHeight: "100vh",
        fontFamily: "system-ui, sans-serif",
        padding: "48px 20px",
      }}
    >
      <div style={{ maxWidth: 640, margin: "0 auto" }}>
        <h1 style={{ fontSize: 32, margin: "0 0 8px" }}>
          Liquidation Alert Subscription
        </h1>
        <p style={{ color: "#9fb0c9", margin: "0 0 24px" }}>
          A Blink for SolPerp Radar — {clusterLabel(cluster)}
          {cluster === "mainnet-beta"
            ? " (default)"
            : " — switch to mainnet-beta for the real record"}
          .
        </p>

        <p
          role="note"
          style={{
            lineHeight: 1.6,
            border: "2px solid #f59e0b",
            background: "#2a1f08",
            borderRadius: 10,
            padding: "14px 16px",
            fontWeight: 600,
          }}
        >
          {MAINNET_MEMO_DISCLOSURE}
        </p>

        {errors.length > 0 && (
          <div
            role="alert"
            style={{
              lineHeight: 1.6,
              border: "1px solid #7f1d1d",
              background: "#2a0d0d",
              borderRadius: 10,
              padding: "12px 16px",
              margin: "16px 0",
            }}
          >
            {errors.map((e, i) => (
              <p key={i} style={{ margin: i === 0 ? 0 : "8px 0 0" }}>
                {e}
              </p>
            ))}
          </div>
        )}

        <SignMemoButton
          cluster={cluster}
          wallet={wallet}
          threshold={threshold}
        />

        <p style={{ lineHeight: 1.6 }}>
          Paste this page&apos;s link into a Blink wallet (Phantom/Solflare)
          and subscribe: one signed SPL Memo transaction records the wallet
          you watch and the 24h-liquidation threshold (USD). 0 SOL is
          transferred, no new program, no sign-up, non-custodial. The Radar
          reads the memo back and shows your subscription — the on-chain
          record <b>is</b> the subscription.
        </p>
        <p style={{ lineHeight: 1.6 }}>
          Honest limits: this does not send push or email notifications —
          there is no delivery mechanism. It is a public, verifiable
          on-chain registration. Mainnet-beta costs only the network fee
          (~0.000005 SOL); devnet is the free test mode (faucet SOL).
        </p>
        <p style={{ lineHeight: 1.6 }}>
          Mode: <b>{clusterLabel(cluster)}</b> ·{" "}
          <a href={`/alert?${altParams.toString()}`} style={linkStyle}>
            Switch to {clusterLabel(alt)} →
          </a>
          <br />
          <a href="https://solperp-radar.vercel.app" style={linkStyle}>
            Open the Radar →
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/ALDI19999/solperp-radar"
            style={linkStyle}
          >
            Code on GitHub →
          </a>
        </p>

        {wallet && (
          <p
            style={{
              lineHeight: 1.6,
              border: "1px solid #1e3a2f",
              borderRadius: 10,
              padding: "12px 16px",
            }}
          >
            Handoff from Wallet Risk Check: watch wallet{" "}
            <code style={{ wordBreak: "break-all" }}>{wallet}</code>
            {threshold
              ? ` at a ${formatUsd(threshold)} 24h-liquidation threshold`
              : ""}
            {" "}on {clusterLabel(cluster)}. Open this page in a Blink wallet
            (Phantom/Solflare) and subscribe — the values are pre-filled in
            the action link:{" "}
            <code style={{ wordBreak: "break-all" }}>{actionUrl}</code>.{" "}
            {MAINNET_MEMO_DISCLOSURE}
          </p>
        )}

        <div
          style={{
            border: "1px solid #1e293b",
            borderRadius: 10,
            padding: "12px 16px",
            margin: "16px 0",
          }}
        >
          <h2 style={{ fontSize: 18, margin: "0 0 8px" }}>
            Check a subscription ({clusterLabel(cluster)})
          </h2>
          <form method="get" action="/alert">
            <input type="hidden" name="cluster" value={cluster} />
            {wallet && <input type="hidden" name="wallet" value={wallet} />}
            {threshold && (
              <input type="hidden" name="threshold" value={threshold} />
            )}
            <label htmlFor="status-address">
              Signer wallet address{" "}
            </label>
            <input
              id="status-address"
              name="address"
              type="text"
              autoComplete="off"
              spellCheck={false}
              defaultValue={statusAddress ?? ""}
              placeholder="Solana address that signed the Memo"
              style={{
                width: "100%",
                margin: "8px 0",
                padding: "10px 12px",
                borderRadius: 8,
                border: "1px solid #334155",
                background: "#0f172a",
                color: "#e6edf7",
              }}
            />
            <button
              type="submit"
              style={{
                padding: "10px 16px",
                borderRadius: 8,
                border: "1px solid #1e3a2f",
                background: "#14532d",
                color: "#e6edf7",
                cursor: "pointer",
              }}
            >
              Read back subscription
            </button>
          </form>
          {statusChecked && statusError && (
            <p role="alert" style={{ lineHeight: 1.6 }}>
              {statusError}
            </p>
          )}
          {statusChecked && !statusError && subscription && (
            <p style={{ lineHeight: 1.6 }}>
              Subscription confirmed on {clusterLabel(cluster)}: watching{" "}
              <code style={{ wordBreak: "break-all" }}>
                {subscription.wallet}
              </code>{" "}
              — {subscription.market}, alert when 24h liquidations exceed{" "}
              {formatUsd(subscription.threshold)} (slot {subscription.slot}).
              <br />
              Memo transaction:{" "}
              <code style={{ wordBreak: "break-all" }}>
                {subscription.signature}
              </code>
              <br />
              <a
                href={solscanTxUrl(subscription.signature, cluster)}
                style={linkStyle}
              >
                View Memo on Solscan →
              </a>{" "}
              ·{" "}
              <a
                href={explorerTxUrl(subscription.signature, cluster)}
                style={linkStyle}
              >
                View Memo on Solana Explorer →
              </a>
            </p>
          )}
          {statusChecked && !statusError && !subscription && (
            <p style={{ lineHeight: 1.6 }}>
              No alert subscription found yet for{" "}
              <code style={{ wordBreak: "break-all" }}>{statusAddress}</code>{" "}
              on Solana {clusterLabel(cluster)}. Sign the Memo transaction
              first, wait a few seconds for confirmation, then check again.
            </p>
          )}
        </div>

        <p style={{ color: "#9fb0c9", fontSize: 14, lineHeight: 1.6 }}>
          Blink endpoint (mainnet-beta default):{" "}
          <code>https://solperp-radar.vercel.app/api/actions/alert</code>
          <br />
          Devnet free test mode:{" "}
          <code>
            https://solperp-radar.vercel.app/api/actions/alert?cluster=devnet
          </code>
          <br />
          Status read-back:{" "}
          <code>
            https://solperp-radar.vercel.app/api/actions/alert/status?address=
            {"<signer>"}
          </code>{" "}
          (add <code>&amp;cluster=devnet</code> for devnet)
          <br />
          Thresholds: {ALERT_THRESHOLDS.map(formatUsd).join(" / ")} (24h
          liquidations, USD).
        </p>
      </div>
    </main>
  );
}
