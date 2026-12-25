import { toEventSelector, type Address } from "viem";
import { fetchCollections } from "./collections";
import { QMS_EXPLORER_URL, QIMISYU_CONTRACTS } from "./config";

/**
 * OpenSea-style activity history (mints, listings, sales, offers,
 * transfers) decoded from real contract logs.
 *
 * The public QMS RPC rejects eth_getLogs ranges over 100 blocks, so logs
 * come from the QMSScan (Blockscout) API — the same pattern marketStats
 * and ItemModal use. Marketplace events cover every collection and win
 * over the collection Transfer in the same transaction, so a sale shows
 * once as "Sale", not Sale + Transfer. Mint/transfer history comes from
 * each collection contract's own Transfer logs: Genesis always, plus
 * registry/local collections from the directory, plus any collection a
 * caller explicitly asks for (e.g. a direct /collection/<address> page).
 *
 * Every dedupe key includes the collection address, so identical
 * tokenIds in different collections never collide. Log scans are capped
 * (pages per contract, collections per load); when a cap is hit the
 * result's `truncated` flag is set so the UI can label it recent-only.
 */

export type ActivityType =
  | "mint"
  | "list"
  | "sale"
  | "offer"
  | "offer-accepted"
  | "listing-cancelled"
  | "offer-cancelled"
  | "transfer";

export interface ActivityItem {
  type: ActivityType;
  collection: Address;
  tokenId: bigint;
  /** Price / offer amount in wei, when the event carries one. */
  priceWei?: bigint;
  from?: Address;
  to?: Address;
  timestamp: Date;
  blockNumber: number;
  logIndex: number;
  txHash: string;
}

/**
 * Activity items, newest first. Still a plain array for existing
 * callers, with `truncated` attached: true when a page/collection cap
 * (or a failed per-collection scan) means older history may be missing.
 */
export type ActivityList = ActivityItem[] & { truncated: boolean };

const MAX_LOG_PAGES = 20;
/** Transfer-log scans per load; Genesis + explicitly requested first. */
const MAX_ACTIVITY_COLLECTIONS = 12;
const CACHE_TTL_MS = 60_000;
const ZERO = "0x0000000000000000000000000000000000000000";

const TOPICS: Record<string, ActivityType | "transfer-log"> = {
  [toEventSelector("Listed(address,uint256,address,uint256)").toLowerCase()]: "list",
  [toEventSelector("Sold(address,uint256,address,address,uint256,uint256,uint256)").toLowerCase()]:
    "sale",
  [toEventSelector("Cancelled(address,uint256,address)").toLowerCase()]: "listing-cancelled",
  [toEventSelector("OfferMade(address,uint256,address,uint256)").toLowerCase()]: "offer",
  [toEventSelector(
    "OfferAccepted(address,uint256,address,address,uint256,uint256,uint256)",
  ).toLowerCase()]: "offer-accepted",
  [toEventSelector("OfferCancelled(address,uint256,address,uint256)").toLowerCase()]:
    "offer-cancelled",
  [toEventSelector("Transfer(address,address,uint256)").toLowerCase()]: "transfer-log",
};

interface RawLog {
  topics?: (string | null)[];
  data?: string;
  block_number?: number;
  block_timestamp?: string;
  transaction_hash?: string;
  index?: number;
}

function topicAddress(topic: string): Address {
  return `0x${topic.slice(-40)}` as Address;
}

/** nth 32-byte word of log data as bigint (0n when absent). */
function dataWord(data: string | undefined, n: number): bigint {
  if (!data || data.length < 2 + (n + 1) * 64) return 0n;
  return BigInt(`0x${data.slice(2 + n * 64, 2 + (n + 1) * 64)}`);
}

function dataAddress(data: string | undefined, n: number): Address {
  const word = dataWord(data, n).toString(16).padStart(40, "0");
  return `0x${word.slice(-40)}` as Address;
}

async function fetchLogsPaged(
  address: Address,
): Promise<{ logs: RawLog[]; truncated: boolean }> {
  const logs: RawLog[] = [];
  let truncated = false;
  let url: string | undefined = `${QMS_EXPLORER_URL}/api/v2/addresses/${address}/logs`;
  for (let page = 0; page < MAX_LOG_PAGES && url; page++) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`QMSScan log API returned ${res.status}.`);
    const data: {
      items?: RawLog[];
      next_page_params?: Record<string, string | number> | null;
    } = await res.json();
    logs.push(...(data.items ?? []));
    url = data.next_page_params
      ? `${QMS_EXPLORER_URL}/api/v2/addresses/${address}/logs?${new URLSearchParams(
          Object.entries(data.next_page_params).map(([k, v]) => [k, String(v)]),
        ).toString()}`
      : undefined;
    if (url && page === MAX_LOG_PAGES - 1) truncated = true;
  }
  return { logs, truncated };
}

function base(log: RawLog): Pick<ActivityItem, "timestamp" | "blockNumber" | "logIndex" | "txHash"> {
  return {
    timestamp: log.block_timestamp ? new Date(log.block_timestamp) : new Date(0),
    blockNumber: log.block_number ?? 0,
    logIndex: log.index ?? 0,
    txHash: log.transaction_hash ?? "",
  };
}

/**
 * Collections whose Transfer logs this session cares about, in priority
 * order: Genesis first, then collections callers explicitly requested,
 * then the rest of the directory (registry + local) at load time.
 */
const requestedCollections: Address[] = [];
const requestedKeys = new Set<string>();

function rememberCollections(collections?: readonly (Address | string)[]): boolean {
  let added = false;
  for (const collection of collections ?? []) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(collection)) continue;
    const key = collection.toLowerCase();
    if (requestedKeys.has(key)) continue;
    requestedKeys.add(key);
    requestedCollections.push(collection as Address);
    added = true;
  }
  return added;
}

async function resolveCollections(): Promise<{ collections: Address[]; capped: boolean }> {
  const ordered: Address[] = [];
  const seen = new Set<string>();
  const push = (address?: Address) => {
    if (!address) return;
    const key = address.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(address);
  };
  push(QIMISYU_CONTRACTS.genesisCollection);
  for (const collection of requestedCollections) push(collection);
  // Directory collections (registry once live, plus this browser's
  // launched ones) so their mints/transfers show up without every
  // caller having to enumerate them. Failure just means Genesis +
  // explicitly requested collections this load.
  try {
    for (const info of await fetchCollections()) push(info.address);
  } catch {
    // Directory unavailable; marketplace events still cover all sales.
  }
  return {
    collections: ordered.slice(0, MAX_ACTIVITY_COLLECTIONS),
    capped: ordered.length > MAX_ACTIVITY_COLLECTIONS,
  };
}

async function fetchActivityUncached(): Promise<ActivityList> {
  const marketplace = QIMISYU_CONTRACTS.marketplace;
  if (!marketplace) throw new Error("QIMISYU contracts are not configured.");

  const { collections, capped } = await resolveCollections();
  let truncated = capped;

  const market = await fetchLogsPaged(marketplace);
  truncated = truncated || market.truncated;

  // Per-collection Transfer scans, concurrency-capped. One collection
  // failing must not take down the whole feed; it just marks the
  // result truncated (its mint/transfer history may be missing).
  const collectionLogs = new Map<string, RawLog[]>();
  let next = 0;
  async function worker() {
    while (next < collections.length) {
      const collection = collections[next++];
      try {
        const result = await fetchLogsPaged(collection);
        truncated = truncated || result.truncated;
        collectionLogs.set(collection.toLowerCase(), result.logs);
      } catch {
        truncated = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, collections.length) }, worker));

  const items: ActivityItem[] = [];
  // txHash:collection:tokenId already explained by a marketplace sale.
  const explainedTransfers = new Set<string>();
  // collection:txHash:logIndex already emitted (defensive dedupe).
  const seen = new Set<string>();
  const push = (item: ActivityItem) => {
    const key = `${item.collection.toLowerCase()}:${item.txHash.toLowerCase()}:${item.logIndex}:${item.type}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };

  for (const log of market.logs) {
    const [topic0, topic1, topic2, topic3] = log.topics ?? [];
    if (!topic0 || !topic1 || !topic2 || !topic3) continue;
    const type = TOPICS[topic0.toLowerCase()];
    if (!type || type === "transfer-log") continue;
    const collection = topicAddress(topic1);
    const tokenId = BigInt(topic2);
    const actor = topicAddress(topic3); // seller, or buyer for offer events
    const item: ActivityItem = { type, collection, tokenId, ...base(log) };
    switch (type) {
      case "list":
        item.from = actor;
        item.priceWei = dataWord(log.data, 0);
        break;
      case "sale":
      case "offer-accepted":
        item.from = actor;
        item.to = dataAddress(log.data, 0);
        item.priceWei = dataWord(log.data, 1);
        explainedTransfers.add(
          `${item.txHash.toLowerCase()}:${collection.toLowerCase()}:${tokenId}`,
        );
        break;
      case "listing-cancelled":
        item.from = actor;
        break;
      case "offer":
      case "offer-cancelled":
        item.from = actor;
        item.priceWei = dataWord(log.data, 0);
        break;
    }
    push(item);
  }

  for (const collection of collections) {
    for (const log of collectionLogs.get(collection.toLowerCase()) ?? []) {
      const [topic0, topic1, topic2, topic3] = log.topics ?? [];
      if (!topic0 || !topic1 || !topic2 || !topic3) continue;
      if (TOPICS[topic0.toLowerCase()] !== "transfer-log") continue;
      const from = topicAddress(topic1);
      const to = topicAddress(topic2);
      const tokenId = BigInt(topic3);
      const txHash = log.transaction_hash ?? "";
      if (from.toLowerCase() === ZERO) {
        push({
          type: "mint",
          collection,
          tokenId,
          to,
          ...base(log),
        });
      } else if (
        !explainedTransfers.has(
          `${txHash.toLowerCase()}:${collection.toLowerCase()}:${tokenId}`,
        )
      ) {
        push({
          type: "transfer",
          collection,
          tokenId,
          from,
          to,
          ...base(log),
        });
      }
    }
  }

  items.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
  return Object.assign(items, { truncated });
}

/* ------------------------------------------------------------------ */
/* Cache (60s TTL) + subscribers, so a refresh after a transaction     */
/* updates every mounted hook without a page reload.                   */
/* ------------------------------------------------------------------ */

let cache: { promise: Promise<ActivityList>; expiresAt: number } | null = null;
const listeners = new Set<(promise: Promise<ActivityList>) => void>();

/** Subscribe to fresh activity loads (refresh / TTL reload). Returns unsubscribe. */
export function subscribeActivity(
  listener: (promise: Promise<ActivityList>) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function startLoad(): Promise<ActivityList> {
  const promise = fetchActivityUncached().catch((err) => {
    if (cache?.promise === promise) cache = null;
    throw err;
  });
  cache = { promise, expiresAt: Date.now() + CACHE_TTL_MS };
  for (const listener of listeners) listener(promise);
  return promise;
}

/**
 * Full activity history, newest first. Cached module-wide for 60s;
 * failures clear the cache. Pass `collections` to guarantee mint /
 * transfer history for specific collections (e.g. the one whose page
 * is open) — asking for a new collection reloads once so it is
 * included, and it stays included for the rest of the session.
 */
export function fetchActivity(
  collections?: readonly (Address | string)[],
): Promise<ActivityList> {
  const added = rememberCollections(collections);
  if (!added && cache && cache.expiresAt > Date.now()) return cache.promise;
  return startLoad();
}

/**
 * Force a fresh activity fetch (notification polling, or right after a
 * transaction confirms), replacing the shared cache so other pages see
 * the new history too. Callers must throttle: the QMSScan log API is
 * the bottleneck.
 */
export function refreshActivity(
  collections?: readonly (Address | string)[],
): Promise<ActivityList> {
  rememberCollections(collections);
  return startLoad();
}

/** Raw QMSScan logs for one contract (shared with notifications). */
export async function fetchContractLogs(address: Address): Promise<RawLog[]> {
  const { logs } = await fetchLogsPaged(address);
  return logs;
}

export type { RawLog as ContractLog };
