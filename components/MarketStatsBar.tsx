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
  if (loading) {
    return (
      <section className="stats" aria-label="Live market statistics">
        <div className="stat">
          <div className="label">Stats</div>
          <div className="value">Loading…</div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <p className="notice" style={{ marginTop: 24 }}>
        Stats are unavailable right now.
      </p>
    );
  }

  return (
    <>
      <section className="stats" aria-label="Live market statistics" style={{ marginTop: 10 }}>
        <div className="stat">
          <div className="label">Floor price</div>
          <div className="value">
            {summary.floor !== undefined ? `${formatQms(summary.floor)} QMS` : "—"}
          </div>
        </div>
        <div className="stat">
          <div className="label">Best offer</div>
          <div className="value">
            {summary.bestOffer !== undefined ? `${formatQms(summary.bestOffer)} QMS` : "—"}
          </div>
        </div>
        <div className="stat">
          <div className="label">Listed</div>
          <div className="value">{summary.listedCount}</div>
        </div>
        <div className="stat">
          <div className="label">Offers</div>
          <div className="value">{summary.offerCount}</div>
        </div>
      </section>
    </>
  );
}
