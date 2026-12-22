import { toEventSelector, type Address } from "viem";
import { QMS_EXPLORER_URL, QIMISYU_CONTRACTS } from "./config";

/**
 * OpenSea-style activity history (mints, listings, sales, offers,
 * transfers) decoded from real contract logs.
 *
 * The public QMS RPC rejects eth_getLogs ranges over 100 blocks, so logs
 * come from the QMSScan (Blockscout) API — the same pattern marketStats
 * and ItemModal use — for both the marketplace and the Genesis
 * collection. Marketplace events win over the collection Transfer in the
 * same transaction, so a sale shows once as "Sale", not Sale + Transfer.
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

const MAX_LOG_PAGES = 20;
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

async function fetchLogs(address: Address): Promise<RawLog[]> {
  const logs: RawLog[] = [];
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
  }
  return logs;
}

function base(log: RawLog): Pick<ActivityItem, "timestamp" | "blockNumber" | "logIndex" | "txHash"> {
  return {
    timestamp: log.block_timestamp ? new Date(log.block_timestamp) : new Date(0),
    blockNumber: log.block_number ?? 0,
    logIndex: log.index ?? 0,
    txHash: log.transaction_hash ?? "",
  };
}

async function fetchActivityUncached(): Promise<ActivityItem[]> {
  const marketplace = QIMISYU_CONTRACTS.marketplace;
  const genesis = QIMISYU_CONTRACTS.genesisCollection;
  if (!marketplace || !genesis) throw new Error("QIMISYU contracts are not configured.");

  const [marketLogs, collectionLogs] = await Promise.all([
    fetchLogs(marketplace),
    fetchLogs(genesis),
  ]);

  const items: ActivityItem[] = [];
  // txHash:tokenId pairs already explained by a marketplace sale event.
  const explainedTransfers = new Set<string>();

  for (const log of marketLogs) {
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
        explainedTransfers.add(`${item.txHash.toLowerCase()}:${tokenId}`);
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
    items.push(item);
  }

  for (const log of collectionLogs) {
    const [topic0, topic1, topic2, topic3] = log.topics ?? [];
    if (!topic0 || !topic1 || !topic2 || !topic3) continue;
    if (TOPICS[topic0.toLowerCase()] !== "transfer-log") continue;
    const from = topicAddress(topic1);
    const to = topicAddress(topic2);
    const tokenId = BigInt(topic3);
    const txHash = log.transaction_hash ?? "";
    if (from.toLowerCase() === ZERO) {
      items.push({
        type: "mint",
        collection: genesis,
        tokenId,
        to,
        ...base(log),
      });
    } else if (!explainedTransfers.has(`${txHash.toLowerCase()}:${tokenId}`)) {
      items.push({
        type: "transfer",
        collection: genesis,
        tokenId,
        from,
        to,
        ...base(log),
      });
    }
  }

  items.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
  return items;
}

let cached: Promise<ActivityItem[]> | undefined;

/**
 * Full activity history, newest first. Cached in module memory so pages
 * in one session share a single fetch; failures clear the cache.
 */
export function fetchActivity(): Promise<ActivityItem[]> {
  if (!cached) {
    cached = fetchActivityUncached().catch((err) => {
      cached = undefined;
      throw err;
    });
  }
  return cached;
}

/**
 * Force a fresh activity fetch (notification polling), replacing the
 * shared cache so other pages see the new history too. Callers must
 * throttle: the QMSScan log API is the bottleneck.
 */
export function refreshActivity(): Promise<ActivityItem[]> {
  cached = undefined;
  return fetchActivity();
}

/** Raw QMSScan logs for one contract (shared with notifications). */
export function fetchContractLogs(address: Address): Promise<RawLog[]> {
  return fetchLogs(address);
}

export type { RawLog as ContractLog };
