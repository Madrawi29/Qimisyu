"use client";

import { useEffect, useMemo, useState } from "react";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { GENESIS, NFT_CONTRACTS_DEPLOYED, QIMISYU_CONTRACTS, explorerAddressUrl } from "@/lib/config";
import { DEMO_NFTS, DEMO_STATS, type DemoNft } from "@/lib/demo";
import { getQmsPriceUsdc } from "@/lib/qwap";

type SortKey = "price-asc" | "price-desc" | "rarity" | "token";
type FilterKey = "all" | "listed" | "unlisted";

export function MarketplaceGrid({ heading }: { heading: string }) {
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const [sort, setSort] = useState<SortKey>("price-asc");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [trait, setTrait] = useState<string>("all");

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  const traitValues = useMemo(
    () => Array.from(new Set(DEMO_NFTS.flatMap((n) => n.traits.map((t) => `${t.type}: ${t.value}`)))).sort(),
    [],
  );

  const items = useMemo(() => {
    let list = [...DEMO_NFTS];
    if (filter === "listed") list = list.filter((n) => n.priceQms !== null);
    if (filter === "unlisted") list = list.filter((n) => n.priceQms === null);
    if (trait !== "all") {
      list = list.filter((n) => n.traits.some((t) => `${t.type}: ${t.value}` === trait));
    }
    switch (sort) {
      case "price-asc":
        list.sort((a, b) => (a.priceQms ?? Infinity) - (b.priceQms ?? Infinity));
        break;
      case "price-desc":
        list.sort((a, b) => (b.priceQms ?? -1) - (a.priceQms ?? -1));
        break;
      case "rarity":
        list.sort((a, b) => a.rarityRank - b.rarityRank);
        break;
      case "token":
        list.sort((a, b) => a.tokenId - b.tokenId);
        break;
    }
    return list;
  }, [sort, filter, trait]);

  const collection = QIMISYU_CONTRACTS.genesisCollection;

  return (
    <>
      <section className="hero">
        <p className="eyebrow">{NFT_CONTRACTS_DEPLOYED ? "Live collection" : "Demo preview"}</p>
        <h1>{heading}</h1>
        <p>
          Floor {DEMO_STATS.floorQms.toFixed(2)} QMS
          {qmsPrice !== undefined && ` ≈ $${(DEMO_STATS.floorQms * qmsPrice).toFixed(2)}`} ·{" "}
          {DEMO_STATS.listedCount} listed {NFT_CONTRACTS_DEPLOYED ? "" : "(demo)"} · royalty{" "}
          {GENESIS.royaltyBps / 100}% · marketplace fee {GENESIS.marketplaceFeeBps / 100}%.
        </p>
        {collection ? (
          <p className="muted small">
            Verified collection contract:{" "}
            <a href={explorerAddressUrl(collection)} target="_blank" rel="noreferrer">
              <code>{collection}</code>
            </a>
          </p>
        ) : (
          <p className="notice">
            QIMISYU contracts are not deployed yet — items, prices and owners below are labelled
            demo data. Buy / Offer / List unlock after deployment; Swap and balances are live now.
          </p>
        )}
      </section>

      <div className="toolbar">
        <label className="muted" htmlFor="filter">
          Status
        </label>
        <select id="filter" value={filter} onChange={(e) => setFilter(e.target.value as FilterKey)}>
          <option value="all">All items</option>
          <option value="listed">Listed</option>
          <option value="unlisted">Not listed</option>
        </select>
        <label className="muted" htmlFor="trait">
          Trait
        </label>
        <select id="trait" value={trait} onChange={(e) => setTrait(e.target.value)}>
          <option value="all">All traits</option>
          {traitValues.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <label className="muted" htmlFor="sort">
          Sort
        </label>
        <select id="sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="price-asc">Price: low to high</option>
          <option value="price-desc">Price: high to low</option>
          <option value="rarity">Rarity rank</option>
          <option value="token">Token ID</option>
        </select>
        <span className="muted small">{items.length} items</span>
      </div>

      <div className="grid">
        {items.map((nft) => (
          <NftCard
            key={nft.tokenId}
            nft={nft}
            qmsPriceUsdc={qmsPrice}
            demo={!NFT_CONTRACTS_DEPLOYED}
            onSelect={setSelected}
          />
        ))}
      </div>
      {items.length === 0 && <p className="muted" style={{ marginTop: 24 }}>No items match these filters.</p>}

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
