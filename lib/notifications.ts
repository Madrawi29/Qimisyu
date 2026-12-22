import { toEventSelector, type Address } from "viem";
import {
  fetchActivity,
  fetchContractLogs,
  refreshActivity,
  type ActivityItem,
} from "./activity";
import { QIMISYU_CONTRACTS } from "./config";
import { DEMO_NFTS } from "./demo";
import { formatQms } from "./marketStats";

/**
 * Header-bell notifications, derived from the same on-chain activity
 * history the Activity tab shows (lib/activity.ts) plus ProfileUpdated
 * events from the QimisyuProfiles registry.
 *
 * Everything is read from contract logs via QMSScan — there is no
 * backend and no push: notifications appear when the app is open and
 * refresh on a poll (see components/NotificationBell.tsx). A
 * notification exists for every successful in-app event involving the
 * connected wallet: sold, offer received, offer accepted, bought,
 * minted, listed, listing/offer cancelled, offer made, transfer
 * in/out, and profile updated.
 */

export type NotificationKind =
  | "sold"
  | "offer-received"
  | "offer-accepted"
  | "bought"
  | "minted"
  | "listed"
  | "listing-cancelled"
  | "offer-made"
  | "offer-cancelled"
  | "transfer-in"
  | "transfer-out"
  | "profile-updated";

export interface AppNotification {
  /** Stable id: txHash:logIndex:kind — survives refetches. */
  id: string;
  kind: NotificationKind;
  title: string;
  /**
   * Detail line. May contain "{counterparty}", replaced by the UI with
   * the counterparty's profile name (never their address when a name
   * exists; short address only as the no-name fallback).
   */
  detail: string;
  /** The other wallet involved, when there is one. */
  counterparty?: Address;
  timestamp: Date;
  txHash: string;
  /** In-app destination when the row is clicked. */
  href: string;
}

export const NOTIFICATION_ICON: Record<NotificationKind, string> = {
  sold: "💰",
  "offer-received": "✋",
  "offer-accepted": "🤝",
  bought: "🛒",
  minted: "✦",
  listed: "🏷",
  "listing-cancelled": "✕",
  "offer-made": "✋",
  "offer-cancelled": "✕",
  "transfer-in": "⇄",
  "transfer-out": "⇄",
  "profile-updated": "👤",
};

const COLLECTION_HREF = "/collection/qimisyu-genesis";
const MAX_NOTIFICATIONS = 100;

function itemName(item: ActivityItem): string {
  const genesis = QIMISYU_CONTRACTS.genesisCollection;
  if (genesis && item.collection.toLowerCase() === genesis.toLowerCase()) {
    return (
      DEMO_NFTS.find((n) => BigInt(n.tokenId) === item.tokenId)?.name ??
      `Qimisyu Genesis #${item.tokenId}`
    );
  }
  return `NFT #${item.tokenId}`;
}

function priceSuffix(item: ActivityItem): string {
  return item.priceWei !== undefined ? ` for ${formatQms(item.priceWei)} QMS` : "";
}

/**
 * Derive the notification list for one wallet from activity history.
 * Pure function (newest first) so it can be tested against live data.
 *
 * "Offer received" uses the token's owner at the moment the offer was
 * made (replayed chronologically from mint/transfer/sale events), not
 * just the current owner — an offer on an NFT you have since sold was
 * still received by you.
 */
export function deriveNotifications(
  items: ActivityItem[],
  address: string,
  profileEvents: ProfileEvent[] = [],
): AppNotification[] {
  const me = address.toLowerCase();
  const isMe = (a?: string) => Boolean(a && a.toLowerCase() === me);
  const chronological = [...items].sort(
    (a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex,
  );
  const owners = new Map<string, string>();
  const out: AppNotification[] = [];

  const push = (
    item: ActivityItem,
    kind: NotificationKind,
    title: string,
    detail: string,
    counterparty?: Address,
  ) => {
    out.push({
      id: `${item.txHash.toLowerCase()}:${item.logIndex}:${kind}`,
      kind,
      title,
      detail,
      counterparty,
      timestamp: item.timestamp,
      txHash: item.txHash,
      href: COLLECTION_HREF,
    });
  };

  for (const item of chronological) {
    const name = itemName(item);
    const price = priceSuffix(item);
    switch (item.type) {
      case "mint":
        if (isMe(item.to)) push(item, "minted", "Mint successful", `You minted ${name}.`);
        break;
      case "list":
        if (isMe(item.from))
          push(item, "listed", "Listing live", `${name} is now listed${price}.`);
        break;
      case "listing-cancelled":
        if (isMe(item.from))
          push(item, "listing-cancelled", "Listing cancelled", `Your listing for ${name} was cancelled.`);
        break;
      case "sale":
        if (isMe(item.from))
          push(item, "sold", "Your NFT sold", `${name} sold to {counterparty}${price}.`, item.to);
        if (isMe(item.to) && !isMe(item.from))
          push(item, "bought", "Purchase successful", `You bought ${name} from {counterparty}${price}.`, item.from);
        break;
      case "offer-accepted":
        if (isMe(item.from))
          push(
            item,
            "sold",
            "Your NFT sold",
            `You accepted {counterparty}'s offer on ${name}${price}.`,
            item.to,
          );
        if (isMe(item.to) && !isMe(item.from))
          push(
            item,
            "offer-accepted",
            "Your offer was accepted",
            `{counterparty} accepted your offer on ${name}${price}.`,
            item.from,
          );
        break;
      case "offer":
        if (isMe(item.from)) {
          push(item, "offer-made", "Offer sent", `You offered ${formatQms(item.priceWei ?? 0n)} QMS on ${name}.`);
        } else if (owners.get(item.tokenId.toString()) === me) {
          push(
            item,
            "offer-received",
            "New offer received",
            `{counterparty} offered ${formatQms(item.priceWei ?? 0n)} QMS on your ${name}.`,
            item.from,
          );
        }
        break;
      case "offer-cancelled":
        if (isMe(item.from))
          push(item, "offer-cancelled", "Offer cancelled", `Your offer on ${name} was cancelled and refunded.`);
        break;
      case "transfer":
        if (isMe(item.to) && !isMe(item.from))
          push(item, "transfer-in", "NFT received", `{counterparty} sent you ${name}.`, item.from);
        if (isMe(item.from) && !isMe(item.to))
          push(item, "transfer-out", "NFT sent", `You sent ${name} to {counterparty}.`, item.to);
        break;
    }
    // Ownership replay: mint/transfer/sale move the token to `to`.
    if (
      (item.type === "mint" || item.type === "transfer" || item.type === "sale" || item.type === "offer-accepted") &&
      item.to
    ) {
      owners.set(item.tokenId.toString(), item.to.toLowerCase());
    }
  }

  for (const event of profileEvents) {
    if (!isMe(event.user)) continue;
    out.push({
      id: `${event.txHash.toLowerCase()}:${event.logIndex}:profile-updated`,
      kind: "profile-updated",
      title: "Profile updated",
      detail: event.name
        ? `Your profile name is now ${event.name}.`
        : "Your profile was updated.",
      timestamp: event.timestamp,
      txHash: event.txHash,
      href: "/profile",
    });
  }

  out.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  return out.slice(0, MAX_NOTIFICATIONS);
}

/* ------------------------------------------------------------------ */
/* ProfileUpdated events from the registry contract                    */
/* ------------------------------------------------------------------ */

export interface ProfileEvent {
  user: Address;
  name: string;
  avatar: string;
  timestamp: Date;
  txHash: string;
  logIndex: number;
}

const PROFILE_UPDATED_TOPIC = toEventSelector(
  "ProfileUpdated(address,string,string)",
).toLowerCase();

/** Decode an ABI string at a byte offset inside log data. */
function decodeAbiString(data: string, offsetBytes: number): string {
  const hex = data.startsWith("0x") ? data.slice(2) : data;
  const word = (bytePos: number) => hex.slice(bytePos * 2, bytePos * 2 + 64);
  if (word(offsetBytes).length < 64) return "";
  const length = Number(BigInt(`0x${word(offsetBytes)}`));
  const start = (offsetBytes + 32) * 2;
  const bytesHex = hex.slice(start, start + length * 2);
  try {
    return new TextDecoder().decode(
      Uint8Array.from(bytesHex.match(/.{2}/g) ?? [], (b) => parseInt(b, 16)),
    );
  } catch {
    return "";
  }
}

let profileEventsCache: Promise<ProfileEvent[]> | undefined;

async function fetchProfileEventsUncached(): Promise<ProfileEvent[]> {
  const registry = QIMISYU_CONTRACTS.profiles;
  if (!registry) return [];
  const logs = await fetchContractLogs(registry);
  const events: ProfileEvent[] = [];
  for (const log of logs) {
    const [topic0, topic1] = log.topics ?? [];
    if (!topic0 || !topic1 || topic0.toLowerCase() !== PROFILE_UPDATED_TOPIC) continue;
    const data = log.data ?? "0x";
    const hex = data.startsWith("0x") ? data.slice(2) : data;
    const nameOffset = hex.length >= 64 ? Number(BigInt(`0x${hex.slice(0, 64)}`)) : 0;
    const avatarOffset = hex.length >= 128 ? Number(BigInt(`0x${hex.slice(64, 128)}`)) : 0;
    events.push({
      user: `0x${topic1.slice(-40)}` as Address,
      name: decodeAbiString(data, nameOffset),
      avatar: decodeAbiString(data, avatarOffset),
      timestamp: log.block_timestamp ? new Date(log.block_timestamp) : new Date(0),
      txHash: log.transaction_hash ?? "",
      logIndex: log.index ?? 0,
    });
  }
  return events;
}

export function fetchProfileEvents(force = false): Promise<ProfileEvent[]> {
  if (force) profileEventsCache = undefined;
  if (!profileEventsCache) {
    profileEventsCache = fetchProfileEventsUncached().catch((err) => {
      profileEventsCache = undefined;
      throw err;
    });
  }
  return profileEventsCache;
}

/**
 * Notifications for a wallet, from live activity + profile events.
 * `force` bypasses both caches (polling); profile-event failures are
 * tolerated so a registry-log hiccup never hides sale/offer notices.
 */
export async function fetchNotifications(
  address: string,
  force = false,
): Promise<AppNotification[]> {
  const [items, profileEvents] = await Promise.all([
    force ? refreshActivity() : fetchActivity(),
    fetchProfileEvents(force).catch(() => [] as ProfileEvent[]),
  ]);
  return deriveNotifications(items, address, profileEvents);
}
