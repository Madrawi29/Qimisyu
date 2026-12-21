"use client";

import type { DemoNft } from "@/lib/demo";
import { NftArt } from "./NftArt";

export function NftCard({
  nft,
  qmsPriceUsdc,
  demo,
  onSelect,
}: {
  nft: DemoNft;
  qmsPriceUsdc?: number;
  demo: boolean;
  onSelect: (nft: DemoNft) => void;
}) {
  return (
    <button className="nft-card" onClick={() => onSelect(nft)}>
      <div className="nft-art">
        <NftArt tokenId={nft.tokenId} hue={nft.hue} />
        {demo && <span className="badge badge-demo">Demo</span>}
        <span className="badge badge-rarity">Rank #{nft.rarityRank}</span>
      </div>
      <div className="nft-body">
        <div className="nft-name">{nft.name}</div>
        {nft.priceQms !== null ? (
          <div className="nft-price">
            {nft.priceQms.toFixed(2)} QMS
            {qmsPriceUsdc !== undefined && (
              <span className="muted"> ≈ ${(nft.priceQms * qmsPriceUsdc).toFixed(2)}</span>
            )}
          </div>
        ) : (
          <div className="nft-price muted">Not listed</div>
        )}
      </div>
    </button>
  );
}
