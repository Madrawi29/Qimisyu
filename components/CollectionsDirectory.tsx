"use client";

/**
 * Marketplace landing: directory of every collection from
 * lib/collections.ts fetchCollections() (registry + Genesis + this
 * browser's launched collections). Cards open the collection page —
 * never QMSScan. Stats are live: floor/top offer/listed from
 * marketplace stats, volume from activity, owners from a capped
 * ownerOf scan. No Launch CTA here; Launch lives in its own menu.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CollectionArt } from "@/components/LaunchDashboard";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  collectionHref,
  fetchCollections,
  isGenesis,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import { OWNER_SCAN_LIMIT, fetchOwners, volumeStats } from "@/lib/collectionInsights";
import { publicClient } from "@/lib/config";
import { formatMintStart, isUpcomingDrop } from "@/lib/drops";
import { collectionStats, formatQms } from "@/lib/marketStats";
import { useActivity } from "@/lib/useActivity";
import { useMarketStats } from "@/lib/useMarketStats";
import { useWallet } from "@/lib/wallet";

type SortTab = "all" | "trending" | "top-volume";

const TABS: { key: SortTab; label: string }[] = [
  { key: "all", label: "All collections" },
  { key: "trending", label: "Trending" },
  { key: "top-volume", label: "Top by volume" },
];

/** Owner scans are one read per token; cap how many collections scan. */
const MAX_OWNER_SCANS = 24;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="directory-stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

function qmsOrDash(wei: bigint | undefined, error: boolean, loading: boolean): string {
  if (error) return "Unavailable";
  if (loading) return "…";
  return wei === undefined ? "—" : `${formatQms(wei)} QMS`;
}

function countOrDash(n: number | undefined, error: boolean, loading: boolean): string {
  if (error) return "Unavailable";
  if (loading) return "…";
  return n === undefined ? "—" : n.toLocaleString();
}

interface CardData {
  info: CollectionInfo;
  yours: boolean;
  floor?: bigint;
  topOffer?: bigint;
  listedCount?: number;
  volume24h?: bigint;
  totalVolume?: bigint;
  owners?: number;
  ownersLoading: boolean;
}

function CollectionCard({
  card,
  statsLoading,
  statsError,
  activityLoading,
  activityError,
}: {
  card: CardData;
  statsLoading: boolean;
  statsError: boolean;
  activityLoading: boolean;
  activityError: boolean;
}) {
  const { info } = card;
  const soldOut = info.maxSupply > 0 && info.totalSupply >= info.maxSupply;
  const mintLabel = soldOut
    ? "Sold out"
    : info.paused
      ? "Paused"
      : isUpcomingDrop(info)
        ? `Upcoming · ${formatMintStart(info.mintStartsAt!)}`
        : info.phase === 2
          ? "Mint open"
          : info.phase === 1
            ? "Allowlist"
            : "Mint closed";
  return (
    <Link href={collectionHref(info)} className="directory-card">
      <div className="directory-art">
        <CollectionArt info={info} />
        {info.featured && (
          <span className="badge" style={{ left: 10 }}>
            Featured
          </span>
        )}
        {card.yours && <span className="badge badge-yours">Yours</span>}
      </div>
      <div className="directory-body">
        <div className="directory-name">
          {info.name}
          {info.symbol && <span className="muted"> · {info.symbol}</span>}
        </div>
        {info.description && (
          <p
            className="muted"
            style={{
              margin: "8px 0 0",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {info.description}
          </p>
        )}
        <div style={{ marginTop: 10 }}>
          <span className="badge-chip">{mintLabel}</span>
        </div>
        <div className="directory-stats">
          <Stat label="Floor" value={qmsOrDash(card.floor, statsError, statsLoading)} />
          <Stat
            label="Top offer"
            value={qmsOrDash(card.topOffer, statsError, statsLoading)}
          />
          <Stat
            label="Volume"
            value={qmsOrDash(card.totalVolume, activityError, activityLoading)}
          />
          <Stat
            label="Listed"
            value={countOrDash(card.listedCount, statsError, statsLoading)}
          />
          <Stat label="Owners" value={countOrDash(card.owners, false, card.ownersLoading)} />
          <Stat label="Items" value={info.totalSupply.toLocaleString()} />
        </div>
      </div>
    </Link>
  );
}

/** Unique owners via ownerOf scan (capped); undefined when too large. */
async function fetchOwnerCount(info: CollectionInfo): Promise<number | undefined> {
  if (info.totalSupply === 0) return 0;
  if (info.totalSupply > OWNER_SCAN_LIMIT) return undefined;
  if (isGenesis(info.address)) {
    const owners = await fetchOwners(info.totalSupply);
    return new Set([...owners.values()].map((a) => a.toLowerCase())).size;
  }
  const owners = new Set<string>();
  const ids = Array.from({ length: info.totalSupply }, (_, i) => i + 1);
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        const owner = await publicClient.readContract({
          address: info.address,
          abi: qimisyuCollectionAbi,
          functionName: "ownerOf",
          args: [BigInt(id)],
        });
        owners.add(owner.toLowerCase());
      } catch {
        // Nonexistent token: skip.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(10, ids.length) }, worker));
  return owners.size;
}

export function CollectionsDirectory() {
  const { address } = useWallet();
  const [tab, setTab] = useState<SortTab>("all");
  const [search, setSearch] = useState("");
  const [collections, setCollections] = useState<CollectionInfo[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [ownersByAddress, setOwnersByAddress] = useState<Map<string, number>>(new Map());
  const [ownersPending, setOwnersPending] = useState<Set<string>>(new Set());
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();
  const { items: activity, loading: activityLoading, error: activityError } =
    useActivity(collections?.map((c) => c.address));

  const reload = useCallback(async (force: boolean) => {
    setLoading(true);
    try {
      const next = force ? await refreshCollections() : await fetchCollections();
      setCollections(next);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload(false);
  }, [reload]);

  // Owner counts for the first collections small enough to scan exactly.
  useEffect(() => {
    if (!collections) return;
    let cancelled = false;
    const targets = collections
      .filter((c) => c.totalSupply <= OWNER_SCAN_LIMIT)
      .slice(0, MAX_OWNER_SCANS);
    setOwnersPending(new Set(targets.map((c) => c.address.toLowerCase())));
    void (async () => {
      for (const info of targets) {
        try {
          const owners = await fetchOwnerCount(info);
          if (!cancelled && owners !== undefined) {
            setOwnersByAddress((prev) =>
              new Map(prev).set(info.address.toLowerCase(), owners),
            );
          }
        } catch {
          // Owners stays "—" for this card; other stats still show.
        } finally {
          if (!cancelled) {
            setOwnersPending((prev) => {
              const next = new Set(prev);
              next.delete(info.address.toLowerCase());
              return next;
            });
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [collections]);

  const cards = useMemo<CardData[]>(() => {
    const query = search.trim().toLowerCase();
    const filtered = (collections ?? []).filter(
      (info) =>
        !query ||
        info.name.toLowerCase().includes(query) ||
        info.symbol.toLowerCase().includes(query) ||
        info.description.toLowerCase().includes(query),
    );
    const built = filtered.map((info): CardData => {
      const s = collectionStats(stats, info.address);
      const v = activity
        ? volumeStats(
            activity.filter(
              (i) => i.collection.toLowerCase() === info.address.toLowerCase(),
            ),
          )
        : undefined;
      return {
        info,
        yours: Boolean(
          address && info.owner.toLowerCase() === address.toLowerCase(),
        ),
        floor: s?.floor,
        topOffer: s?.bestOffer,
        listedCount: stats ? (s?.listedCount ?? 0) : undefined,
        volume24h: v?.volume24h,
        totalVolume: v?.totalVolume,
        owners: ownersByAddress.get(info.address.toLowerCase()),
        ownersLoading: ownersPending.has(info.address.toLowerCase()),
      };
    });
    if (tab === "trending") {
      built.sort((a, b) => {
        const diff = (b.volume24h ?? 0n) - (a.volume24h ?? 0n);
        return diff > 0n ? 1 : diff < 0n ? -1 : a.info.name.localeCompare(b.info.name);
      });
    } else if (tab === "top-volume") {
      built.sort((a, b) => {
        const diff = (b.totalVolume ?? 0n) - (a.totalVolume ?? 0n);
        return diff > 0n ? 1 : diff < 0n ? -1 : a.info.name.localeCompare(b.info.name);
      });
    }
    return built;
  }, [collections, search, stats, activity, ownersByAddress, ownersPending, address, tab]);

  return (
    <section>
      <div
        style={{
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div className="collection-tabs" role="tablist" aria-label="Collection sorting" style={{ margin: 0 }}>
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              className={`collection-tab${tab === t.key ? " collection-tab-active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search collections"
          aria-label="Search collections"
          style={{ flex: "1 1 220px", maxWidth: 340 }}
        />
      </div>

      {loading && collections === undefined ? (
        <p className="muted">Loading…</p>
      ) : error && collections === undefined ? (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ marginTop: 0 }}>Collections are unavailable right now.</p>
          <button className="btn" onClick={() => void reload(true)}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {(statsError || activityError) && (
            <p className="notice">Some stats are unavailable right now.</p>
          )}
          {cards.length === 0 ? (
            <p className="muted">
              {search.trim()
                ? `No collections match “${search.trim()}”.`
                : "No collections yet."}
            </p>
          ) : (
            <div className="directory-grid" style={{ marginTop: 18 }}>
              {cards.map((card) => (
                <CollectionCard
                  key={card.info.address.toLowerCase()}
                  card={card}
                  statsLoading={statsLoading}
                  statsError={statsError}
                  activityLoading={activityLoading}
                  activityError={activityError}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
