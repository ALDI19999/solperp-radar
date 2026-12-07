import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "SolPerp Radar — Liquidation Alert Subscription (Blink)",
  description:
    "Subscribe on-chain (Solana devnet) to liquidation alerts for a wallet you watch. Your wallet + threshold are recorded in a Memo transaction — readable by anyone, no funds move, no new program.",
  openGraph: {
    title: "SolPerp Radar — Liquidation Alert Subscription",
    description:
      "One signed Memo transaction (devnet) records the wallet you watch + the 24h-liquidation threshold. No funds move. The on-chain record IS the subscription.",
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

export default function AlertPage() {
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
          A Blink for SolPerp Radar — Solana devnet, test only.
        </p>
        <p style={{ lineHeight: 1.6 }}>
          Paste this page&apos;s link into a Blink wallet and subscribe: one
          signed Memo transaction records the wallet you watch and the
          24h-liquidation threshold (USD). No funds move, no new program, no
          sign-up. The Radar reads the memo back and shows your subscription —
          the on-chain record <b>is</b> the subscription.
        </p>
        <p style={{ lineHeight: 1.6 }}>
          Honest limits: this does not send push or email notifications —
          there is no delivery mechanism. It is a public, verifiable
          on-chain registration, and it runs on devnet so anyone can try it
          with faucet SOL.
        </p>
        <p style={{ lineHeight: 1.6 }}>
          <a
            href="https://solperp-radar.vercel.app"
            style={{ color: "#4ade80" }}
          >
            Open the Radar →
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/aldyferdiansyah3-lang/solperp-radar"
            style={{ color: "#4ade80" }}
          >
            Code on GitHub →
          </a>
        </p>
        <p style={{ color: "#9fb0c9", fontSize: 14, lineHeight: 1.6 }}>
          Blink endpoint:{" "}
          <code>https://solperp-radar.vercel.app/api/actions/alert</code>
          <br />
          Thresholds: $100,000 / $250,000 / $500,000 / $1,000,000 (24h
          liquidations, USD).
        </p>
      </div>
    </main>
  );
}
