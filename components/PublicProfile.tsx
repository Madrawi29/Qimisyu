"use client";

/**
 * Public profile (/user/<name>) plus the shared cross-collection
 * profile data used by app/profile/page.tsx.
 *
 * Items, listings, offers and created collections span EVERY
 * collection from lib/collections.ts fetchCollections() — not just
 * Genesis. The wallet address behind a username is used for reads
 * only and never rendered; unnamed users are "Collector".
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { ActivityFeed } from "@/components/ActivityFeed";
import { nftFor } from "@/components/CollectionPanels";
import { CollectionArt, collectionHue } from "@/components/LaunchDashboard";
import { ItemModal } from "@/components/ItemModal";
import { NftArt } from "@/components/NftArt";
import type { CollectionItem } from "@/components/NftCard";
import { UserAvatar } from "@/components/UserBadge";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  collectionHref,
  fetchCollections,
  isGenesis,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import {
  fetchMarketStats,
  formatQms,
  refreshMarketStats,
  type CollectionStats,
} from "@/lib/marketStats";
import {
  fetchCollectionMetadata,
  type NftMetadata,
} from "@/lib/metadata";
import { publicClient } from "@/lib/config";
import { resolveName, useProfile, validateUsername } from "@/lib/profiles";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useWallet } from "@/lib/wallet";

/** Honest caps: per collection and across all collections. */
const PER_COLLECTION_LIMIT = 100;
const TOTAL_LIMIT = 200;

export interface OwnedItem {
  collection: CollectionInfo;
  tokenId: number;
  metadata?: NftMetadata;
}

export interface MarketEntry {
  collection?: CollectionInfo;
  collectionAddress: Address;
  tokenId: number;
  amountWei: bigint;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

export interface OwnedCollectionsState {
  collections: CollectionInfo[];
  items: OwnedItem[];
  /** Exact total across collections (before display caps). */
  total: number;
  loading: boolean;
  /** Nothing could be loaded. */
  error: boolean;
  /** Some collections could not be read; shown items may be incomplete. */
  partial: boolean;
  retry: () => void;
}

/**
 * Owned items across all collections: balanceOf +
 * tokenOfOwnerByIndex per collection, capped honestly, with metadata
 * art/names where the collection has a baseURI.
 */
export function useOwnedCollections(
  address: Address | undefined,
): OwnedCollectionsState {
  const [state, setState] = useState<
    Omit<OwnedCollectionsState, "retry">
  >({ collections: [], items: [], total: 0, loading: true, error: false, partial: false });
  const [reloadKey, setReloadKey] = useState(0);
  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!address) {
      setState({
        collections: [],
        items: [],
        total: 0,
        loading: false,
        error: false,
        partial: false,
      });
      return;
    }
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: false }));
    void (async () => {
      let collections: CollectionInfo[] = [];
      try {
        collections =
          reloadKey > 0 ? await refreshCollections() : await fetchCollections();
        const balances = await mapWithConcurrency(collections, 8, async (info) =>
          Number(
            await publicClient.readContract({
              address: info.address,
              abi: qimisyuCollectionAbi,
              functionName: "balanceOf",
              args: [address],
            }),
          ),
        );
        let total = 0;
        let partial = false;
        const wanted: { info: CollectionInfo; count: number }[] = [];
        let remaining = TOTAL_LIMIT;
        collections.forEach((info, i) => {
          const result = balances[i];
          if (result.status === "rejected") {
            partial = true;
            return;
          }
          total += result.value;
          const take = Math.min(result.value, PER_COLLECTION_LIMIT, remaining);
          if (take > 0) {
            wanted.push({ info, count: take });
            remaining -= take;
          }
        });
        if (collections.length > 0 && balances.every((b) => b.status === "rejected")) {
          throw new Error("Could not read collections.");
        }

        const tasks = wanted.flatMap(({ info, count }) =>
          Array.from({ length: count }, (_, index) => ({ info, index })),
        );
        const tokenResults = await mapWithConcurrency(tasks, 8, async ({ info, index }) => {
          const tokenId = await publicClient.readContract({
            address: info.address,
            abi: qimisyuCollectionAbi,
            functionName: "tokenOfOwnerByIndex",
            args: [address, BigInt(index)],
          });
          return { collection: info, tokenId: Number(tokenId) } satisfies OwnedItem;
        });
        const items: OwnedItem[] = [];
        for (const result of tokenResults) {
          if (result.status === "fulfilled") items.push(result.value);
          else partial = true;
        }
        const order = new Map(collections.map((c, i) => [c.address.toLowerCase(), i]));
        items.sort(
          (a, b) =>
            (order.get(a.collection.address.toLowerCase()) ?? 0) -
              (order.get(b.collection.address.toLowerCase()) ?? 0) ||
            a.tokenId - b.tokenId,
        );

        // Metadata names/art per collection (Genesis has none on-chain).
        const byCollection = new Map<string, OwnedItem[]>();
        for (const item of items) {
          const key = item.collection.address.toLowerCase();
          byCollection.set(key, [...(byCollection.get(key) ?? []), item]);
        }
        await Promise.all(
          [...byCollection.values()].map(async (group) => {
            const info = group[0].collection;
            if (!info.baseURI) return;
            const metadata = await fetchCollectionMetadata(
              info.baseURI,
              group.map((i) => i.tokenId),
            ).catch(() => new Map<number, NftMetadata>());
            for (const item of group) item.metadata = metadata.get(item.tokenId);
          }),
        );

        if (!cancelled) {
          setState({ collections, items, total, loading: false, error: false, partial });
        }
      } catch {
        if (!cancelled) {
          // Keep the directory (created collections still render) even
          // when item reads fail; retry re-reads everything.
          setState({
            collections,
            items: [],
            total: 0,
            loading: false,
            error: true,
            partial: false,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, reloadKey]);

  return { ...state, retry };
}

export interface LiveMarketStatsState {
  stats?: Map<string, CollectionStats>;
  loading: boolean;
  error: boolean;
  retry: () => void;
}

/** Marketplace stats with an explicit retry (cache clears on failure). */
export function useLiveMarketStats(): LiveMarketStatsState {
  const [state, setState] = useState<Omit<LiveMarketStatsState, "retry">>({
    loading: true,
    error: false,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: false }));
    (reloadKey > 0 ? refreshMarketStats() : fetchMarketStats())
      .then((stats) => {
        if (!cancelled) setState({ stats, loading: false, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return { ...state, retry };
}

/** The user's active listings and offers made, across all collections. */
export function userMarketEntries(
  stats: Map<string, CollectionStats> | undefined,
  collections: CollectionInfo[],
  address: string | undefined,
): { listings: MarketEntry[]; offers: MarketEntry[] } {
  const listings: MarketEntry[] = [];
  const offers: MarketEntry[] = [];
  if (!stats || !address) return { listings, offers };
  const me = address.toLowerCase();
  const byAddress = new Map(collections.map((c) => [c.address.toLowerCase(), c]));
  for (const entry of stats.values()) {
    const collection = byAddress.get(entry.collection.toLowerCase());
    for (const token of entry.byToken.values()) {
      if (
        token.listingPrice !== undefined &&
        token.seller?.toLowerCase() === me
      ) {
        listings.push({
          collection,
          collectionAddress: entry.collection,
          tokenId: Number(token.tokenId),
          amountWei: token.listingPrice,
        });
      }
      for (const offer of token.offers) {
        if (offer.buyer.toLowerCase() === me) {
          offers.push({
            collection,
            collectionAddress: entry.collection,
            tokenId: Number(token.tokenId),
            amountWei: offer.amount,
          });
        }
      }
    }
  }
  const sort = (a: MarketEntry, b: MarketEntry) =>
    (a.collection?.name ?? "").localeCompare(b.collection?.name ?? "") ||
    a.tokenId - b.tokenId;
  listings.sort(sort);
  offers.sort(sort);
  return { listings, offers };
}

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

function itemDisplayName(
  collection: CollectionInfo | undefined,
  tokenId: number,
  metadata?: NftMetadata,
): string {
  if (metadata?.name) return metadata.name;
  if (collection && isGenesis(collection.address)) return nftFor(tokenId).name;
  return `${collection?.name ?? "Collection"} #${tokenId}`;
}

interface SelectedProfileItem {
  collectionAddress: Address;
  collectionName: string;
  baseURI?: string;
  item: CollectionItem;
}

function hueFor(collectionAddress: Address, tokenId: number): number {
  return isGenesis(collectionAddress)
    ? nftFor(tokenId).hue
    : (collectionHue(collectionAddress) + tokenId * 47) % 360;
}

function ItemCard({
  onSelect,
  name,
  collectionName,
  imageUrl,
  tokenId,
  hue,
  priceLine,
  offerLine,
}: {
  onSelect: () => void;
  name: string;
  collectionName: string;
  imageUrl?: string;
  tokenId: number;
  hue: number;
  priceLine: string;
  offerLine?: string;
}) {
  return (
    <button type="button" onClick={onSelect} className="nft-card" style={{ display: "block", width: "100%", color: "inherit" }}>
      <div className="nft-art">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        ) : (
          <NftArt tokenId={tokenId} hue={hue} />
        )}
      </div>
      <div className="nft-body">
        <div className="nft-name">{name}</div>
        <div className="muted">{collectionName}</div>
        <div className="nft-price">{priceLine}</div>
        {offerLine && <div className="nft-best-offer">{offerLine}</div>}
      </div>
    </button>
  );
}

export function OwnedItemCard({
  item,
  stats,
  statsLoading,
  statsError,
  onSelect,
}: {
  item: OwnedItem;
  stats: Map<string, CollectionStats> | undefined;
  statsLoading: boolean;
  statsError: boolean;
  onSelect: (selected: SelectedProfileItem) => void;
}) {
  const token = stats
    ?.get(item.collection.address.toLowerCase())
    ?.byToken.get(String(item.tokenId));
  // Stats loaded but this token/collection absent = honestly not
  // listed, never "Loading…" forever.
  const priceLine = statsLoading
    ? "Loading…"
    : statsError
      ? "Price unavailable"
      : token?.listingPrice !== undefined
        ? `${formatQms(token.listingPrice)} QMS`
        : "Not listed";
  return (
    <ItemCard
      onSelect={() =>
        onSelect({
          collectionAddress: item.collection.address,
          collectionName: item.collection.name,
          baseURI: item.collection.baseURI || undefined,
          item: {
            tokenId: item.tokenId,
            name: itemDisplayName(item.collection, item.tokenId, item.metadata),
            imageUrl: item.metadata?.imageUrl,
            hue: hueFor(item.collection.address, item.tokenId),
            traits:
              item.metadata?.attributes.map((a) => ({
                type: a.trait_type,
                value: String(a.value),
              })) ??
              (isGenesis(item.collection.address) ? nftFor(item.tokenId).traits : []),
          },
        })
      }
      name={itemDisplayName(item.collection, item.tokenId, item.metadata)}
      collectionName={item.collection.name}
      imageUrl={item.metadata?.imageUrl}
      tokenId={item.tokenId}
      hue={hueFor(item.collection.address, item.tokenId)}
      priceLine={priceLine}
      offerLine={
        !statsLoading && !statsError && token?.bestOffer !== undefined
          ? `Best offer ${formatQms(token.bestOffer)} QMS`
          : undefined
      }
    />
  );
}

export function MarketEntryCard({
  entry,
  kind,
  onSelect,
}: {
  entry: MarketEntry;
  kind: "listing" | "offer";
  onSelect: (selected: SelectedProfileItem) => void;
}) {
  return (
    <ItemCard
      onSelect={() =>
        onSelect({
          collectionAddress: entry.collectionAddress,
          collectionName: entry.collection?.name ?? "Collection",
          baseURI: entry.collection?.baseURI || undefined,
          item: {
            tokenId: entry.tokenId,
            name: itemDisplayName(entry.collection, entry.tokenId),
            hue: hueFor(entry.collectionAddress, entry.tokenId),
            traits:
              entry.collection && isGenesis(entry.collection.address)
                ? nftFor(entry.tokenId).traits
                : [],
          },
        })
      }
      name={itemDisplayName(entry.collection, entry.tokenId)}
      collectionName={entry.collection?.name ?? "Collection"}
      tokenId={entry.tokenId}
      hue={hueFor(entry.collectionAddress, entry.tokenId)}
      priceLine={`${kind === "listing" ? "Listed" : "Your offer"} ${formatQms(entry.amountWei)} QMS`}
    />
  );
}

export function CreatedCollections({
  collections,
  address,
  manage,
}: {
  collections: CollectionInfo[];
  address: string | undefined;
  /** Show the Launch dashboard link (own profile only). */
  manage: boolean;
}) {
  const created = address
    ? collections.filter((c) => c.owner.toLowerCase() === address.toLowerCase())
    : [];
  if (created.length === 0) return null;
  return (
    <section className="section">
      <h2>Collections created</h2>
      <div className="grid">
        {created.map((info) => (
          <article key={info.address.toLowerCase()} className="directory-card">
            <div className="directory-art">
              <CollectionArt info={info} />
              {info.featured && (
                <span className="badge" style={{ left: 10 }}>
                  Featured
                </span>
              )}
            </div>
            <div className="directory-body">
              <div className="directory-name">
                {info.name}
                {info.symbol && <span className="muted"> · {info.symbol}</span>}
              </div>
              <div className="mint-progress-label">
                {info.totalSupply.toLocaleString()}
                {info.maxSupply > 0 ? ` / ${info.maxSupply.toLocaleString()}` : ""} minted
              </div>
              <div className="hero-actions" style={{ marginTop: 14 }}>
                <Link className="btn btn-primary" href={collectionHref(info)}>
                  View collection
                </Link>
                {manage && (
                  <Link className="btn" href="/launch#manage">
                    Manage
                  </Link>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function OwnedItemsSection({
  owned,
  statsState,
}: {
  owned: OwnedCollectionsState;
  statsState: LiveMarketStatsState;
}) {
  const [selected, setSelected] = useState<SelectedProfileItem | null>(null);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Owned</h2>
        {(owned.error || owned.partial) && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              owned.retry();
              statsState.retry();
            }}
          >
            Try again
          </button>
        )}
      </div>
      {owned.loading && owned.items.length === 0 ? (
        <p className="muted">Loading…</p>
      ) : owned.error ? (
        <p className="notice">Items are unavailable right now.</p>
      ) : owned.items.length === 0 ? (
        <p className="muted">No items yet.</p>
      ) : (
        <>
          {owned.partial && (
            <p className="notice">Some collections could not be read.</p>
          )}
          <div className="grid">
            {owned.items.map((item) => (
              <OwnedItemCard
                key={`${item.collection.address.toLowerCase()}-${item.tokenId}`}
                item={item}
                stats={statsState.stats}
                statsLoading={statsState.loading}
                statsError={statsState.error}
                onSelect={setSelected}
              />
            ))}
          </div>
          {owned.total > owned.items.length && (
            <p className="muted">
              Showing {owned.items.length} of {owned.total} items.
            </p>
          )}
        </>
      )}
      {selected && (
        <ItemModal
          item={selected.item}
          collection={selected.collectionAddress}
          collectionName={selected.collectionName}
          baseURI={selected.baseURI}
          onClose={() => setSelected(null)}
          onTraded={() => {
            owned.retry();
            statsState.retry();
          }}
        />
      )}
    </section>
  );
}

export function ListedOffersSection({
  listings,
  offers,
  statsState,
}: {
  listings: MarketEntry[];
  offers: MarketEntry[];
  statsState: LiveMarketStatsState;
}) {
  const [selected, setSelected] = useState<SelectedProfileItem | null>(null);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Listed &amp; offers</h2>
        {statsState.error && (
          <button className="btn btn-ghost" onClick={statsState.retry}>
            Try again
          </button>
        )}
      </div>
      {statsState.loading ? (
        <p className="muted">Loading…</p>
      ) : statsState.error ? (
        <p className="notice">Listings and offers are unavailable right now.</p>
      ) : listings.length === 0 && offers.length === 0 ? (
        <p className="muted">No listings or offers yet.</p>
      ) : (
        <>
          <p>
            {listings.length} listing{listings.length === 1 ? "" : "s"} ·{" "}
            {offers.length} offer{offers.length === 1 ? "" : "s"}
          </p>
          <div className="grid">
            {listings.map((entry) => (
              <MarketEntryCard
                key={`listing-${entry.collectionAddress.toLowerCase()}-${entry.tokenId}`}
                entry={entry}
                kind="listing"
                onSelect={setSelected}
              />
            ))}
            {offers.map((entry) => (
              <MarketEntryCard
                key={`offer-${entry.collectionAddress.toLowerCase()}-${entry.tokenId}`}
                entry={entry}
                kind="offer"
                onSelect={setSelected}
              />
            ))}
          </div>
        </>
      )}
      {selected && (
        <ItemModal
          item={selected.item}
          collection={selected.collectionAddress}
          collectionName={selected.collectionName}
          baseURI={selected.baseURI}
          onClose={() => setSelected(null)}
          onTraded={() => statsState.retry()}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Public profile page                                                 */
/* ------------------------------------------------------------------ */

type Resolution =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "found"; address: Address };

export function PublicProfile({ name }: { name: string }) {
  const { address: connected } = useWallet();
  const [resolution, setResolution] = useState<Resolution>({ kind: "loading" });
  const [resolveKey, setResolveKey] = useState(0);
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();

  const ownerAddress = resolution.kind === "found" ? resolution.address : undefined;
  const profile = useProfile(ownerAddress);
  const displayName = profile?.name || name;
  const isSelf = Boolean(
    connected && ownerAddress && connected.toLowerCase() === ownerAddress.toLowerCase(),
  );
  const owned = useOwnedCollections(ownerAddress);
  const statsState = useLiveMarketStats();
  const { listings, offers } = useMemo(
    () => userMarketEntries(statsState.stats, owned.collections, ownerAddress),
    [statsState.stats, owned.collections, ownerAddress],
  );

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (validateUsername(name)) {
      setResolution({ kind: "not-found" });
      return;
    }
    let cancelled = false;
    setResolution({ kind: "loading" });
    resolveName(name)
      .then((owner) => {
        if (cancelled) return;
        setResolution(owner ? { kind: "found", address: owner } : { kind: "not-found" });
      })
      .catch(() => {
        if (!cancelled) setResolution({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [name, resolveKey]);

  if (resolution.kind === "loading") {
    return (
      <section className="hero">
        <h1>{name}</h1>
        <p className="muted">Loading…</p>
      </section>
    );
  }

  if (resolution.kind === "not-found") {
    return (
      <section className="hero">
        <h1>No user named “{name}”.</h1>
        <div className="hero-actions">
          <Link className="btn btn-primary" href="/profile">
            Claim your username
          </Link>
          <Link className="btn btn-ghost" href="/marketplace">
            Browse marketplace
          </Link>
        </div>
      </section>
    );
  }

  if (resolution.kind === "error") {
    return (
      <section className="hero">
        <h1>{name}</h1>
        <p className="notice">This profile is unavailable right now.</p>
        <div className="hero-actions">
          <button className="btn" onClick={() => setResolveKey((k) => k + 1)}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="profile-head">
        <UserAvatar avatar={profile?.avatar} seed={displayName} size={96} alt={displayName} />
        <div className="profile-head-text">
          <h1>{displayName}</h1>
          {isSelf && (
            <p style={{ margin: 0 }}>
              <Link href="/profile">Edit your profile</Link>
            </p>
          )}
        </div>
      </section>

      <section className="stats" aria-label={`${displayName} statistics`}>
        <div className="stat">
          <div className="label">Items</div>
          <div className="value">
            {owned.loading ? "…" : owned.error ? "—" : owned.total}
          </div>
        </div>
        <div className="stat">
          <div className="label">Listed</div>
          <div className="value">
            {statsState.loading ? "…" : statsState.error ? "—" : listings.length}
          </div>
        </div>
        <div className="stat">
          <div className="label">Offers</div>
          <div className="value">
            {statsState.loading ? "…" : statsState.error ? "—" : offers.length}
          </div>
        </div>
      </section>

      <OwnedItemsSection owned={owned} statsState={statsState} />
      <ListedOffersSection listings={listings} offers={offers} statsState={statsState} />
      <CreatedCollections
        collections={owned.collections}
        address={ownerAddress}
        manage={isSelf}
      />

      <ActivityFeed qmsPriceUsdc={qmsPrice} address={ownerAddress} scopeLabel={displayName} />
    </>
  );
}
