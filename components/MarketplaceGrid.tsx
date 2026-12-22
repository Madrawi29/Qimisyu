"use client";

import { useEffect, useMemo, useState } from "react";
import { ActivityFeed } from "@/components/ActivityFeed";
import {
  AnalyticsPanel,
  HoldersPanel,
  OffersPanel,
  TraitsPanel,
  nftFor,
} from "@/components/CollectionPanels";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  OWNER_SCAN_LIMIT,
  fetchOwners,
  holdersFromOwners,
  ownersFromActivity,
  volumeStats,
} from "@/lib/collectionInsights";
import {
  GENESIS,
  NFT_CONTRACTS_DEPLOYED,
  QIMISYU_CONTRACTS,
  explorerAddressUrl,
  publicClient,
} from "@/lib/config";
import { DEMO_NFTS, type DemoNft } from "@/lib/demo";
import { collectionStats, formatQms, summarize } from "@/lib/marketStats";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useActivity } from "@/lib/useActivity";
import { useMarketStats } from "@/lib/useMarketStats";

type SortKey = "price-asc" | "price-desc" | "rarity" | "token";
type FilterKey = "all" | "listed" | "unlisted";
type TabKey = "explore" | "items" | "offers" | "holders" | "traits" | "activity" | "analytics";

const TABS: { key: TabKey; label: string }[] = [
  { key: "explore", label: "Explore" },
  { key: "items", label: "Items" },
  { key: "offers", label: "Offers" },
  { key: "holders", label: "Holders" },
  { key: "traits", label: "Traits" },
  { key: "activity", label: "Activity" },
  { key: "analytics", label: "Analytics" },
];

/**
 * OpenSea-style collection page: header with live stats, then
 * Explore / Items / Offers / Holders / Traits / Activity / Analytics
 * tabs. Serves both /marketplace and /collection/qimisyu-genesis —
 * Genesis is the only live collection, so one component, no duplication.
 */
export function MarketplaceGrid({ heading }: { heading: string }) {
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const [sort, setSort] = useState<SortKey>("price-asc");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [trait, setTrait] = useState<string>("all");
  const [tab, setTab] = useState<TabKey>("explore");
  const [totalMinted, setTotalMinted] = useState<number | undefined>();
  const [mintedError, setMintedError] = useState(false);
  const [owners, setOwners] = useState<Map<string, `0x${string}`> | undefined>();
  const [ownersExact, setOwnersExact] = useState(true);
  const [ownersError, setOwnersError] = useState(false);
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();
  const { items: activity, loading: activityLoading, error: activityError } = useActivity();

  const collection = QIMISYU_CONTRACTS.genesisCollection;
  const genesisStats = collectionStats(stats, collection);
  const statsLoaded = Boolean(stats) && !statsError;

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!collection) return;
    let cancelled = false;
    publicClient
      .readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "totalMinted",
      })
      .then((minted) => {
        if (!cancelled) setTotalMinted(Number(minted));
      })
      .catch(() => {
        if (!cancelled) setMintedError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [collection]);

  // Exact owners via ownerOf while supply is small; activity-derived after.
  useEffect(() => {
    if (totalMinted === undefined) return;
    let cancelled = false;
    if (totalMinted > OWNER_SCAN_LIMIT) {
      if (activity) {
        setOwners(ownersFromActivity(activity));
        setOwnersExact(false);
      }
      return;
    }
    fetchOwners(totalMinted)
      .then((map) => {
        if (!cancelled) {
          setOwners(map);
          setOwnersExact(true);
        }
      })
      .catch(() => {
        if (!cancelled) setOwnersError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [totalMinted, activity]);

  const holders = useMemo(() => (owners ? holdersFromOwners(owners) : []), [owners]);
  const volume = useMemo(() => (activity ? volumeStats(activity) : undefined), [activity]);
  const summary = useMemo(() => summarize(genesisStats), [genesisStats]);

  const traitTokenIds = useMemo(
    () =>
      trait === "all"
        ? undefined
        : DEMO_NFTS.filter((n) => n.traits.some((t) => `${t.type}: ${t.value}` === trait)).map(
            (n) => n.tokenId,
          ),
    [trait],
  );
  const traitSummary = useMemo(
    () => summarize(genesisStats, traitTokenIds),
    [genesisStats, traitTokenIds],
  );

  const traitValues = useMemo(
    () => Array.from(new Set(DEMO_NFTS.flatMap((n) => n.traits.map((t) => `${t.type}: ${t.value}`)))).sort(),
    [],
  );

  const livePriceQms = (nft: DemoNft): number | null => {
    const price = genesisStats?.byToken.get(String(nft.tokenId))?.listingPrice;
    return price !== undefined ? Number(formatQms(price)) : null;
  };
  const effectivePrice = (nft: DemoNft): number | null =>
    NFT_CONTRACTS_DEPLOYED ? (statsLoaded ? livePriceQms(nft) : null) : nft.priceQms;

  const items = useMemo(() => {
    let list = [...DEMO_NFTS];
    if (filter === "listed") list = list.filter((n) => effectivePrice(n) !== null);
    if (filter === "unlisted") list = list.filter((n) => effectivePrice(n) === null);
    if (traitTokenIds) {
      const allowed = new Set(traitTokenIds);
      list = list.filter((n) => allowed.has(n.tokenId));
    }
    switch (sort) {
      case "price-asc":
        list.sort((a, b) => (effectivePrice(a) ?? Infinity) - (effectivePrice(b) ?? Infinity));
        break;
      case "price-desc":
        list.sort((a, b) => (effectivePrice(b) ?? -1) - (effectivePrice(a) ?? -1));
        break;
      case "rarity":
        list.sort((a, b) => a.rarityRank - b.rarityRank);
        break;
      case "token":
        list.sort((a, b) => a.tokenId - b.tokenId);
        break;
    }
    return list;
    // effectivePrice depends on live stats; recompute when they land.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, filter, traitTokenIds, statsLoaded, genesisStats]);

  const bestDeals = useMemo(() => {
    const listed = [...(genesisStats?.byToken.values() ?? [])]
      .filter((t) => t.listingPrice !== undefined)
      .sort((a, b) => (a.listingPrice! < b.listingPrice! ? -1 : 1));
    return listed.map((t) => nftFor(Number(t.tokenId)));
  }, [genesisStats]);

  const usd = (wei?: bigint) =>
    wei !== undefined && qmsPrice !== undefined
      ? `≈ $${(Number(formatQms(wei)) * qmsPrice).toFixed(2)}`
      : undefined;
  const pct = (n: number) =>
    totalMinted ? ` (${((n / totalMinted) * 100).toFixed(1)}%)` : "";

  const headerStats: { label: string; value: string; sub?: string }[] = [
    {
      label: "Floor price",
      value: statsLoading
        ? "…"
        : summary.floor !== undefined
          ? `${formatQms(summary.floor)} QMS`
          : "—",
      sub: statsError ? "Unavailable" : (usd(summary.floor) ?? "No listings yet"),
    },
    {
      label: "Top offer",
      value: statsLoading
        ? "…"
        : summary.bestOffer !== undefined
          ? `${formatQms(summary.bestOffer)} QMS`
          : "—",
      sub: statsError ? "Unavailable" : (usd(summary.bestOffer) ?? "No offers yet"),
    },
    {
      label: "24h volume",
      value: activityLoading
        ? "…"
        : volume
          ? `${formatQms(volume.volume24h)} QMS`
          : "—",
      sub: activityError
        ? "Unavailable"
        : volume
          ? `${volume.sales24h} sales · ${usd(volume.volume24h) ?? ""}`.trim()
          : undefined,
    },
    {
      label: "Total volume",
      value: activityLoading ? "…" : volume ? `${formatQms(volume.totalVolume)} QMS` : "—",
      sub: activityError
        ? "Unavailable"
        : volume
          ? `${volume.totalSales} sales · ${usd(volume.totalVolume) ?? ""}`.trim()
          : undefined,
    },
    {
      label: "Listed",
      value: statsLoading ? "…" : `${summary.listedCount}${pct(summary.listedCount)}`,
      sub: statsError ? "Unavailable" : "Active listings",
    },
    {
      label: "Owners (unique)",
      value: owners ? `${holders.length}${pct(holders.length)}` : ownersError ? "—" : "…",
      sub: ownersError ? "Unavailable" : ownersExact ? "Live via ownerOf" : "From history",
    },
  ];

  const card = (nft: DemoNft) => {
    const token = genesisStats?.byToken.get(String(nft.tokenId));
    return (
      <NftCard
        key={nft.tokenId}
        nft={nft}
        qmsPriceUsdc={qmsPrice}
        demo={!NFT_CONTRACTS_DEPLOYED}
        liveListingPrice={token?.listingPrice}
        liveBestOffer={token?.bestOffer}
        statsLoaded={statsLoaded}
        statsFailed={statsError}
        onSelect={setSelected}
      />
    );
  };

  return (
    <>
      <section className="collection-header">
        <p className="eyebrow">{NFT_CONTRACTS_DEPLOYED ? "Live collection" : "Demo preview"}</p>
        <h1>{heading}</h1>
        <div className="collection-badges">
          <span className="badge-chip">QMS TESTNET</span>
          <span className="badge-chip">
            {totalMinted !== undefined
              ? `${totalMinted} items minted`
              : mintedError
                ? "Items unavailable"
                : "… items"}
          </span>
          <span className="badge-chip">Royalty {GENESIS.royaltyBps / 100}%</span>
          <span className="badge-chip">Fee {GENESIS.marketplaceFeeBps / 100}%</span>
          {trait !== "all" && (
            <button className="badge-chip badge-chip-action" onClick={() => setTrait("all")}>
              Trait: {trait} ✕
            </button>
          )}
        </div>
        {collection ? (
          <p className="muted small">
            {GENESIS.name} contract:{" "}
            <a href={explorerAddressUrl(collection)} target="_blank" rel="noreferrer">
              <code>{collection}</code>
            </a>{" "}
            · stats below are read live on-chain.
          </p>
        ) : (
          <p className="notice">
            QIMISYU contracts are not deployed yet — items, prices and owners below are labelled
            demo data. Buy / Offer / List unlock after deployment; Swap and balances are live now.
          </p>
        )}
        <div className="collection-stats" aria-label="Collection statistics">
          {headerStats.map((stat) => (
            <div key={stat.label} className="collection-stat">
              <div className="label">{stat.label}</div>
              <div className="value">{stat.value}</div>
              {stat.sub && <div className="sub">{stat.sub}</div>}
            </div>
          ))}
        </div>
      </section>

      <nav className="collection-tabs" role="tablist" aria-label="Collection sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={`collection-tab${tab === t.key ? " collection-tab-active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.key === "offers" && summary.offerCount > 0 && (
              <span className="tab-count">{summary.offerCount}</span>
            )}
          </button>
        ))}
      </nav>

      {tab === "explore" && (
        <section aria-label="Explore">
          <div className="section-head">
            <h2>Best Deals</h2>
            <span className="muted small">Cheapest active listings, live on-chain</span>
          </div>
          {statsLoading && <p className="muted">Loading live listings…</p>}
          {statsError && (
            <p className="notice">Live listings are unavailable right now (QMSScan or RPC).</p>
          )}
          {statsLoaded && bestDeals.length === 0 && (
            <p className="muted">
              No active listings yet — when Genesis items are listed, the cheapest deals appear
              here. Browse all items or check Offers in the tabs above.
            </p>
          )}
          {bestDeals.length > 0 && <div className="grid">{bestDeals.map(card)}</div>}
        </section>
      )}

      {tab === "items" && (
        <section aria-label="Items">
          {trait !== "all" && (
            <p className="muted small">
              Trait category: {trait} · floor{" "}
              {traitSummary.floor !== undefined ? `${formatQms(traitSummary.floor)} QMS` : "—"} ·
              best offer{" "}
              {traitSummary.bestOffer !== undefined
                ? `${formatQms(traitSummary.bestOffer)} QMS`
                : "—"}{" "}
              · {traitSummary.listedCount} listed
            </p>
          )}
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
          <div className="grid">{items.map(card)}</div>
          {items.length === 0 && (
            <p className="muted" style={{ marginTop: 24 }}>
              No items match these filters.
            </p>
          )}
        </section>
      )}

      {tab === "offers" && (
        <section aria-label="Offers">
          <OffersPanel
            stats={genesisStats}
            activity={activity}
            qmsPriceUsdc={qmsPrice}
            loading={statsLoading}
            error={statsError}
            onSelect={setSelected}
          />
        </section>
      )}

      {tab === "holders" && (
        <section aria-label="Holders">
          <HoldersPanel
            holders={holders}
            totalMinted={totalMinted}
            floorWei={summary.floor}
            qmsPriceUsdc={qmsPrice}
            loading={!owners && !ownersError}
            error={ownersError}
            exact={ownersExact}
          />
        </section>
      )}

      {tab === "traits" && (
        <section aria-label="Traits">
          <TraitsPanel
            stats={genesisStats}
            qmsPriceUsdc={qmsPrice}
            loading={statsLoading}
            error={statsError}
            selectedTrait={trait}
            onPick={(picked) => {
              setTrait(picked);
              setTab("items");
            }}
          />
        </section>
      )}

      {tab === "activity" && (
        <ActivityFeed
          qmsPriceUsdc={qmsPrice}
          tokenIds={traitTokenIds}
          scopeLabel={trait === "all" ? `${GENESIS.name} · all traits` : `Trait category: ${trait}`}
        />
      )}

      {tab === "analytics" && (
        <section aria-label="Analytics">
          <AnalyticsPanel
            activity={activity}
            qmsPriceUsdc={qmsPrice}
            loading={activityLoading}
            error={activityError}
          />
        </section>
      )}

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
