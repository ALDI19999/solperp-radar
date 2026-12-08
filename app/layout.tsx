import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SolPerp Radar — Solana Perps Risk Radar",
  description:
    "Live liquidation, margin, funding-rate and open-interest monitor for Solana perpetuals. On-chain Velocity markets decoded from Solana RPC, live price, OKX funding, Liquid State liquidations — read-only, no wallet needed.",
  icons: { icon: "/favicon.ico" },
  metadataBase: new URL("https://solperp-radar.vercel.app"),
  alternates: { canonical: "/" },
  openGraph: {
    title: "SolPerp Radar — Solana Perps Risk Radar",
    description:
      "Read-only Solana perps risk radar: Velocity + Jupiter decoded on-chain, Pyth oracle, liquidation and wallet-risk checks.",
    url: "https://solperp-radar.vercel.app",
    siteName: "SolPerp Radar",
    images: [
      {
        url: "/alert-icon.png",
        width: 512,
        height: 512,
        alt: "SolPerp Radar",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "SolPerp Radar — Solana Perps Risk Radar",
    description:
      "Read-only Solana perps risk radar with on-chain Velocity/Jupiter decode and wallet-risk checks.",
    images: ["/alert-icon.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
