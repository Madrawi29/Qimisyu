"use client";

import { useMemo, useState } from "react";
import type { Address } from "viem";
import { NftArt } from "@/components/NftArt";
import type { CollectionItem } from "@/components/NftCard";
import { UserBadge } from "@/components/UserBadge";
import { isGenesis } from "@/lib/collections";
import { explorerTxUrl } from "@/lib/config";
import { useProfiles } from "@/lib/profiles";
import { DEMO_NFTS } from "@/lib/demo";
import type { ActivityItem, ActivityType } from "@/lib/activity";
import { formatQms } from "@/lib/marketStats";
import { useActivity } from "@/lib/useActivity";

const TYPE_LABEL: Record<ActivityType, string> = {
  mint: "Mint",
  list: "List",
  sale: "Sale",
  offer: "Offer",
  "offer-accepted": "Offer accepted",
  "listing-cancelled": "Listing cancelled",
  "offer-cancelled": "Offer cancelled",
  transfer: "Transfer",
};

const TYPE_ICON: Record<ActivityType, string> = {
  mint: "✦",
  list: "🏷",
  sale: "🛒",
  offer: "✋",
  "offer-accepted": "🤝",
  "listing-cancelled": "✕",
  "offer-cancelled": "✕",
  transfer: "⇄",
};

type FilterKey = "all" | "sales" | "listings" | "offers" | "mints" | "transfers";

const FILTERS: { key: FilterKey; label: string; types?: ActivityType[] }[] = [
  { key: "all", label: "All" },
  { key: "sales", label: "Sales", types: ["sale", "offer-accepted"] },
  { key: "listings", label: "Listings", types: ["list", "listing-cancelled"] },
  { key: "offers", label: "Offers", types: ["offer", "offer-accepted", "offer-cancelled"] },
  { key: "mints", label: "Mints", types: ["mint"] },
  { key: "transfers", label: "Transfers", types: ["transfer"] },
];

export function relativeTime(date: Date): string {
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

function AddressCell({ address }: { address?: string }) {
  if (!address) return <span className="muted">—</span>;
  return <UserBadge address={address} size={22} />;
}

export function ActivityFeed({
  qmsPriceUsdc,
  collection,
  collectionName,
  itemFor,
  tokenIds,
  tokenId,
  address,
  compact = false,
}: {
  qmsPriceUsdc?: number;
  /** Restrict to this collection (and include its mint/transfer logs). */
  collection?: Address;
  /** Name for fallback item labels in this collection. */
  collectionName?: string;
  /** Resolve display name/image/rank for a token of `collection`. */
  itemFor?: (tokenId: number) => CollectionItem;
  /** Restrict to these tokenIds (trait category); undefined = all. */
  tokenIds?: number[];
  /** Restrict to a single token (item modal). */
  tokenId?: number;
  /** Restrict to activity involving this wallet (public profile). */
  address?: string;
  scopeLabel?: string;
  compact?: boolean;
}) {
  const { items, loading, error, truncated } = useActivity(
    collection ? [collection] : undefined,
  );
  const [filter, setFilter] = useState<FilterKey>("all");

  const visible = useMemo(() => {
    let list: ActivityItem[] = items ?? [];
    if (collection) {
      const wanted = collection.toLowerCase();
      list = list.filter((i) => i.collection.toLowerCase() === wanted);
    }
    if (tokenId !== undefined) list = list.filter((i) => i.tokenId === BigInt(tokenId));
    if (address !== undefined) {
      const wanted = address.toLowerCase();
      list = list.filter(
        (i) => i.from?.toLowerCase() === wanted || i.to?.toLowerCase() === wanted,
      );
    }
    if (tokenIds !== undefined) {
      const allowed = new Set(tokenIds.map(String));
      list = list.filter((i) => allowed.has(i.tokenId.toString()));
    }
    const types = FILTERS.find((f) => f.key === filter)?.types;
    if (types) list = list.filter((i) => types.includes(i.type));
    return compact ? list.slice(0, 10) : list;
  }, [items, filter, collection, tokenIds, tokenId, address, compact]);

  // Warm the profile cache for every From/To in view (one batch read).
  useProfiles(visible.flatMap((i) => [i.from, i.to]));

  return (
    <section className="activity" aria-label="Activity">
      <div className="activity-head">
        <h2>{compact ? "Item activity" : "Activity"}</h2>
        {!compact && truncated && !loading && !error && (
          <span className="badge-chip">Recent only</span>
        )}
      </div>

      {!compact && (
        <div className="activity-chips" role="tablist" aria-label="Activity type filter">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              className={`chip${filter === f.key ? " chip-active" : ""}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {loading && <p className="muted">Loading…</p>}
      {error && (
        <p className="notice">Activity is unavailable right now.</p>
      )}
      {!loading && !error && visible.length === 0 && (
        <p className="muted">No activity yet.</p>
      )}

      {visible.length > 0 && (
        <div className="activity-table">
          <div className="activity-row activity-header">
            <span>Event</span>
            <span>Item</span>
            <span>Price</span>
            <span>Qty</span>
            <span>Rarity</span>
            <span>From</span>
            <span>To</span>
            <span>Time</span>
          </div>
          {visible.map((item) => (
            <ActivityRow
              key={`${item.collection}-${item.txHash}-${item.logIndex}-${item.type}`}
              item={item}
              collection={collection}
              collectionName={collectionName}
              itemFor={itemFor}
              qmsPriceUsdc={qmsPriceUsdc}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ActivityRow({
  item,
  collection,
  collectionName,
  itemFor,
}: {
  item: ActivityItem;
  collection?: Address;
  collectionName?: string;
  itemFor?: (tokenId: number) => CollectionItem;
  qmsPriceUsdc?: number;
}) {
  const id = Number(item.tokenId);
  const sameCollection =
    collection && item.collection.toLowerCase() === collection.toLowerCase();
  const resolved = sameCollection && itemFor ? itemFor(id) : undefined;
  const genesis = isGenesis(item.collection);
  const known = genesis ? DEMO_NFTS.find((n) => n.tokenId === id) : undefined;
  const name =
    resolved?.name ??
    known?.name ??
    (genesis
      ? `Qimisyu Genesis #${id}`
      : sameCollection && collectionName
        ? `${collectionName} #${id}`
        : `Item #${id}`);
  return (
    <div className="activity-row">
      <span className="activity-type">
        <span aria-hidden>{TYPE_ICON[item.type]}</span> {TYPE_LABEL[item.type]}
      </span>
      <span className="activity-item">
        <span className="activity-thumb">
          <NftArt
            tokenId={id}
            hue={resolved?.hue ?? known?.hue ?? (id * 47) % 360}
            size="36px"
            imageUrl={resolved?.imageUrl}
            label={name}
          />
        </span>
        {name}
      </span>
      <span>
        {item.priceWei !== undefined ? (
          <>
            <strong>{formatQms(item.priceWei)} QMS</strong>
          </>
        ) : (
          <span className="muted">—</span>
        )}
      </span>
      <span className="muted">1</span>
      <span className="muted">
        {resolved?.rarityRank !== undefined ? `#${resolved.rarityRank}` : "—"}
      </span>
      <AddressCell address={item.from} />
      <AddressCell address={item.to} />
      <span title={item.timestamp.toLocaleString()}>
        {relativeTime(item.timestamp)}
        {" · "}
        <a href={explorerTxUrl(item.txHash)} target="_blank" rel="noreferrer">
          QMSScan ↗
        </a>
      </span>
    </div>
  );
}
