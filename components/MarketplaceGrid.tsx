"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "viem";
import { ActivityFeed } from "@/components/ActivityFeed";
import {
  AnalyticsPanel,
  HoldersPanel,
  OffersPanel,
  TraitsPanel,
} from "@/components/CollectionPanels";
import { ItemModal } from "@/components/ItemModal";
import { NftCard, type CollectionItem } from "@/components/NftCard";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { refreshActivity } from "@/lib/activity";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  OWNER_SCAN_LIMIT,
  fetchOwners,
  holdersFromOwners,
  ownersFromActivity,
  rarityRanks,
  volumeStats,
} from "@/lib/collectionInsights";
import {
  fetchCollection,
  isGenesis,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import { publicClient } from "@/lib/config";
import { formatCountdown, formatMintStart } from "@/lib/drops";
import { DEMO_NFTS } from "@/lib/demo";
import { friendlyError } from "@/lib/errors";
import { collectionStats, formatQms, refreshMarketStats, summarize } from "@/lib/marketStats";
import { fetchCollectionMetadata, type NftMetadata } from "@/lib/metadata";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useActivity } from "@/lib/useActivity";
import { useMarketStats } from "@/lib/useMarketStats";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";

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

/** Render/metadata batch size: a 505-item collection never loads at once. */
const PAGE_SIZE = 60;

/**
 * Generic collection page for any QIMISYU collection (Genesis slug or
 * contract address route). Resolves the collection client-side so
 * registry/local metadata is included; unknown collections get an
 * honest empty state, never invented data.
 */
export function MarketplaceGrid({ address }: { address: Address }) {
  const [info, setInfo] = useState<CollectionInfo>();
  const [state, setState] = useState<"loading" | "loaded" | "not-found">("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    fetchCollection(address)
      .then((resolved) => {
        if (cancelled) return;
        if (resolved) {
          setInfo(resolved);
          setState("loaded");
        } else {
          setState("not-found");
        }
      })
      .catch(() => {
        if (!cancelled) setState("not-found");
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  const refreshInfo = useCallback(async () => {
    await refreshCollections().catch(() => undefined);
    const resolved = await fetchCollection(address).catch(() => undefined);
    if (resolved) setInfo(resolved);
  }, [address]);

  if (state === "loading") {
    return (
      <section className="collection-header">
        <p className="muted">Loading…</p>
      </section>
    );
  }
  if (state === "not-found" || !info) {
    return (
      <section className="collection-header">
        <h1>Collection not found</h1>
        <p className="muted">This collection could not be found.</p>
        <p>
          <Link className="btn" href="/marketplace">
            View collections
          </Link>
        </p>
      </section>
    );
  }
  return (
    <CollectionView
      key={address.toLowerCase()}
      info={info}
      address={address}
      onMinted={refreshInfo}
    />
  );
}

function CollectionView({
  info,
  address,
  onMinted,
}: {
  info: CollectionInfo;
  address: Address;
  onMinted: () => Promise<void>;
}) {
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [selected, setSelected] = useState<CollectionItem | null>(null);
  const [sort, setSort] = useState<SortKey>("price-asc");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [trait, setTrait] = useState<string>("all");
  const [tab, setTab] = useState<TabKey>("explore");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [metadata, setMetadata] = useState<Map<number, NftMetadata>>(new Map());
  const metadataAttempted = useRef<Set<number>>(new Set());
  const [owners, setOwners] = useState<Map<string, Address> | undefined>();
  const [ownersError, setOwnersError] = useState(false);
  const [ownersNonce, setOwnersNonce] = useState(0);
  const {
    stats,
    loading: statsLoading,
    error: statsError,
    truncated: statsTruncated,
  } = useMarketStats();
  const {
    items: activity,
    loading: activityLoading,
    error: activityError,
    truncated: activityTruncated,
  } = useActivity([address]);

  const genesis = isGenesis(address);
  const totalSupply = info.totalSupply;
  const statsForCollection = collectionStats(stats, address);
  const statsLoaded = Boolean(stats);
  const summary = useMemo(() => summarize(statsForCollection), [statsForCollection]);
  const volume = useMemo(
    () => (activity ? volumeStats(activity, address) : undefined),
    [activity, address],
  );

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  const listedTokenIds = useMemo(
    () =>
      [...(statsForCollection?.byToken.values() ?? [])]
        .filter((t) => t.listingPrice !== undefined)
        .sort((a, b) => (a.listingPrice! < b.listingPrice! ? -1 : 1))
        .map((t) => Number(t.tokenId)),
    [statsForCollection],
  );

  // Metadata in batches: listed tokens (Explore cards) always, plus the
  // visible Items batch when Items/Traits is open. Show more grows the
  // batch; nothing fetches the whole supply up front.
  useEffect(() => {
    if (!info.baseURI) return;
    const wanted = new Set<number>(listedTokenIds.slice(0, PAGE_SIZE));
    if (tab === "items" || tab === "traits") {
      for (let id = 1; id <= Math.min(visibleCount, totalSupply); id++) wanted.add(id);
    }
    const missing = [...wanted].filter((id) => !metadataAttempted.current.has(id));
    if (missing.length === 0) return;
    for (const id of missing) metadataAttempted.current.add(id);
    let cancelled = false;
    fetchCollectionMetadata(info.baseURI, missing)
      .then((loaded) => {
        if (cancelled || loaded.size === 0) return;
        setMetadata((prev) => new Map([...prev, ...loaded]));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [info.baseURI, listedTokenIds, tab, visibleCount, totalSupply]);

  // Rarity rank only from real metadata covering (nearly) the whole
  // collection; partial metadata or Genesis demo traits get no rank.
  const ranks = useMemo(() => {
    if (!info.baseURI || totalSupply === 0 || totalSupply > PAGE_SIZE) return undefined;
    const carriers = [...metadata.entries()]
      .filter(([id, meta]) => id <= totalSupply && meta.attributes.length > 0)
      .map(([tokenId, meta]) => ({
        tokenId,
        traits: meta.attributes.map((a) => ({ type: a.trait_type, value: String(a.value) })),
      }));
    if (carriers.length < Math.ceil(totalSupply * 0.9)) return undefined;
    return rarityRanks(carriers);
  }, [info.baseURI, metadata, totalSupply]);

  const itemFor = useCallback(
    (tokenId: number): CollectionItem => {
      const meta = metadata.get(tokenId);
      const demo = genesis ? DEMO_NFTS.find((n) => n.tokenId === tokenId) : undefined;
      return {
        tokenId,
        name: meta?.name ?? demo?.name ?? `${info.name} #${tokenId}`,
        imageUrl: meta?.imageUrl,
        hue: demo?.hue ?? (tokenId * 47) % 360,
        traits: meta?.attributes.length
          ? meta.attributes.map((a) => ({ type: a.trait_type, value: String(a.value) }))
          : (demo?.traits ?? []),
        rarityRank: ranks?.get(tokenId),
      };
    },
    [metadata, genesis, info.name, ranks],
  );

  // Items whose traits are actually known (metadata loaded, or the
  // known Genesis #1–12). Trait filter/panel cover exactly these.
  const traitItems = useMemo(() => {
    if (info.baseURI) {
      return [...metadata.keys()]
        .filter((id) => id <= totalSupply)
        .sort((a, b) => a - b)
        .map(itemFor)
        .filter((item) => item.traits.length > 0);
    }
    if (genesis) {
      return DEMO_NFTS.filter((n) => n.tokenId <= totalSupply).map((n) => itemFor(n.tokenId));
    }
    return [];
  }, [info.baseURI, metadata, totalSupply, genesis, itemFor]);

  const traitValues = useMemo(
    () =>
      Array.from(
        new Set(traitItems.flatMap((n) => n.traits.map((t) => `${t.type}: ${t.value}`))),
      ).sort(),
    [traitItems],
  );
  const traitTokenIds = useMemo(
    () =>
      trait === "all"
        ? undefined
        : traitItems
            .filter((n) => n.traits.some((t) => `${t.type}: ${t.value}` === trait))
            .map((n) => n.tokenId),
    [trait, traitItems],
  );
  const traitSummary = useMemo(
    () => summarize(statsForCollection, traitTokenIds),
    [statsForCollection, traitTokenIds],
  );

  // Exact owners via ownerOf while supply is small; activity-derived after.
  useEffect(() => {
    if (totalSupply > OWNER_SCAN_LIMIT) return;
    let cancelled = false;
    setOwnersError(false);
    fetchOwners(totalSupply, address, ownersNonce > 0)
      .then((map) => {
        if (!cancelled) setOwners(map);
      })
      .catch(() => {
        if (!cancelled) setOwnersError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [totalSupply, address, ownersNonce]);
  useEffect(() => {
    if (totalSupply <= OWNER_SCAN_LIMIT || !activity) return;
    setOwners(ownersFromActivity(activity, address));
  }, [totalSupply, activity, address]);

  const holders = useMemo(() => (owners ? holdersFromOwners(owners) : []), [owners]);

  const listingPriceOf = useCallback(
    (tokenId: number) => statsForCollection?.byToken.get(String(tokenId))?.listingPrice,
    [statsForCollection],
  );

  const filteredIds = useMemo(() => {
    let ids = Array.from({ length: totalSupply }, (_, i) => i + 1);
    if (filter === "listed") ids = ids.filter((id) => listingPriceOf(id) !== undefined);
    if (filter === "unlisted") ids = ids.filter((id) => listingPriceOf(id) === undefined);
    if (traitTokenIds) {
      const allowed = new Set(traitTokenIds);
      ids = ids.filter((id) => allowed.has(id));
    }
    const price = (id: number) => {
      const wei = listingPriceOf(id);
      return wei === undefined ? undefined : Number(formatQms(wei));
    };
    switch (sort) {
      case "price-asc":
        ids.sort((a, b) => (price(a) ?? Infinity) - (price(b) ?? Infinity) || a - b);
        break;
      case "price-desc":
        ids.sort((a, b) => (price(b) ?? -1) - (price(a) ?? -1) || a - b);
        break;
      case "rarity":
        ids.sort(
          (a, b) =>
            (ranks?.get(a) ?? Infinity) - (ranks?.get(b) ?? Infinity) || a - b,
        );
        break;
      case "token":
        ids.sort((a, b) => a - b);
        break;
    }
    return ids;
  }, [totalSupply, filter, traitTokenIds, sort, listingPriceOf, ranks]);

  const pct = (n: number) =>
    totalSupply ? ` (${((n / totalSupply) * 100).toFixed(1)}%)` : "";

  const statValue = (
    loading: boolean,
    error: boolean,
    loaded: boolean,
    value: string,
  ): string => (loading && !loaded ? "…" : error && !loaded ? "—" : value);

  const headerStats: { label: string; value: string }[] = [
    {
      label: "Floor price",
      value: statValue(
        statsLoading,
        statsError,
        statsLoaded,
        summary.floor !== undefined ? `${formatQms(summary.floor)} QMS` : "—",
      ),
    },
    {
      label: "Top offer",
      value: statValue(
        statsLoading,
        statsError,
        statsLoaded,
        summary.bestOffer !== undefined ? `${formatQms(summary.bestOffer)} QMS` : "—",
      ),
    },
    {
      label: "24h volume",
      value: statValue(
        activityLoading,
        activityError,
        Boolean(activity),
        volume ? `${formatQms(volume.volume24h)} QMS` : "—",
      ),
    },
    {
      label: "Total volume",
      value: statValue(
        activityLoading,
        activityError,
        Boolean(activity),
        volume ? `${formatQms(volume.totalVolume)} QMS` : "—",
      ),
    },
    {
      label: "Listed",
      value: statValue(
        statsLoading,
        statsError,
        statsLoaded,
        `${summary.listedCount}${pct(summary.listedCount)}`,
      ),
    },
    {
      label: "Owners",
      value: owners ? `${holders.length}${pct(holders.length)}` : ownersError ? "—" : "…",
    },
  ];

  const card = (tokenId: number) => {
    const token = statsForCollection?.byToken.get(String(tokenId));
    return (
      <NftCard
        key={tokenId}
        item={itemFor(tokenId)}
        qmsPriceUsdc={qmsPrice}
        demo={false}
        liveListingPrice={token?.listingPrice}
        liveBestOffer={token?.bestOffer}
        statsLoaded={statsLoaded}
        statsFailed={statsError && !statsLoaded}
        onSelect={(picked: CollectionItem) => setSelected(picked)}
      />
    );
  };

  return (
    <>
      <section className="collection-header">
        {info.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={info.bannerUrl}
            alt=""
            style={{
              width: "100%",
              maxHeight: 280,
              objectFit: "cover",
              borderRadius: 20,
              display: "block",
              marginBottom: 18,
            }}
          />
        )}
        <h1>{info.name}</h1>
        {info.description && <p>{info.description}</p>}
        <div className="collection-badges">
          <span className="badge-chip">{totalSupply} items</span>
          {info.symbol && <span className="badge-chip">{info.symbol}</span>}
          {(statsTruncated || activityTruncated) && (
            <span className="badge-chip">Recent only</span>
          )}
          {trait !== "all" && (
            <button
              className="badge-chip badge-chip-action"
              onClick={() => {
                setTrait("all");
                setVisibleCount(PAGE_SIZE);
              }}
            >
              Trait: {trait} ✕
            </button>
          )}
        </div>
        <div className="collection-stats stats" aria-label="Collection statistics">
          {headerStats.map((stat) => (
            <div key={stat.label} className="collection-stat stat">
              <div className="label">{stat.label}</div>
              <div className="value">{stat.value}</div>
            </div>
          ))}
        </div>
      </section>

      <MintPanel address={address} onMinted={onMinted} />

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
          </div>
          {statsLoading && !statsLoaded && <p className="muted">Loading…</p>}
          {statsError && !statsLoaded && (
            <p className="notice">Listings are unavailable right now.</p>
          )}
          {statsLoaded && listedTokenIds.length === 0 && (
            <p className="muted">No listings yet.</p>
          )}
          {listedTokenIds.length > 0 && (
            <div className="grid">{listedTokenIds.slice(0, PAGE_SIZE).map(card)}</div>
          )}
        </section>
      )}

      {tab === "items" && (
        <section aria-label="Items">
          {trait !== "all" && (
            <p>
              {trait} · floor{" "}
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
            <select
              id="filter"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as FilterKey);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="all">All items</option>
              <option value="listed">Listed</option>
              <option value="unlisted">Not listed</option>
            </select>
            <label className="muted" htmlFor="trait">
              Trait
            </label>
            <select
              id="trait"
              value={trait}
              onChange={(e) => {
                setTrait(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
            >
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
              {ranks && <option value="rarity">Rarity rank</option>}
              <option value="token">Token ID</option>
            </select>
            <span>{filteredIds.length} items</span>
          </div>
          {statsLoading && !statsLoaded && <p className="muted">Loading…</p>}
          {statsError && !statsLoaded && (
            <p className="notice">Prices are unavailable right now.</p>
          )}
          <div className="grid">{filteredIds.slice(0, visibleCount).map(card)}</div>
          {filteredIds.length === 0 && (
            <p className="muted" style={{ marginTop: 24 }}>
              {totalSupply === 0 ? "No items yet." : "No items match these filters."}
            </p>
          )}
          {(filteredIds.length > visibleCount ||
            (info.baseURI && visibleCount < totalSupply)) && (
            <p style={{ textAlign: "center", marginTop: 24 }}>
              <button
                className="btn"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              >
                Show more
              </button>
            </p>
          )}
        </section>
      )}

      {tab === "offers" && (
        <section aria-label="Offers">
          <OffersPanel
            stats={statsForCollection}
            activity={activity}
            collection={address}
            itemFor={itemFor}
            qmsPriceUsdc={qmsPrice}
            loading={statsLoading && !statsLoaded}
            error={statsError && !statsLoaded}
            onSelect={setSelected}
          />
        </section>
      )}

      {tab === "holders" && (
        <section aria-label="Holders">
          <HoldersPanel
            holders={holders}
            totalMinted={totalSupply}
            floorWei={summary.floor}
            itemFor={itemFor}
            qmsPriceUsdc={qmsPrice}
            loading={!owners && !ownersError}
            error={ownersError}
          />
        </section>
      )}

      {tab === "traits" && (
        <section aria-label="Traits">
          <TraitsPanel
            items={traitItems}
            stats={statsForCollection}
            qmsPriceUsdc={qmsPrice}
            loading={statsLoading && !statsLoaded}
            error={statsError && !statsLoaded}
            selectedTrait={trait}
            onPick={(picked) => {
              setTrait(picked);
              setVisibleCount(PAGE_SIZE);
              setTab("items");
            }}
          />
          {info.baseURI && visibleCount < totalSupply && (
            <p style={{ textAlign: "center", marginTop: 24 }}>
              <button
                className="btn"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              >
                Show more
              </button>
            </p>
          )}
        </section>
      )}

      {tab === "activity" && (
        <ActivityFeed
          qmsPriceUsdc={qmsPrice}
          collection={address}
          collectionName={info.name}
          itemFor={itemFor}
          tokenIds={traitTokenIds}
        />
      )}

      {tab === "analytics" && (
        <section aria-label="Analytics">
          <AnalyticsPanel
            activity={activity}
            collection={address}
            qmsPriceUsdc={qmsPrice}
            loading={activityLoading && !activity}
            error={activityError && !activity}
          />
        </section>
      )}

      {selected && (
        <ItemModal
          item={selected}
          collection={address}
          collectionName={info.name}
          baseURI={info.baseURI || undefined}
          qmsPriceUsdc={qmsPrice}
          onClose={() => setSelected(null)}
          onTraded={() => setOwnersNonce((n) => n + 1)}
        />
      )}
    </>
  );
}

/* ---------------- Mint ---------------- */

const PHASE_LABELS = ["Closed", "Allowlist", "Public"] as const;

interface MintLive {
  totalMinted: number;
  maxSupply: number;
  mintPriceWei: bigint;
  maxPerWallet: number;
  phase: number;
  paused: boolean;
  /** Unix seconds; 0/undefined = no schedule (or older contract). */
  mintStartsAt?: number;
}

/**
 * Generic mint panel: phase/paused/supply/price/max-per-wallet all read
 * from the collection contract. Allowlist phase is honestly disabled
 * (no proof service yet). The per-wallet check uses balanceOf as an
 * approximation of already-minted count — transfers can shift it, and
 * the contract remains the final word.
 */
function MintPanel({
  address,
  onMinted,
}: {
  address: Address;
  onMinted: () => Promise<void>;
}) {
  const { address: wallet, onQms, walletClient, connect, refreshBalances } = useWallet();
  const [live, setLive] = useState<MintLive>();
  const [owned, setOwned] = useState<number>();
  const [loadError, setLoadError] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [confirmPrice, setConfirmPrice] = useState<bigint>();
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(
      () => setNowSeconds(Math.floor(Date.now() / 1000)),
      30_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    const read = <T extends "totalSupply" | "maxSupply" | "mintPrice" | "maxPerWallet" | "phase" | "paused">(
      functionName: T,
    ) => publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName });
    try {
      const [totalMinted, maxSupply, mintPriceWei, maxPerWallet, phase, paused, mintStartsAt] =
        await Promise.all([
          read("totalSupply"),
          read("maxSupply"),
          read("mintPrice"),
          read("maxPerWallet"),
          read("phase"),
          read("paused"),
          // Older collections (Genesis) have no schedule function.
          publicClient
            .readContract({ address, abi: qimisyuCollectionAbi, functionName: "mintStartsAt" })
            .catch(() => undefined),
        ]);
      setLive({
        totalMinted: Number(totalMinted),
        maxSupply: Number(maxSupply),
        mintPriceWei,
        maxPerWallet: Number(maxPerWallet),
        phase: Number(phase),
        paused,
        mintStartsAt: mintStartsAt === undefined ? undefined : Number(mintStartsAt),
      });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
    if (wallet) {
      try {
        const balance = await publicClient.readContract({
          address,
          abi: qimisyuCollectionAbi,
          functionName: "balanceOf",
          args: [wallet],
        });
        setOwned(Number(balance));
      } catch {
        setOwned(undefined);
      }
    } else {
      setOwned(undefined);
    }
  }, [address, wallet]);

  useEffect(() => {
    void load();
  }, [load]);

  const soldOut = Boolean(live && live.maxSupply > 0 && live.totalMinted >= live.maxSupply);
  const upcoming = Boolean(
    live && live.phase === 2 && !live.paused && !soldOut &&
      live.mintStartsAt && live.mintStartsAt > nowSeconds,
  );
  const remaining = live ? Math.max(0, live.maxSupply - live.totalMinted) : 0;
  const walletRemaining =
    live && live.maxPerWallet > 0
      ? Math.max(0, live.maxPerWallet - (owned ?? 0))
      : undefined;
  const maxQuantity = live ? Math.min(remaining, walletRemaining ?? remaining) : 0;
  const quantityNumber = Number(quantity);
  const quantityValid =
    Number.isInteger(quantityNumber) && quantityNumber >= 1 && quantityNumber <= maxQuantity;
  const totalWei =
    live && Number.isInteger(quantityNumber) && quantityNumber >= 1
      ? live.mintPriceWei * BigInt(quantityNumber)
      : undefined;

  async function handleMint() {
    if (!live || !walletClient) return;
    setError(undefined);
    setNotice(undefined);
    if (!quantityValid) {
      setError(
        maxQuantity > 0
          ? `Choose between 1 and ${maxQuantity}.`
          : "Nothing left to mint for this wallet.",
      );
      return;
    }
    setBusy(true);
    try {
      // Re-read mint terms at click time; never charge a changed price
      // without an explicit second confirmation.
      const [mintPriceWei, phase, paused, totalMinted, maxSupply, mintStartsAt] = await Promise.all([
        publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "mintPrice" }),
        publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "phase" }),
        publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "paused" }),
        publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "totalSupply" }),
        publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "maxSupply" }),
        publicClient
          .readContract({ address, abi: qimisyuCollectionAbi, functionName: "mintStartsAt" })
          .catch(() => undefined),
      ]);
      const fresh: MintLive = {
        ...live,
        mintPriceWei,
        phase: Number(phase),
        paused,
        mintStartsAt: mintStartsAt === undefined ? undefined : Number(mintStartsAt),
        totalMinted: Number(totalMinted),
        maxSupply: Number(maxSupply),
      };
      setLive(fresh);
      const freshUpcoming = Boolean(
        fresh.mintStartsAt && fresh.mintStartsAt > Math.floor(Date.now() / 1000),
      );
      if (paused || fresh.phase !== 2 || freshUpcoming || fresh.totalMinted >= fresh.maxSupply) {
        setConfirmPrice(undefined);
        setNotice(
          paused
            ? "Minting is paused right now."
            : fresh.phase === 1
              ? "Minting is allowlist only right now."
              : fresh.phase !== 2
                ? "Minting is closed right now."
                : freshUpcoming
                  ? `Mint opens ${formatMintStart(fresh.mintStartsAt!)}.`
                  : "This collection is sold out.",
        );
        return;
      }
      if (mintPriceWei !== live.mintPriceWei && confirmPrice !== mintPriceWei) {
        setConfirmPrice(mintPriceWei);
        setNotice(
          `Mint price changed to ${formatQms(mintPriceWei)} QMS. Confirm to mint at the new price.`,
        );
        return;
      }
      setStatus("Confirm the mint in your wallet…");
      const hash = await writeWithGasBuffer(walletClient, {
        address,
        abi: qimisyuCollectionAbi as never,
        functionName: "mint",
        // Public phase needs no Merkle proof; allowlist stays disabled.
        args: [BigInt(quantityNumber), []],
        value: mintPriceWei * BigInt(quantityNumber),
      } as never);
      setTxs((prev) => [...prev, { label: "Mint transaction", hash }]);
      setStatus("Mint submitted — waiting for confirmation…");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      setStatus("Mint confirmed. Waiting for finality…");
      const finalized = await waitForFinalized(receipt.blockNumber);
      setStatus(finalized ? "Mint finalized ✓" : "Mint confirmed.");
      setConfirmPrice(undefined);
      await refreshBalances();
      await load();
      void refreshMarketStats().catch(() => undefined);
      void refreshActivity([address]).catch(() => undefined);
      await onMinted();
    } catch (err) {
      setError(friendlyError(err, "Mint failed. Please try again."));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Mint" style={{ marginTop: 10 }}>
      <h2>Mint</h2>
      {loadError && !live ? (
        <>
          <p className="notice">Mint is unavailable right now.</p>
          <button className="btn btn-ghost" onClick={() => void load()}>
            Retry
          </button>
        </>
      ) : !live ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <div className="kv">
            <div>
              <div className="label">Phase</div>
              <strong>{upcoming ? "Upcoming" : (PHASE_LABELS[live.phase] ?? "Unknown")}</strong>
              {live.paused && <span className="muted"> · paused</span>}
              {upcoming && (
                <span className="muted">
                  {" "}· opens {formatMintStart(live.mintStartsAt!)} ({formatCountdown(live.mintStartsAt!, nowSeconds)})
                </span>
              )}
            </div>
            <div>
              <div className="label">Price</div>
              <strong>{formatQms(live.mintPriceWei)} QMS</strong>
            </div>
            <div>
              <div className="label">Max per wallet</div>
              <strong>{live.maxPerWallet > 0 ? live.maxPerWallet : "—"}</strong>
            </div>
            <div>
              <div className="label">Minted</div>
              <strong>
                {live.totalMinted.toLocaleString()} / {live.maxSupply.toLocaleString()}
              </strong>
            </div>
          </div>
          <div className="progress" aria-label="Mint progress">
            <div
              style={{
                width: `${live.maxSupply ? Math.min(100, (live.totalMinted / live.maxSupply) * 100) : 0}%`,
              }}
            />
          </div>

          <div className="toolbar">
            <label className="muted" htmlFor="mint-quantity">
              Quantity
            </label>
            <input
              id="mint-quantity"
              type="number"
              min={1}
              max={maxQuantity > 0 ? maxQuantity : undefined}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              style={{ width: 90 }}
            />
            {soldOut ? (
              <button className="btn" disabled>
                Sold out
              </button>
            ) : live.paused ? (
              <button className="btn" disabled>
                Paused
              </button>
            ) : live.phase === 0 ? (
              <button className="btn" disabled>
                Mint closed
              </button>
            ) : live.phase === 1 ? (
              <button className="btn" disabled>
                Allowlist only
              </button>
            ) : upcoming ? (
              <button className="btn" disabled>
                Opens {formatCountdown(live.mintStartsAt!, nowSeconds)}
              </button>
            ) : !wallet ? (
              <button className="btn btn-primary" onClick={() => void connect()}>
                Connect Wallet
              </button>
            ) : !onQms ? (
              <span className="notice">Switch to QMS Testnet to mint.</span>
            ) : walletRemaining === 0 ? (
              <button className="btn" disabled>
                Wallet limit reached
              </button>
            ) : (
              <button
                className="btn btn-primary"
                disabled={busy || !quantityValid}
                onClick={() => void handleMint()}
              >
                {confirmPrice !== undefined && confirmPrice === live.mintPriceWei
                  ? `Confirm mint${totalWei !== undefined ? ` · ${formatQms(totalWei)} QMS` : ""}`
                  : `Mint${totalWei !== undefined ? ` · ${formatQms(totalWei)} QMS` : ""}`}
              </button>
            )}
          </div>
          {notice && <p className="notice">{notice}</p>}
          {error && <p className="notice notice-error">{error}</p>}
          {status && <p className="notice notice-ok">{status}</p>}
          <TxLinks txs={txs} />
        </>
      )}
    </section>
  );
}
