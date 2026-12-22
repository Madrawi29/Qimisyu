"use client";

import { formatQms, type MarketSummary } from "@/lib/marketStats";

/**
 * OpenSea-style stats bar: floor price, best offer, listed and offer
 * counts, all from live on-chain state. Empty markets show an honest
 * "No listings yet" / "No offers yet" instead of demo numbers.
 */
export function MarketStatsBar({
  summary,
  qmsPriceUsdc,
  loading,
  error,
  scopeLabel,
}: {
  summary: MarketSummary;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  /** e.g. "All traits" or the selected trait category. */
  scopeLabel: string;
}) {
  const usd = (wei?: bigint) =>
    wei !== undefined && qmsPriceUsdc !== undefined
      ? `≈ $${(Number(formatQms(wei)) * qmsPriceUsdc).toFixed(2)} via QWAP`
      : undefined;

  if (loading) {
    return (
      <section className="stats" aria-label="Live market statistics">
        <div className="stat">
          <div className="label">Live stats</div>
          <div className="value">Loading live stats…</div>
          <div className="sub">Reading listings and offers on-chain</div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <p className="notice" style={{ marginTop: 24 }}>
        Live market stats are unavailable right now (QMSScan or RPC did not respond). Prices in
        the item view are still read directly from the contract.
      </p>
    );
  }

  return (
    <>
      <p className="muted small" style={{ marginTop: 24, marginBottom: 0 }}>
        Live on-chain stats · {scopeLabel}
      </p>
      <section className="stats" aria-label="Live market statistics" style={{ marginTop: 10 }}>
        <div className="stat">
          <div className="label">Floor price</div>
          <div className="value">
            {summary.floor !== undefined ? `${formatQms(summary.floor)} QMS` : "—"}
          </div>
          <div className="sub">{summary.floor !== undefined ? (usd(summary.floor) ?? "Cheapest active listing") : "No listings yet"}</div>
        </div>
        <div className="stat">
          <div className="label">Best offer</div>
          <div className="value">
            {summary.bestOffer !== undefined ? `${formatQms(summary.bestOffer)} QMS` : "—"}
          </div>
          <div className="sub">{summary.bestOffer !== undefined ? (usd(summary.bestOffer) ?? "Highest active offer") : "No offers yet"}</div>
        </div>
        <div className="stat">
          <div className="label">Listed</div>
          <div className="value">{summary.listedCount}</div>
          <div className="sub">Active listings</div>
        </div>
        <div className="stat">
          <div className="label">Offers</div>
          <div className="value">{summary.offerCount}</div>
          <div className="sub">Active escrowed offers</div>
        </div>
      </section>
    </>
  );
}
