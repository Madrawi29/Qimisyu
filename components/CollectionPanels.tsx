"use client";

import { useMemo, useState } from "react";
import { relativeTime } from "@/components/ActivityFeed";
import { NftArt } from "@/components/NftArt";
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

export function nftFor(tokenId: number): DemoNft {
  return (
    DEMO_NFTS.find((n) => n.tokenId === tokenId) ?? {
      tokenId,
      name: `Qimisyu Genesis #${tokenId}`,
      priceQms: null,
      rarityRank: 0,
      rarityScore: 0,
      owner: "—",
      hue: (tokenId * 47) % 360,
      traits: [],
    }
  );
}

function usd(wei: bigint, qmsPriceUsdc?: number): string | undefined {
  return qmsPriceUsdc !== undefined
    ? `≈ $${(Number(formatQms(wei)) * qmsPriceUsdc).toFixed(2)}`
    : undefined;
}

function ItemCell({ tokenId }: { tokenId: number }) {
  const nft = nftFor(tokenId);
  return (
    <span className="activity-item">
      <span className="activity-thumb">
        <NftArt tokenId={tokenId} hue={nft.hue} size="36px" />
      </span>
      {nft.name}
      {nft.rarityRank > 0 && <span className="muted small">Rank #{nft.rarityRank}</span>}
    </span>
  );
}

/* ---------------- Offers ---------------- */

export function OffersPanel({
  stats,
  activity,
  qmsPriceUsdc,
  loading,
  error,
  onSelect,
}: {
  stats?: CollectionStats;
  activity?: ActivityItem[];
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  onSelect: (nft: DemoNft) => void;
}) {
  const offers = useMemo(() => {
    const rows: { tokenId: number; buyer: string; amount: bigint; madeAt?: Date }[] = [];
    for (const token of stats?.byToken.values() ?? []) {
      for (const offer of token.offers) {
        const made = (activity ?? []).find(
          (i) =>
            i.type === "offer" &&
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
  }, [stats, activity]);

  useProfiles(offers.map((o) => o.buyer));

  if (loading) return <p className="muted">Loading live offers…</p>;
  if (error)
    return (
      <p className="notice">
        Live offers are unavailable right now (QMSScan or RPC did not respond).
      </p>
    );
  if (offers.length === 0)
    return (
      <p className="muted">
        No active offers yet. Escrowed offers on Genesis items will appear here, highest first —
        owners can accept them from the item view.
      </p>
    );

  return (
    <div className="activity-table" role="table" aria-label="Active offers">
      <div className="data-row offers-row activity-header muted small">
        <span>Item</span>
        <span>Offer</span>
        <span>From</span>
        <span>Time</span>
      </div>
      {offers.map((offer) => (
        <div key={`${offer.tokenId}-${offer.buyer}`} className="data-row offers-row">
          <button
            className="offers-item-button"
            onClick={() => onSelect(nftFor(offer.tokenId))}
            title="Open item to accept this offer"
          >
            <ItemCell tokenId={offer.tokenId} />
          </button>
          <span>
            <strong>{formatQms(offer.amount)} QMS</strong>
            {usd(offer.amount, qmsPriceUsdc) && (
              <span className="muted small"> {usd(offer.amount, qmsPriceUsdc)}</span>
            )}
          </span>
          <span>
            <UserBadge address={offer.buyer} size={22} />
          </span>
          <span className="muted small">
            {offer.madeAt ? relativeTime(offer.madeAt) : "—"}
          </span>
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
  qmsPriceUsdc,
  loading,
  error,
  exact,
}: {
  holders: Holder[];
  totalMinted?: number;
  floorWei?: bigint;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  /** True when owners come from ownerOf reads, false from activity. */
  exact: boolean;
}) {
  useProfiles(holders.map((h) => h.address));

  if (loading) return <p className="muted">Loading holders…</p>;
  if (error)
    return <p className="notice">Holders are unavailable right now (RPC did not respond).</p>;
  if (holders.length === 0) return <p className="muted">No holders yet — nothing minted.</p>;

  return (
    <>
      <p className="muted small">
        {holders.length} unique owners
        {totalMinted ? ` of ${totalMinted} minted items` : ""} ·{" "}
        {exact ? "read live via ownerOf" : "derived from transfer history"} · est. value =
        owned × floor price
      </p>
      <div className="activity-table" role="table" aria-label="Holders">
        <div className="data-row holders-row activity-header muted small">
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
                {holder.tokenIds.slice(0, 5).map((id) => (
                  <span key={id} className="activity-thumb" title={`#${id}`}>
                    <NftArt tokenId={id} hue={nftFor(id).hue} size="30px" />
                  </span>
                ))}
                {holder.tokenIds.length > 5 && (
                  <span className="muted small">+{holder.tokenIds.length - 5}</span>
                )}
              </span>
              <span>
                {estWei !== undefined ? (
                  <>
                    {formatQms(estWei)} QMS
                    {usd(estWei, qmsPriceUsdc) && (
                      <span className="muted small"> {usd(estWei, qmsPriceUsdc)}</span>
                    )}
                  </>
                ) : (
                  <span className="muted">— (no floor)</span>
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
  stats,
  qmsPriceUsdc,
  loading,
  error,
  selectedTrait,
  onPick,
}: {
  stats?: CollectionStats;
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
  selectedTrait: string;
  onPick: (trait: string) => void;
}) {
  const groups = useMemo(() => {
    const byType = new Map<string, Map<string, number[]>>();
    for (const nft of DEMO_NFTS) {
      for (const trait of nft.traits) {
        let values = byType.get(trait.type);
        if (!values) byType.set(trait.type, (values = new Map()));
        const ids = values.get(trait.value) ?? [];
        ids.push(nft.tokenId);
        values.set(trait.value, ids);
      }
    }
    return [...byType.entries()].map(([type, values]) => ({
      type,
      values: [...values.entries()]
        .map(([value, tokenIds]) => ({ value, tokenIds }))
        .sort((a, b) => b.tokenIds.length - a.tokenIds.length),
    }));
  }, []);

  return (
    <>
      <p className="muted small">
        Trait metadata covers the first {DEMO_NFTS.length} Genesis items. Floor and best offer
        per trait are live on-chain; pick a trait to filter Items and Activity.
        {loading && " Loading live prices…"}
        {error && " Live prices unavailable right now."}
      </p>
      {groups.map((group) => (
        <section key={group.type} className="trait-group">
          <h3>{group.type}</h3>
          <div className="activity-table">
            <div className="data-row traits-row activity-header muted small">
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
                    {selectedTrait === key && <span className="muted small"> · filtering</span>}
                  </span>
                  <span>
                    {tokenIds.length}{" "}
                    <span className="muted small">
                      ({((tokenIds.length / DEMO_NFTS.length) * 100).toFixed(0)}%)
                    </span>
                  </span>
                  <span>
                    {summary.floor !== undefined ? (
                      <>
                        {formatQms(summary.floor)} QMS
                        {usd(summary.floor, qmsPriceUsdc) && (
                          <span className="muted small"> {usd(summary.floor, qmsPriceUsdc)}</span>
                        )}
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
        <polyline points={line} fill="none" stroke="var(--accent-2)" strokeWidth="2" />
      )}
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.value)} r="2.5" fill="var(--accent-2)">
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
  qmsPriceUsdc,
  loading,
  error,
}: {
  activity?: ActivityItem[];
  qmsPriceUsdc?: number;
  loading: boolean;
  error: boolean;
}) {
  const [range, setRange] = useState<RangeKey>("7d");
  const data = useMemo(
    () => (activity ? analyticsFor(activity, range) : undefined),
    [activity, range],
  );

  if (loading) return <p className="muted">Loading analytics…</p>;
  if (error || !data)
    return (
      <p className="notice">
        Analytics are unavailable right now (QMSScan did not respond). They are computed live
        from contract logs.
      </p>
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
          <div className="sub">
            {qmsPriceUsdc !== undefined
              ? `≈ $${(data.volumeQms * qmsPriceUsdc).toFixed(2)} via QWAP`
              : "Sales + accepted offers"}
          </div>
          <Sparkline points={data.volumeSeries} unit="QMS" />
        </div>
        <div className="stat">
          <div className="label">Sales · {rangeLabel}</div>
          <div className="value">{data.sales}</div>
          <div className="sub">Completed sales in range</div>
          <Sparkline points={data.salesSeries} unit="sales" />
        </div>
        <div className="stat">
          <div className="label">Floor price · {rangeLabel}</div>
          <div className="value">
            {data.floorQms !== undefined ? `${data.floorQms} QMS` : "—"}
          </div>
          <div className="sub">
            {data.floorSeries.length > 1
              ? "Replayed from listing events"
              : "Too few listing events for a curve yet"}
          </div>
          {data.floorSeries.length > 0 ? (
            <Sparkline points={data.floorSeries} unit="QMS" />
          ) : (
            <p className="muted small">No listings in this range.</p>
          )}
        </div>
      </div>
      <p className="muted small">
        Computed live from marketplace logs. Sparse ranges show the real points only — no
        invented curve.
      </p>
    </>
  );
}
