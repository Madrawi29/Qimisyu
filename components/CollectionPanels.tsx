"use client";

import { useMemo, useState } from "react";
import type { Address } from "viem";
import { relativeTime } from "@/components/ActivityFeed";
import { NftArt } from "@/components/NftArt";
import type { CollectionItem } from "@/components/NftCard";
import { UserBadge } from "@/components/UserBadge";
import type { ActivityItem } from "@/lib/activity";
import {
  RANGES,
  analyticsFor,
  type Holder,
  type RangeKey,
  type SeriesPoint,
} from "@/lib/collectionInsights";
import { DEMO_NFTS, type DemoNft } from "@/lib/demo";
import { formatQms, summarize, type CollectionStats } from "@/lib/marketStats";
import { useProfiles } from "@/lib/profiles";

/**
 * Legacy Genesis item lookup (profile pages): demo traits only for the
 * known #1–12, generative art beyond that, never an invented rank.
 * With a collection name, returns a plain generic item instead.
 */
export function nftFor(tokenId: number, collectionName?: string): DemoNft {
  if (!collectionName) {
    const known = DEMO_NFTS.find((n) => n.tokenId === tokenId);
    if (known) return known;
  }
  return {
    tokenId,
    name: `${collectionName ?? "Qimisyu Genesis"} #${tokenId}`,
    priceQms: null,
    rarityRank: 0,
    rarityScore: 0,
    owner: "—",
    hue: (tokenId * 47) % 360,
    traits: [],
  };
}

/** Default item resolver: Genesis naming/art when no resolver is given. */
function defaultItemFor(tokenId: number): CollectionItem {
  const nft = nftFor(tokenId);
  return {
    tokenId,
    name: nft.name,
    hue: nft.hue,
    traits: nft.traits,
  };
}

function ItemCell({ item }: { item: CollectionItem }) {
  return (
    <span className="activity-item">
      <span className="activity-thumb">
        <NftArt
          tokenId={item.tokenId}
          hue={item.hue}
          size="36px"
          imageUrl={item.imageUrl}
          label={item.name}
        />
      </span>
      {item.name}
    </span>
  );
}

/* ---------------- Offers ---------------- */

export function OffersPanel({
  stats,
  activity,
  collection,
  itemFor,
  loading,
  error,
  onSelect,
}: {
  stats?: CollectionStats;
  activity?: ActivityItem[];
  /** Restrict offer timestamps to this collection. */
  collection?: Address;
  itemFor?: (tokenId: number) => CollectionItem;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  onSelect: (item: CollectionItem) => void;
}) {
  const resolveItem = itemFor ?? defaultItemFor;
  const offers = useMemo(() => {
    const rows: { tokenId: number; buyer: string; amount: bigint; madeAt?: Date }[] = [];
    for (const token of stats?.byToken.values() ?? []) {
      for (const offer of token.offers) {
        const made = (activity ?? []).find(
          (i) =>
            i.type === "offer" &&
            (!collection || i.collection.toLowerCase() === collection.toLowerCase()) &&
            i.tokenId === token.tokenId &&
            i.from?.toLowerCase() === offer.buyer.toLowerCase(),
        );
        rows.push({
          tokenId: Number(token.tokenId),
          buyer: offer.buyer,
          amount: offer.amount,
          madeAt: made?.timestamp,
        });
      }
    }
    return rows.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
  }, [stats, activity, collection]);

  useProfiles(offers.map((o) => o.buyer));

  if (loading) return <p className="muted">Loading…</p>;
  if (error)
    return (
      <p className="notice">Offers are unavailable right now.</p>
    );
  if (offers.length === 0)
    return (
      <p className="muted">No offers yet.</p>
    );

  return (
    <div className="activity-table" role="table" aria-label="Active offers">
      <div className="data-row offers-row activity-header">
        <span>Item</span>
        <span>Offer</span>
        <span>From</span>
        <span>Time</span>
      </div>
      {offers.map((offer) => (
        <div key={`${offer.tokenId}-${offer.buyer}`} className="data-row offers-row">
          <button
            className="offers-item-button"
            onClick={() => onSelect(resolveItem(offer.tokenId))}
            title="Open item to accept this offer"
          >
            <ItemCell item={resolveItem(offer.tokenId)} />
          </button>
          <span>
            <strong>{formatQms(offer.amount)} QMS</strong>
          </span>
          <span>
            <UserBadge address={offer.buyer} size={22} />
          </span>
          <span>{offer.madeAt ? relativeTime(offer.madeAt) : "—"}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Holders ---------------- */

export function HoldersPanel({
  holders,
  totalMinted,
  floorWei,
  itemFor,
  loading,
  error,
}: {
  holders: Holder[];
  totalMinted?: number;
  floorWei?: bigint;
  itemFor?: (tokenId: number) => CollectionItem;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
}) {
  const resolveItem = itemFor ?? defaultItemFor;
  useProfiles(holders.map((h) => h.address));

  if (loading) return <p className="muted">Loading holders…</p>;
  if (error)
    return <p className="notice">Holders are unavailable right now.</p>;
  if (holders.length === 0) return <p className="muted">No holders yet.</p>;

  return (
    <>
      <p>
        <strong>{holders.length} owners</strong>
      </p>
      <div className="activity-table" role="table" aria-label="Holders">
        <div className="data-row holders-row activity-header">
          <span>User</span>
          <span>Owned</span>
          <span>% owned</span>
          <span>Items</span>
          <span>Est. value</span>
        </div>
        {holders.map((holder) => {
          const estWei =
            floorWei !== undefined ? floorWei * BigInt(holder.tokenIds.length) : undefined;
          return (
            <div key={holder.address} className="data-row holders-row">
              <UserBadge address={holder.address} size={24} />
              <span>
                <strong>{holder.tokenIds.length}</strong>
              </span>
              <span className="muted">
                {totalMinted
                  ? `${((holder.tokenIds.length / totalMinted) * 100).toFixed(1)}%`
                  : "—"}
              </span>
              <span className="holder-items">
                {holder.tokenIds.slice(0, 5).map((id) => {
                  const item = resolveItem(id);
                  return (
                    <span key={id} className="activity-thumb" title={item.name}>
                      <NftArt
                        tokenId={id}
                        hue={item.hue}
                        size="30px"
                        imageUrl={item.imageUrl}
                        label={item.name}
                      />
                    </span>
                  );
                })}
                {holder.tokenIds.length > 5 && (
                  <span>+{holder.tokenIds.length - 5}</span>
                )}
              </span>
              <span>
                {estWei !== undefined ? (
                  <>
                    {formatQms(estWei)} QMS
                  </>
                ) : (
                  <span className="muted">—</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ---------------- Traits ---------------- */

export function TraitsPanel({
  items,
  stats,
  loading,
  error,
  selectedTrait,
  onPick,
}: {
  /**
   * Items whose traits are known: real metadata items for collections
   * with a baseURI, the known Genesis #1–12 otherwise. Counts cover
   * exactly these items — nothing is invented for unloaded tokens.
   */
  items: CollectionItem[];
  stats?: CollectionStats;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  selectedTrait: string;
  onPick: (trait: string) => void;
}) {
  const groups = useMemo(() => {
    const byType = new Map<string, Map<string, number[]>>();
    for (const item of items) {
      for (const trait of item.traits) {
        let values = byType.get(trait.type);
        if (!values) byType.set(trait.type, (values = new Map()));
        const ids = values.get(trait.value) ?? [];
        ids.push(item.tokenId);
        values.set(trait.value, ids);
      }
    }
    return [...byType.entries()].map(([type, values]) => ({
      type,
      values: [...values.entries()]
        .map(([value, tokenIds]) => ({ value, tokenIds }))
        .sort((a, b) => b.tokenIds.length - a.tokenIds.length),
    }));
  }, [items]);

  if (groups.length === 0) {
    return <p className="muted">No traits yet.</p>;
  }

  return (
    <>
      {(loading || error) && (
        <p className="muted">{loading ? "Loading…" : "Prices are unavailable right now."}</p>
      )}
      {groups.map((group) => (
        <section key={group.type} className="trait-group">
          <h3>{group.type}</h3>
          <div className="activity-table">
            <div className="data-row traits-row activity-header">
              <span>Value</span>
              <span>Items</span>
              <span>Floor</span>
              <span>Best offer</span>
              <span />
            </div>
            {group.values.map(({ value, tokenIds }) => {
              const key = `${group.type}: ${value}`;
              const summary = summarize(stats, tokenIds);
              return (
                <div key={key} className="data-row traits-row">
                  <span>
                    <strong>{value}</strong>
                    {selectedTrait === key && <span> · filtering</span>}
                  </span>
                  <span>
                    {tokenIds.length}
                  </span>
                  <span>
                    {summary.floor !== undefined ? (
                      <>
                        {formatQms(summary.floor)} QMS
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </span>
                  <span>
                    {summary.bestOffer !== undefined ? (
                      `${formatQms(summary.bestOffer)} QMS`
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </span>
                  <span>
                    <button className="chip" onClick={() => onPick(key)}>
                      View items
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

/* ---------------- Analytics ---------------- */

function Sparkline({ points, unit }: { points: SeriesPoint[]; unit: string }) {
  const width = 320;
  const height = 72;
  const pad = 6;
  const values = points.map((p) => p.value);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const x = (i: number) =>
    points.length <= 1 ? width / 2 : pad + (i / (points.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="sparkline"
      role="img"
      aria-label={`Chart, max ${max} ${unit}`}
      preserveAspectRatio="none"
    >
      {points.length > 1 && (
        <polyline points={line} fill="none" stroke="var(--a2)" strokeWidth="2" />
      )}
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.value)} r="2.5" fill="var(--a2)">
          <title>
            {new Date(p.time).toLocaleString()} — {p.value} {unit}
          </title>
        </circle>
      ))}
    </svg>
  );
}

export function AnalyticsPanel({
  activity,
  collection,
  loading,
  error,
}: {
  activity?: ActivityItem[];
  /** Restrict volume/sales/floor replay to this collection. */
  collection?: Address;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
}) {
  const [range, setRange] = useState<RangeKey>("7d");
  const data = useMemo(
    () => (activity ? analyticsFor(activity, range, Date.now(), collection) : undefined),
    [activity, range, collection],
  );

  if (loading) return <p className="muted">Loading…</p>;
  if (error || !data)
    return (
      <p className="notice">Analytics are unavailable right now.</p>
    );

  const rangeLabel = RANGES.find((r) => r.key === range)?.label;
  return (
    <>
      <div className="activity-chips" role="tablist" aria-label="Analytics range">
        {RANGES.map((r) => (
          <button
            key={r.key}
            role="tab"
            aria-selected={range === r.key}
            className={`chip${range === r.key ? " chip-active" : ""}`}
            onClick={() => setRange(r.key)}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="analytics-grid">
        <div className="stat">
          <div className="label">Volume · {rangeLabel}</div>
          <div className="value">{data.volumeQms.toFixed(2)} QMS</div>
          <Sparkline points={data.volumeSeries} unit="QMS" />
        </div>
        <div className="stat">
          <div className="label">Sales · {rangeLabel}</div>
          <div className="value">{data.sales}</div>
          <Sparkline points={data.salesSeries} unit="sales" />
        </div>
        <div className="stat">
          <div className="label">Floor price · {rangeLabel}</div>
          <div className="value">
            {data.floorQms !== undefined ? `${data.floorQms} QMS` : "—"}
          </div>
          {data.floorSeries.length > 0 ? (
            <Sparkline points={data.floorSeries} unit="QMS" />
          ) : (
            <p className="muted">No listings in this range.</p>
          )}
        </div>
      </div>
    </>
  );
}
