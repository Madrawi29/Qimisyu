import type { Address } from "viem";
import { qimisyuCollectionAbi } from "./abis";
import type { ActivityItem } from "./activity";
import { QIMISYU_CONTRACTS, publicClient } from "./config";

/**
 * OpenSea-style collection insights derived from live activity + chain
 * reads: volume, owners/holders, analytics time series, trait rarity.
 *
 * Volume counts real sales only (Sold + OfferAccepted events) and can
 * be restricted to one collection — a collection page must never show
 * another collection's volume. Holders prefer exact ownerOf reads for
 * every minted token; the activity-derived fallback is only for very
 * large supplies. Every replay/dedupe key includes the collection
 * address, so identical tokenIds across collections never collide.
 */

export const SALE_TYPES = ["sale", "offer-accepted"] as const;

export function isSale(item: ActivityItem): boolean {
  return item.type === "sale" || item.type === "offer-accepted";
}

function inCollection(item: ActivityItem, collection?: string): boolean {
  return !collection || item.collection.toLowerCase() === collection.toLowerCase();
}

export interface VolumeStats {
  /** Sale volume in the last 24 hours, wei. */
  volume24h: bigint;
  /** All sale volume visible in the activity window, wei. */
  totalVolume: bigint;
  sales24h: number;
  totalSales: number;
}

/**
 * Sale volume, optionally for one collection only:
 * volumeStats(items), volumeStats(items, nowMs),
 * volumeStats(items, collectionAddress) or
 * volumeStats(items, nowMs, collectionAddress).
 */
export function volumeStats(
  items: ActivityItem[],
  nowOrCollection?: number | string,
  collectionArg?: string,
): VolumeStats {
  const now = typeof nowOrCollection === "number" ? nowOrCollection : Date.now();
  const collection =
    collectionArg ?? (typeof nowOrCollection === "string" ? nowOrCollection : undefined);
  const dayAgo = now - 24 * 60 * 60 * 1000;
  let volume24h = 0n;
  let totalVolume = 0n;
  let sales24h = 0;
  let totalSales = 0;
  for (const item of items) {
    if (!isSale(item) || item.priceWei === undefined) continue;
    if (!inCollection(item, collection)) continue;
    totalVolume += item.priceWei;
    totalSales += 1;
    if (item.timestamp.getTime() >= dayAgo) {
      volume24h += item.priceWei;
      sales24h += 1;
    }
  }
  return { volume24h, totalVolume, sales24h, totalSales };
}

/**
 * tokenId (string) -> current owner for ONE collection, from its newest
 * ownership event. Defaults to Genesis (the historical caller), so
 * other collections' mints/sales never pollute Genesis holders; pass
 * the collection address for any other collection.
 */
export function ownersFromActivity(
  items: ActivityItem[],
  collection: string | undefined = QIMISYU_CONTRACTS.genesisCollection,
): Map<string, Address> {
  const owners = new Map<string, Address>();
  // items are newest first; first ownership event per token wins.
  for (const item of items) {
    if (!inCollection(item, collection)) continue;
    const key = item.tokenId.toString();
    if (owners.has(key)) continue;
    if (
      (item.type === "mint" || item.type === "transfer" || isSale(item)) &&
      item.to
    ) {
      owners.set(key, item.to);
    }
  }
  return owners;
}

export interface Holder {
  address: Address;
  tokenIds: number[];
}

export function holdersFromOwners(owners: Map<string, Address>): Holder[] {
  const byWallet = new Map<string, Holder>();
  for (const [tokenId, address] of owners) {
    const key = address.toLowerCase();
    let holder = byWallet.get(key);
    if (!holder) {
      holder = { address, tokenIds: [] };
      byWallet.set(key, holder);
    }
    holder.tokenIds.push(Number(tokenId));
  }
  const holders = [...byWallet.values()];
  for (const h of holders) h.tokenIds.sort((a, b) => a - b);
  holders.sort((a, b) => b.tokenIds.length - a.tokenIds.length);
  return holders;
}

/** Above this many minted tokens, ownerOf-per-token gets too heavy. */
export const OWNER_SCAN_LIMIT = 500;

const ownersCache = new Map<string, Promise<Map<string, Address>>>();

/**
 * Exact current owners via ownerOf for tokenIds 1..totalMinted of one
 * collection (Genesis by default). Cached per collection + supply, so
 * a new mint (supply change) naturally rescans.
 */
export function fetchOwners(
  totalMinted: number,
  collection: Address | undefined = QIMISYU_CONTRACTS.genesisCollection,
  force = false,
): Promise<Map<string, Address>> {
  if (!collection) return Promise.reject(new Error("Collection not configured."));
  const cacheKey = `${collection.toLowerCase()}:${totalMinted}`;
  const cached = ownersCache.get(cacheKey);
  if (cached && !force) return cached;
  const promise = (async () => {
    const owners = new Map<string, Address>();
    const ids = Array.from({ length: totalMinted }, (_, i) => i + 1);
    let next = 0;
    async function worker() {
      while (next < ids.length) {
        const id = ids[next++];
        try {
          const owner = await publicClient.readContract({
            address: collection,
            abi: qimisyuCollectionAbi,
            functionName: "ownerOf",
            args: [BigInt(id)],
          });
          owners.set(String(id), owner as Address);
        } catch {
          // Burned / nonexistent token: skip rather than fail the tab.
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(10, ids.length) }, worker));
    return owners;
  })().catch((err) => {
    ownersCache.delete(cacheKey);
    throw err;
  });
  ownersCache.set(cacheKey, promise);
  return promise;
}

/* ------------------------------------------------------------------ */
/* Trait rarity from real metadata attributes                          */
/* ------------------------------------------------------------------ */

export interface TraitCarrier {
  tokenId: number;
  traits: { type: string; value: string }[];
}

/**
 * Rarity rank per token from trait frequency across the given items
 * (score = sum of 1/frequency over the token's traits; rank 1 is
 * rarest). Only meaningful when `items` covers (nearly) the whole
 * collection's real metadata — callers must not present ranks computed
 * from partial or invented traits as fact.
 */
export function rarityRanks(items: TraitCarrier[]): Map<number, number> {
  const frequency = new Map<string, number>();
  for (const item of items) {
    for (const trait of item.traits) {
      const key = `${trait.type}:${trait.value}`;
      frequency.set(key, (frequency.get(key) ?? 0) + 1);
    }
  }
  const scored = items
    .filter((item) => item.traits.length > 0)
    .map((item) => ({
      tokenId: item.tokenId,
      score: item.traits.reduce(
        (sum, trait) => sum + 1 / (frequency.get(`${trait.type}:${trait.value}`) ?? 1),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score || a.tokenId - b.tokenId);
  const ranks = new Map<number, number>();
  scored.forEach((entry, index) => ranks.set(entry.tokenId, index + 1));
  return ranks;
}

export type RangeKey = "1h" | "1d" | "7d" | "30d" | "all";

export const RANGES: { key: RangeKey; label: string; ms?: number }[] = [
  { key: "1h", label: "1h", ms: 60 * 60 * 1000 },
  { key: "1d", label: "1d", ms: 24 * 60 * 60 * 1000 },
  { key: "7d", label: "7d", ms: 7 * 24 * 60 * 60 * 1000 },
  { key: "30d", label: "30d", ms: 30 * 24 * 60 * 60 * 1000 },
  { key: "all", label: "All" },
];

export interface SeriesPoint {
  time: number;
  value: number;
}

export interface Analytics {
  volumeQms: number;
  sales: number;
  /** Current floor in QMS within the window replay, when known. */
  floorQms?: number;
  volumeSeries: SeriesPoint[];
  salesSeries: SeriesPoint[];
  floorSeries: SeriesPoint[];
}

const BUCKETS = 24;

/**
 * Analytics for one range, optionally restricted to one collection.
 * Volume/sales are bucketed sale events. Floor is replayed from
 * listing events (list sets a price; cancel/sale/offer-accepted
 * removes it), keyed by collection + tokenId, so the line only ever
 * shows floors that really existed — sparse data stays sparse.
 */
export function analyticsFor(
  items: ActivityItem[],
  range: RangeKey,
  now = Date.now(),
  collection?: string,
): Analytics {
  const scoped = collection ? items.filter((item) => inCollection(item, collection)) : items;
  const rangeMs = RANGES.find((r) => r.key === range)?.ms;
  const chronological = [...scoped].sort(
    (a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex,
  );
  const start = rangeMs
    ? now - rangeMs
    : chronological.length
      ? chronological[0].timestamp.getTime()
      : now;
  const span = Math.max(now - start, 1);
  const bucketMs = span / BUCKETS;

  const volumeBuckets = new Array<number>(BUCKETS).fill(0);
  const salesBuckets = new Array<number>(BUCKETS).fill(0);
  let volumeQms = 0;
  let sales = 0;

  // Floor replay across all history so the window opens at the real floor.
  const activeListings = new Map<string, bigint>();
  const floorSeries: SeriesPoint[] = [];
  let floorAtStart: number | undefined;
  const currentFloor = (): number | undefined => {
    let min: bigint | undefined;
    for (const price of activeListings.values()) {
      if (min === undefined || price < min) min = price;
    }
    return min === undefined ? undefined : Number(min) / 1e18;
  };

  for (const item of chronological) {
    const t = item.timestamp.getTime();
    if (isSale(item) && item.priceWei !== undefined && t >= start) {
      const qms = Number(item.priceWei) / 1e18;
      volumeQms += qms;
      sales += 1;
      const bucket = Math.min(BUCKETS - 1, Math.floor((t - start) / bucketMs));
      if (bucket >= 0) {
        volumeBuckets[bucket] += qms;
        salesBuckets[bucket] += 1;
      }
    }
    const key = `${item.collection.toLowerCase()}:${item.tokenId}`;
    let listingChanged = false;
    if (item.type === "list" && item.priceWei !== undefined) {
      activeListings.set(key, item.priceWei);
      listingChanged = true;
    } else if (
      item.type === "listing-cancelled" ||
      item.type === "sale" ||
      item.type === "offer-accepted"
    ) {
      listingChanged = activeListings.delete(key);
    }
    if (listingChanged) {
      const floor = currentFloor();
      if (t < start) {
        floorAtStart = floor;
      } else if (floor !== undefined) {
        floorSeries.push({ time: t, value: floor });
      }
    }
  }

  if (floorAtStart !== undefined) {
    floorSeries.unshift({ time: start, value: floorAtStart });
  }
  const floorNow = currentFloor();
  if (floorNow !== undefined) {
    floorSeries.push({ time: now, value: floorNow });
  }

  const toSeries = (buckets: number[]): SeriesPoint[] =>
    buckets.map((value, i) => ({ time: start + (i + 0.5) * bucketMs, value }));

  return {
    volumeQms,
    sales,
    floorQms: floorNow,
    volumeSeries: toSeries(volumeBuckets),
    salesSeries: toSeries(salesBuckets),
    floorSeries,
  };
}
