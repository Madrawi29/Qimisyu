"use client";

import type { DemoNft } from "@/lib/demo";
import { formatQms } from "@/lib/marketStats";
import { NftArt } from "./NftArt";

/**
 * One token of any collection, as shown in grids and the item modal.
 * Name/image/traits come from real metadata when the collection has a
 * baseURI; Genesis items keep the generative art and the known demo
 * traits for #1–12. `rarityRank` is only set when it was computed from
 * the collection's real metadata attributes — never invented.
 */
export interface CollectionItem {
  tokenId: number;
  name: string;
  imageUrl?: string;
  hue: number;
  traits: { type: string; value: string; rarityPct?: number }[];
  rarityRank?: number;
}

export function NftCard({
  nft,
  item,
  demo,
  liveListingPrice,
  liveBestOffer,
  statsLoaded,
  statsFailed,
  onSelect,
}: {
  /** Legacy Genesis item (profile pages). Prefer `item`. */
  nft?: DemoNft;
  /** Generic collection item. Takes precedence over `nft`. */
  item?: CollectionItem;
  demo: boolean;
  qmsPriceUsdc?: number;
  /** Active on-chain listing price in wei, when live stats are loaded. */
  liveListingPrice?: bigint;
  /** Highest active on-chain offer in wei, when one exists. */
  liveBestOffer?: bigint;
  /** True once live stats arrived; card then shows on-chain price only. */
  statsLoaded?: boolean;
  /** True when live stats could not be fetched; never fall back to demo price. */
  statsFailed?: boolean;
  /**
   * Receives the shown item. The legacy DemoNft signature is kept for
   * profile pages; generic callers pass a handler accepting
   * CollectionItem (DemoNft is structurally a CollectionItem).
   */
  onSelect: (nft: DemoNft) => void;
}) {
  const view: CollectionItem | undefined = item ?? nft;
  if (!view) return null;

  const showLive = !demo && statsLoaded;
  // A demo price may only ever show in undeployed demo mode with a
  // legacy demo item — never for a live collection or generic item.
  const demoPriceQms = demo && !item ? (nft?.priceQms ?? null) : null;

  return (
    <button className="nft-card" onClick={() => onSelect(view as DemoNft)}>
      <div className="nft-art">
        <NftArt tokenId={view.tokenId} hue={view.hue} imageUrl={view.imageUrl} label={view.name} />
        {demo && <span className="badge badge-demo">Demo</span>}
        {item?.rarityRank !== undefined && (
          <span className="badge badge-rarity">Rank #{item.rarityRank}</span>
        )}
      </div>
      <div className="nft-body">
        <div className="nft-name">{view.name}</div>
        {!demo && statsFailed ? (
          <div className="nft-price muted">Price unavailable</div>
        ) : !demo && !statsLoaded ? (
          <div className="nft-price muted">Loading…</div>
        ) : showLive && liveListingPrice !== undefined ? (
          <div className="nft-price">{formatQms(liveListingPrice)} QMS</div>
        ) : demoPriceQms !== null ? (
          <div className="nft-price">{demoPriceQms.toFixed(2)} QMS</div>
        ) : (
          <div className="nft-price muted">Not listed</div>
        )}
        {showLive && liveBestOffer !== undefined && (
          <div className="nft-best-offer">Best offer {formatQms(liveBestOffer)} QMS</div>
        )}
      </div>
    </button>
  );
}
