"use client";

import type { DemoNft } from "@/lib/demo";
import { formatQms } from "@/lib/marketStats";
import { NftArt } from "./NftArt";

export function NftCard({
  nft,
  qmsPriceUsdc,
  demo,
  liveListingPrice,
  liveBestOffer,
  statsLoaded,
  statsFailed,
  onSelect,
}: {
  nft: DemoNft;
  qmsPriceUsdc?: number;
  demo: boolean;
  /** Active on-chain listing price in wei, when live stats are loaded. */
  liveListingPrice?: bigint;
  /** Highest active on-chain offer in wei, when one exists. */
  liveBestOffer?: bigint;
  /** True once live stats arrived; card then shows on-chain price only. */
  statsLoaded?: boolean;
  /** True when live stats could not be fetched; never fall back to demo price. */
  statsFailed?: boolean;
  onSelect: (nft: DemoNft) => void;
}) {
  const showLive = !demo && statsLoaded;
  const livePriceQms = liveListingPrice !== undefined ? Number(formatQms(liveListingPrice)) : null;
  const priceQms = showLive ? livePriceQms : nft.priceQms;

  return (
    <button className="nft-card" onClick={() => onSelect(nft)}>
      <div className="nft-art">
        <NftArt tokenId={nft.tokenId} hue={nft.hue} />
        {demo && <span className="badge badge-demo">Demo</span>}
        <span className="badge badge-rarity">Rank #{nft.rarityRank}</span>
      </div>
      <div className="nft-body">
        <div className="nft-name">{nft.name}</div>
        {!demo && statsFailed ? (
          <div className="nft-price muted">Live price unavailable</div>
        ) : !demo && !statsLoaded ? (
          <div className="nft-price muted">Loading live price…</div>
        ) : priceQms !== null ? (
          <div className="nft-price">
            {showLive && liveListingPrice !== undefined
              ? `${formatQms(liveListingPrice)} QMS`
              : `${priceQms.toFixed(2)} QMS`}
            {qmsPriceUsdc !== undefined && (
              <span className="muted"> ≈ ${(priceQms * qmsPriceUsdc).toFixed(2)}</span>
            )}
          </div>
        ) : (
          <div className="nft-price muted">Not listed</div>
        )}
        {showLive && liveBestOffer !== undefined && (
          <div className="muted small" style={{ marginTop: 4 }}>
            Best offer {formatQms(liveBestOffer)} QMS
            {qmsPriceUsdc !== undefined &&
              ` ≈ $${(Number(formatQms(liveBestOffer)) * qmsPriceUsdc).toFixed(2)}`}
          </div>
        )}
      </div>
    </button>
  );
}
