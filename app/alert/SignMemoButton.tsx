"use client";

// Direct in-page signing for the liquidation-alert Memo, so judges and
// the builder never depend on an external Blink renderer (dial.to).
// Flow: connect injected Solflare/Phantom -> POST /api/actions/alert
// (existing endpoint, mainnet-beta default) -> signAndSendTransaction.
// 0 SOL transferred; only the ~0.000005 SOL network fee on mainnet.
import { useState } from "react";
import { Transaction } from "@solana/web3.js";

type PublicKeyLike = string | { toBase58?: () => string; toString(): string };
type WalletProvider = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: PublicKeyLike | null;
  connect: () => Promise<{ publicKey?: PublicKeyLike } | boolean | undefined>;
  signAndSendTransaction?: (
    tx: Transaction
  ) => Promise<{ signature: string } | string>;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
};

function injectedProvider(): WalletProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    solflare?: WalletProvider;
    solana?: WalletProvider;
    phantom?: { solana?: WalletProvider };
  };
  if (w.solflare?.connect) return w.solflare;
  if (w.phantom?.solana?.connect) return w.phantom.solana;
  if (w.solana?.connect) return w.solana;
  return null;
}

const THRESHOLDS = [100_000, 250_000, 500_000, 1_000_000];

export default function SignMemoButton({
  cluster,
  wallet: initialWallet,
  threshold: initialThreshold,
}: {
  cluster: "mainnet-beta" | "devnet";
  wallet: string | null;
  threshold: number | null;
}) {
  const [watchWallet, setWatchWallet] = useState(initialWallet ?? "");
  const [threshold, setThreshold] = useState(
    initialThreshold ?? 250_000
  );
  const [status, setStatus] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [noWallet, setNoWallet] = useState(false);

  async function sign() {
    setStatus(null);
    setSignature(null);
    setNoWallet(false);
    const provider = injectedProvider();
    if (!provider) {
      setNoWallet(true);
      setStatus(
        "No Solflare/Phantom wallet detected in this browser. Open this page inside the Solflare or Phantom app browser, or install one below — then tap the button again."
      );
      return;
    }
    const watch = watchWallet.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(watch)) {
      setStatus(
        "Enter a valid Solana wallet address to watch (base58, 32–44 characters) first."
      );
      return;
    }
    setBusy(true);
    try {
      setStatus("Connecting wallet…");
      const resp = await provider.connect();
      const pk =
        (resp && typeof resp === "object" ? resp.publicKey : undefined) ??
        provider.publicKey;
      if (!pk) throw new Error("Public key tidak ditemukan dari wallet");
      const account =
        typeof pk === "string" ? pk : (pk.toBase58?.() ?? pk.toString());
      setStatus("Building Memo transaction…");
      const res = await fetch(
        `/api/actions/alert?cluster=${cluster}&wallet=${encodeURIComponent(watch)}&threshold=${threshold}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account }),
        }
      );
      const data = (await res.json()) as {
        transaction?: string;
        error?: string;
      };
      if (!res.ok || !data.transaction) {
        throw new Error(data.error ?? `Action endpoint returned ${res.status}.`);
      }
      const bytes = Uint8Array.from(atob(data.transaction), (c) =>
        c.charCodeAt(0)
      );
      const tx = Transaction.from(bytes);
      setStatus(
        cluster === "mainnet-beta"
          ? "Approve in your wallet: Memo only, 0 SOL transferred, ~0.000005 SOL network fee."
          : "Approve in your wallet: devnet Memo, 0 SOL transferred."
      );
      let sig: string | undefined;
      if (provider.signAndSendTransaction) {
        const res = await provider.signAndSendTransaction(tx);
        sig =
          typeof res === "string"
            ? res
            : (res?.signature ?? res?.toString?.());
      } else if (provider.signTransaction) {
        const signed = await provider.signTransaction(tx);
        const rpc =
          cluster === "devnet"
            ? "https://api.devnet.solana.com"
            : "https://api.mainnet-beta.solana.com";
        const { Connection } = await import("@solana/web3.js");
        sig = await new Connection(rpc, "confirmed").sendRawTransaction(
          signed.serialize()
        );
      }
      if (!sig) throw new Error("Signature tidak ditemukan dari wallet");
      if (sig.length > 100) {
        // Some wallets return the raw signed tx instead of a signature.
        const st = await fetch(
          `/api/actions/alert/status?address=${encodeURIComponent(account)}`
        ).then((r) => r.json()).catch(() => null);
        const m = String(st?.description ?? "").match(/tx ([1-9A-HJ-NP-Za-km-z]{80,96})/);
        if (m) sig = m[1];
      }
      setSignature(sig);
      setStatus(
        `Memo recorded on ${cluster}. Signature below — verify it on the explorer, then use “Check a subscription” with your signer address.`
      );
    } catch (e) {
      setStatus(
        e instanceof Error
          ? `Not signed: ${e.message}`
          : "Not signed: the wallet rejected or the request failed."
      );
    } finally {
      setBusy(false);
    }
  }

  const explorer =
    cluster === "devnet"
      ? `https://explorer.solana.com/tx/${signature}?cluster=devnet`
      : `https://explorer.solana.com/tx/${signature}`;
  const solscan =
    cluster === "devnet"
      ? `https://solscan.io/tx/${signature}?cluster=devnet`
      : `https://solscan.io/tx/${signature}`;

  return (
    <div
      style={{
        border: "2px solid #14532d",
        borderRadius: 10,
        padding: "16px",
        margin: "16px 0",
      }}
    >
      <h2 style={{ fontSize: 18, margin: "0 0 8px" }}>
        Sign directly here — no Blink renderer needed
      </h2>
      <label htmlFor="watch-wallet">Wallet to watch </label>
      <input
        id="watch-wallet"
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={watchWallet}
        onChange={(e) => setWatchWallet(e.target.value)}
        placeholder="Solana address to watch"
        style={{
          width: "100%",
          margin: "8px 0",
          padding: "10px 12px",
          borderRadius: 8,
          border: "1px solid #334155",
          background: "#0f172a",
          color: "#e6edf7",
          boxSizing: "border-box",
        }}
      />
      <label htmlFor="watch-threshold">24h-liquidation threshold </label>
      <select
        id="watch-threshold"
        value={threshold}
        onChange={(e) => setThreshold(Number(e.target.value))}
        style={{
          margin: "8px 0 12px",
          padding: "10px 12px",
          borderRadius: 8,
          border: "1px solid #334155",
          background: "#0f172a",
          color: "#e6edf7",
        }}
      >
        {THRESHOLDS.map((t) => (
          <option key={t} value={t}>
            ${t.toLocaleString("en-US")}
          </option>
        ))}
      </select>
      <br />
      <button
        type="button"
        onClick={sign}
        disabled={busy}
        style={{
          padding: "12px 18px",
          borderRadius: 8,
          border: "1px solid #14532d",
          background: busy ? "#334155" : "#16a34a",
          color: "#ffffff",
          fontWeight: 700,
          cursor: busy ? "wait" : "pointer",
        }}
      >
        {busy
          ? "Waiting for wallet…"
          : cluster === "mainnet-beta"
            ? "Connect Solflare/Phantom & Sign Memo (Mainnet)"
            : "Connect Solflare/Phantom & Sign Memo (Devnet test)"}
      </button>
      <p style={{ color: "#9fb0c9", fontSize: 14, lineHeight: 1.6 }}>
        Memo record only — 0 SOL transferred
        {cluster === "mainnet-beta"
          ? ", ~0.000005 SOL network fee"
          : " (devnet, faucet SOL)"}
        . No push/email delivery.
      </p>
      <p style={{ color: "#9fb0c9", fontSize: 14, lineHeight: 1.6 }}>
        Wallet scanner note: a brand-new *.vercel.app subdomain that is not
        yet allowlisted can trigger a false-positive scam warning in
        Solflare Mobile. Inspect the raw instruction first — this page
        builds exactly one SPL Memo instruction (program
        MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr), 0 SOL transferred.
        Verify safely via the POST /api/actions/alert JSON and the
        mainnet read-back at /api/actions/alert/status.
      </p>
      {status && (
        <p role="status" style={{ lineHeight: 1.6 }}>
          {status}
        </p>
      )}
      {noWallet && (
        <p style={{ lineHeight: 1.6 }}>
          Install:{" "}
          <a href="https://solflare.com" style={{ color: "#4ade80" }}>
            Solflare →
          </a>{" "}
          ·{" "}
          <a href="https://phantom.app" style={{ color: "#4ade80" }}>
            Phantom →
          </a>
        </p>
      )}
      {signature && signature.length >= 80 && signature.length <= 96 && (
        <p style={{ lineHeight: 1.6 }}>
          Signature:{" "}
          <code style={{ wordBreak: "break-all" }}>{signature}</code>
          <br />
          <a href={explorer} style={{ color: "#4ade80" }}>
            View on Solana Explorer →
          </a>{" "}
          ·{" "}
          <a href={solscan} style={{ color: "#4ade80" }}>
            View on Solscan →
          </a>
        </p>
      )}
    </div>
  );
}
