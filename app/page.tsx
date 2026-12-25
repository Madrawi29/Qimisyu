"use client";

/**
 * Home is the Drops page. Live drops come from lib/collections.ts
 * fetchCollections() — every collection whose mint is public, unpaused
 * and not sold out (Genesis, registry collections and this browser's
 * launched collections). Nothing is hardcoded: if Genesis mint closes
 * it leaves Live Drops, and a user collection appears as soon as its
 * mint opens. Upcoming drops stay honest-empty from lib/drops.ts.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CollectionArt } from "@/components/LaunchDashboard";
import { NftArt } from "@/components/NftArt";
import {
  collectionHref,
  fetchCollections,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import { GENESIS } from "@/lib/config";
import { UPCOMING_DROPS, isLiveDrop, type Drop } from "@/lib/drops";
import { collectionStats, formatQms, type CollectionStats } from "@/lib/marketStats";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useMarketStats } from "@/lib/useMarketStats";
import { useWallet } from "@/lib/wallet";

function DropStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="directory-stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

function qmsStat(
  wei: bigint | undefined,
  state: "loading" | "error" | "ready",
  emptyLabel: string,
): string {
  if (state === "loading") return "…";
  if (state === "error") return "Unavailable";
  return wei === undefined ? emptyLabel : `${formatQms(wei)} QMS`;
}

function LiveDropCard({
  info,
  stats,
  statsLoading,
  statsError,
  yours,
}: {
  info: CollectionInfo;
  stats: CollectionStats | undefined;
  statsLoading: boolean;
  statsError: boolean;
  yours: boolean;
}) {
  const statsState = statsLoading ? "loading" : statsError ? "error" : "ready";
  const mintedPct =
    info.maxSupply > 0
      ? Math.min(100, (info.totalSupply / info.maxSupply) * 100)
      : 0;
  const href = collectionHref(info);

  return (
    <article className="directory-card">
      <div className="directory-art">
        <CollectionArt info={info} />
        <span className="badge badge-yours">LIVE</span>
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
          {yours && <span className="muted"> · Yours</span>}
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

        <div className="directory-stats">
          <DropStat label="Mint price" value={`${formatQms(info.mintPriceWei)} QMS`} />
          <DropStat label="Floor" value={qmsStat(stats?.floor, statsState, "No listings yet")} />
          <DropStat
            label="Top offer"
            value={qmsStat(stats?.bestOffer, statsState, "No offers yet")}
          />
        </div>

        <div style={{ marginTop: 16 }}>
          <div
            className="progress"
            role="progressbar"
            aria-label={`${info.name} mint progress`}
            aria-valuenow={Math.round(mintedPct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div style={{ width: `${mintedPct}%` }} />
          </div>
          <div className="mint-progress-label">
            {info.totalSupply.toLocaleString()} / {info.maxSupply.toLocaleString()} minted
          </div>
        </div>

        <div className="hero-actions" style={{ marginTop: 18 }}>
          <Link className="btn btn-primary" href={href}>
            Mint
          </Link>
          <Link className="btn" href={href}>
            View collection
          </Link>
        </div>
      </div>
    </article>
  );
}

function UpcomingDropCard({ drop }: { drop: Drop }) {
  const startsAt = drop.startsAt ? new Date(drop.startsAt) : undefined;
  const startsLabel =
    startsAt && !Number.isNaN(startsAt.getTime())
      ? startsAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })
      : undefined;
  return (
    <article className="directory-card">
      <div className="directory-art">
        <NftArt tokenId={drop.artwork.seed} hue={drop.artwork.hue} />
        <span
          className="badge badge-yours"
          style={{ color: "var(--warn)", borderColor: "var(--warn)" }}
        >
          UPCOMING
        </span>
      </div>
      <div className="directory-body">
        <div className="directory-name">
          {drop.name}
          {drop.symbol && <span className="muted"> · {drop.symbol}</span>}
        </div>
        {startsLabel && <div className="mint-progress-label">Mint opens {startsLabel}</div>}
        {(drop.collectionHref || drop.mintHref) && (
          <div className="hero-actions" style={{ marginTop: 18 }}>
            {drop.collectionHref && (
              <Link className="btn" href={drop.collectionHref}>
                View collection
              </Link>
            )}
            {drop.mintHref && (
              <Link className="btn btn-ghost" href={drop.mintHref}>
                Mint page
              </Link>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export default function DropsPage() {
  const { address } = useWallet();
  const [collections, setCollections] = useState<CollectionInfo[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [priceError, setPriceError] = useState(false);
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();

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

  useEffect(() => {
    getQmsPriceUsdc()
      .then(setQmsPrice)
      .catch(() => setPriceError(true));
  }, []);

  const liveDrops = useMemo(
    () => (collections ?? []).filter(isLiveDrop),
    [collections],
  );

  const marketplaceTotals = useMemo(() => {
    if (!stats) return undefined;
    let listed = 0;
    let offers = 0;
    for (const entry of stats.values()) {
      listed += entry.listedCount;
      offers += entry.offerCount;
    }
    return { listed, offers };
  }, [stats]);

  const dropsGridStyle = {
    gridTemplateColumns: "repeat(auto-fill, minmax(min(420px, 100%), 1fr))",
  } as const;

  return (
    <>
      <section className="hero">
        <h1>Drops on QIMISYU.</h1>
        <div className="hero-actions">
          <a className="btn btn-primary" href="#live-drops">
            View live drops
          </a>
          <Link className="btn" href="/marketplace">
            Explore marketplace
          </Link>
          <Link className="btn btn-ghost" href="/launch">
            Launch a collection
          </Link>
        </div>
      </section>

      <section className="section" id="live-drops">
        <div className="section-head">
          <h2>Live Drops</h2>
          <span style={{ display: "inline-flex", gap: 14, alignItems: "center" }}>
            <button
              className="btn btn-ghost"
              onClick={() => void reload(true)}
              disabled={loading}
            >
              Refresh
            </button>
            <Link href="/launchpad">Open launchpad →</Link>
          </span>
        </div>
        {loading && collections === undefined ? (
          <p className="muted">Loading…</p>
        ) : error && collections === undefined ? (
          <div className="card" style={{ marginTop: 18 }}>
            <p style={{ marginTop: 0 }}>Drops are unavailable right now.</p>
            <button className="btn" onClick={() => void reload(true)}>
              Try again
            </button>
          </div>
        ) : liveDrops.length === 0 ? (
          <div className="card" style={{ marginTop: 18 }}>
            <p style={{ marginTop: 0 }}>
              <strong>No live drops yet</strong>
            </p>
            <Link className="btn" href="/launch">
              Launch a collection
            </Link>
          </div>
        ) : (
          <div className="directory-grid" style={dropsGridStyle}>
            {liveDrops.map((info) => (
              <LiveDropCard
                key={info.address.toLowerCase()}
                info={info}
                stats={collectionStats(stats, info.address)}
                statsLoading={statsLoading}
                statsError={statsError}
                yours={Boolean(
                  address && info.owner.toLowerCase() === address.toLowerCase(),
                )}
              />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Upcoming Drops</h2>
          <Link href="/launch">Launch your collection →</Link>
        </div>
        {UPCOMING_DROPS.length === 0 ? (
          <div
            className="card"
            style={{
              borderStyle: "dashed",
              display: "flex",
              gap: 18,
              alignItems: "center",
              flexWrap: "wrap",
              marginTop: 18,
            }}
          >
            <div
              aria-hidden="true"
              style={{
                width: 72,
                height: 72,
                borderRadius: 14,
                overflow: "hidden",
                flex: "none",
                opacity: 0.55,
              }}
            >
              <NftArt tokenId={7} hue={222} />
            </div>
            <div style={{ flex: "1 1 260px" }}>
              <strong>No upcoming drops yet</strong>
            </div>
            <Link className="btn" href="/launch">
              Launch a collection
            </Link>
          </div>
        ) : (
          <div className="directory-grid" style={dropsGridStyle}>
            {UPCOMING_DROPS.map((drop) => (
              <UpcomingDropCard key={drop.id} drop={drop} />
            ))}
          </div>
        )}
      </section>

      <section className="section" aria-label="Marketplace summary">
        <div className="section-head">
          <h2>Marketplace at a glance</h2>
          <Link href="/marketplace">View collections →</Link>
        </div>
        <div className="stats" style={{ margin: "18px 0 0" }}>
          <div className="stat">
            <div className="label">QMS price</div>
            <div className="value">
              {qmsPrice !== undefined
                ? `$${qmsPrice.toFixed(4)}`
                : priceError
                  ? "Unavailable"
                  : "Loading…"}
            </div>
          </div>
          <div className="stat">
            <div className="label">Collections</div>
            <div className="value">
              {collections === undefined ? "Loading…" : collections.length}
            </div>
          </div>
          <div className="stat">
            <div className="label">Active listings</div>
            <div className="value">
              {statsLoading
                ? "Loading…"
                : statsError
                  ? "Unavailable"
                  : (marketplaceTotals?.listed ?? 0)}
            </div>
          </div>
          <div className="stat">
            <div className="label">Active offers</div>
            <div className="value">
              {statsLoading
                ? "Loading…"
                : statsError
                  ? "Unavailable"
                  : (marketplaceTotals?.offers ?? 0)}
            </div>
          </div>
          <div className="stat">
            <div className="label">Marketplace fee</div>
            <div className="value">{GENESIS.marketplaceFeeBps / 100}%</div>
          </div>
        </div>
      </section>
    </>
  );
}
