"use client";

import { explorerTxUrl } from "@/lib/config";

export interface TxEntry {
  label: string;
  hash: string;
}

/** Clickable QMSScan links for every transaction a feature sends. */
export function TxLinks({ txs }: { txs: TxEntry[] }) {
  if (txs.length === 0) return null;
  return (
    <div style={{ marginTop: 10, display: "grid", gap: 4 }}>
      {txs.map((tx) => (
        <p key={tx.hash} className="muted small" style={{ margin: 0 }}>
          🔗 {tx.label}:{" "}
          <a href={explorerTxUrl(tx.hash)} target="_blank" rel="noreferrer">
            View on QMSScan ({tx.hash.slice(0, 10)}…{tx.hash.slice(-6)})
          </a>
        </p>
      ))}
    </div>
  );
}
