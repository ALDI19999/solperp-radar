import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SolPerp Radar — Solana Perps Risk Radar",
  description:
    "Live liquidation, margin, funding-rate and open-interest monitor for Solana perpetuals. On-chain Velocity markets decoded from Solana RPC, live price, OKX funding, Liquid State liquidations — read-only, no wallet needed.",
  icons: { icon: "/favicon.ico" },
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
