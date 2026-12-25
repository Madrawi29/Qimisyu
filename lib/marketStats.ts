import { formatEther, toEventSelector, type Address } from "viem";
import { qimisyuMarketplaceAbi } from "./abis";
import { QMS_EXPLORER_URL, QIMISYU_CONTRACTS, publicClient } from "./config";

/**
 * Live marketplace statistics (floor price, best offer, counts) per
 * collection, OpenSea style, computed from real on-chain state.
 *
 * The marketplace contract has no enumeration for listings/offers and the
 * public QMS RPC rejects eth_getLogs ranges over 100 blocks, so candidate
 * (collection, tokenId[, buyer]) tuples come from Listed / OfferMade logs
 * via the QMSScan (Blockscout) API — the same pattern ItemModal uses —
 * and every candidate is then verified against listings() / offers()
 * on-chain. Only active listings/offers are counted, so cancelled, sold
 * or accepted entries drop out automatically.
 *
 * The log scan is capped at MAX_LOG_PAGES pages. When the cap is hit and
 * older logs remain, `truncated` is set on the result (and on every
 * CollectionStats) so the UI can label the numbers as recent-only
 * instead of implying full history. Candidates are keyed by
 * collection + tokenId, so collections never bleed into each other.
 */

export interface ActiveOffer {
  buyer: Address;
  amount: bigint;
}

export interface TokenMarket {
  tokenId: bigint;
  /** Active listing price in wei, when listed. */
  listingPrice?: bigint;
  seller?: Address;
  /** Highest active offer in wei, when any offer exists. */
  bestOffer?: bigint;
  offerCount: number;
  /** Every active escrowed offer on this token, verified on-chain. */
  offers: ActiveOffer[];
}

export interface CollectionStats {
  collection: Address;
  /** Cheapest active listing in wei; undefined when nothing is listed. */
  floor?: bigint;
  /** Highest active offer in wei; undefined when there are no offers. */
  bestOffer?: bigint;
  listedCount: number;
  offerCount: number;
  /** Per-token live state, keyed by tokenId as string. */
  byToken: Map<string, TokenMarket>;
  /**
   * True when the log scan hit its page cap: older listings/offers may
   * be missing, so counts/floor cover recent history only.
   */
  truncated: boolean;
}

export interface MarketSummary {
  floor?: bigint;
  bestOffer?: bigint;
  listedCount: number;
  offerCount: number;
}

/**
 * Stats for every collection seen on the marketplace, keyed by lowercase
 * collection address. Still a plain Map for existing callers, with the
 * scan-level `truncated` flag attached.
 */
export type MarketStatsMap = Map<string, CollectionStats> & { truncated: boolean };

const MAX_LOG_PAGES = 20;
const CACHE_TTL_MS = 60_000;

const LISTED_TOPIC = toEventSelector("Listed(address,uint256,address,uint256)");
const OFFER_MADE_TOPIC = toEventSelector("OfferMade(address,uint256,address,uint256)");

function topicAddress(topic: string): Address {
  return `0x${topic.slice(-40)}` as Address;
}

/** Run async tasks with a small concurrency cap so the RPC is not flooded. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchMarketStatsUncached(): Promise<MarketStatsMap> {
  const marketplace = QIMISYU_CONTRACTS.marketplace;
  if (!marketplace) throw new Error("Marketplace contract is not configured.");

  const listingCandidates = new Map<string, { collection: Address; tokenId: bigint }>();
  const offerCandidates = new Map<
    string,
    { collection: Address; tokenId: bigint; buyer: Address }
  >();

  let truncated = false;
  let url: string | undefined = `${QMS_EXPLORER_URL}/api/v2/addresses/${marketplace}/logs`;
  for (let page = 0; page < MAX_LOG_PAGES && url; page++) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`QMSScan log API returned ${res.status}.`);
    const data: {
      items?: { topics?: (string | null)[] }[];
      next_page_params?: Record<string, string | number> | null;
    } = await res.json();
    for (const item of data.items ?? []) {
      const topics = item.topics ?? [];
      const [topic0, topic1, topic2, topic3] = topics;
      if (!topic0 || !topic1 || !topic2 || !topic3) continue;
      const collection = topicAddress(topic1);
      const tokenId = BigInt(topic2);
      if (topic0.toLowerCase() === LISTED_TOPIC.toLowerCase()) {
        listingCandidates.set(`${collection.toLowerCase()}:${tokenId}`, { collection, tokenId });
      } else if (topic0.toLowerCase() === OFFER_MADE_TOPIC.toLowerCase()) {
        const buyer = topicAddress(topic3);
        offerCandidates.set(`${collection.toLowerCase()}:${tokenId}:${buyer.toLowerCase()}`, {
          collection,
          tokenId,
          buyer,
        });
      }
    }
    url = data.next_page_params
      ? `${QMS_EXPLORER_URL}/api/v2/addresses/${marketplace}/logs?${new URLSearchParams(
          Object.entries(data.next_page_params).map(([k, v]) => [k, String(v)]),
        ).toString()}`
      : undefined;
    if (url && page === MAX_LOG_PAGES - 1) truncated = true;
  }

  const stats = new Map<string, CollectionStats>();
  const ensure = (collection: Address): CollectionStats => {
    const key = collection.toLowerCase();
    let entry = stats.get(key);
    if (!entry) {
      entry = {
        collection,
        listedCount: 0,
        offerCount: 0,
        byToken: new Map(),
        truncated,
      };
      stats.set(key, entry);
    }
    return entry;
  };
  const ensureToken = (collection: Address, tokenId: bigint): TokenMarket => {
    const entry = ensure(collection);
    const key = tokenId.toString();
    let token = entry.byToken.get(key);
    if (!token) {
      token = { tokenId, offerCount: 0, offers: [] };
      entry.byToken.set(key, token);
    }
    return token;
  };

  await mapWithConcurrency([...listingCandidates.values()], 10, async ({ collection, tokenId }) => {
    const [seller, price, active] = await publicClient.readContract({
      address: marketplace,
      abi: qimisyuMarketplaceAbi,
      functionName: "listings",
      args: [collection, tokenId],
    });
    if (!active || price === 0n) return;
    const token = ensureToken(collection, tokenId);
    token.listingPrice = price;
    token.seller = seller;
  });

  await mapWithConcurrency(
    [...offerCandidates.values()],
    10,
    async ({ collection, tokenId, buyer }) => {
      const [amount, active] = await publicClient.readContract({
        address: marketplace,
        abi: qimisyuMarketplaceAbi,
        functionName: "offers",
        args: [collection, tokenId, buyer],
      });
      if (!active || amount === 0n) return;
      const token = ensureToken(collection, tokenId);
      token.offerCount += 1;
      token.offers.push({ buyer, amount });
      if (token.bestOffer === undefined || amount > token.bestOffer) token.bestOffer = amount;
    },
  );

  for (const entry of stats.values()) {
    entry.truncated = truncated;
    for (const token of entry.byToken.values()) {
      if (token.listingPrice !== undefined) {
        entry.listedCount += 1;
        if (entry.floor === undefined || token.listingPrice < entry.floor) {
          entry.floor = token.listingPrice;
        }
      }
      entry.offerCount += token.offerCount;
      if (
        token.bestOffer !== undefined &&
        (entry.bestOffer === undefined || token.bestOffer > entry.bestOffer)
      ) {
        entry.bestOffer = token.bestOffer;
      }
    }
  }

  return Object.assign(stats, { truncated });
}

/* ------------------------------------------------------------------ */
/* Cache (60s TTL) + subscribers, so a refresh after a transaction     */
/* updates every mounted hook without a page reload.                   */
/* ------------------------------------------------------------------ */

let cache: { promise: Promise<MarketStatsMap>; expiresAt: number } | null = null;
const listeners = new Set<(promise: Promise<MarketStatsMap>) => void>();

/** Subscribe to fresh stats loads (refresh / TTL reload). Returns unsubscribe. */
export function subscribeMarketStats(
  listener: (promise: Promise<MarketStatsMap>) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function startLoad(): Promise<MarketStatsMap> {
  const promise = fetchMarketStatsUncached().catch((err) => {
    if (cache?.promise === promise) cache = null;
    throw err;
  });
  cache = { promise, expiresAt: Date.now() + CACHE_TTL_MS };
  for (const listener of listeners) listener(promise);
  return promise;
}

/**
 * Fetch live stats for every collection seen on the marketplace.
 * Cached module-wide for 60s; concurrent callers share one load and a
 * failed fetch clears the cache so the next call retries.
 */
export function fetchMarketStats(): Promise<MarketStatsMap> {
  if (cache && cache.expiresAt > Date.now()) return cache.promise;
  return startLoad();
}

/**
 * Bypass the cache and reload stats (e.g. right after a buy/list/offer
 * transaction confirms). Mounted useMarketStats hooks update in place.
 */
export function refreshMarketStats(): Promise<MarketStatsMap> {
  return startLoad();
}

/** Stats for one collection, or undefined when it has no market activity. */
export function collectionStats(
  stats: Map<string, CollectionStats> | undefined,
  collection: Address | undefined,
): CollectionStats | undefined {
  if (!stats || !collection) return undefined;
  return stats.get(collection.toLowerCase());
}

/**
 * Floor / best offer / counts restricted to a subset of tokenIds
 * (e.g. one trait category), or the whole collection when omitted.
 */
export function summarize(
  stats: CollectionStats | undefined,
  tokenIds?: Iterable<number | bigint>,
): MarketSummary {
  const summary: MarketSummary = { listedCount: 0, offerCount: 0 };
  if (!stats) return summary;
  const tokens =
    tokenIds === undefined
      ? stats.byToken.values()
      : [...tokenIds]
          .map((id) => stats.byToken.get(id.toString()))
          .filter((t): t is TokenMarket => Boolean(t));
  for (const token of tokens) {
    if (token.listingPrice !== undefined) {
      summary.listedCount += 1;
      if (summary.floor === undefined || token.listingPrice < summary.floor) {
        summary.floor = token.listingPrice;
      }
    }
    summary.offerCount += token.offerCount;
    if (
      token.bestOffer !== undefined &&
      (summary.bestOffer === undefined || token.bestOffer > summary.bestOffer)
    ) {
      summary.bestOffer = token.bestOffer;
    }
  }
  return summary;
}

/** "0.83" style QMS amount without trailing zeros. */
export function formatQms(wei: bigint): string {
  const text = formatEther(wei);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}
