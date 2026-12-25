"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { NftArt } from "@/components/NftArt";
import { qimisyuCollectionAbi } from "@/lib/abis";
import { GENESIS, QIMISYU_CONTRACTS, explorerAddressUrl, publicClient } from "@/lib/config";
import { LIVE_DROPS, UPCOMING_DROPS, type Drop } from "@/lib/drops";
import { collectionStats, formatQms, type CollectionStats } from "@/lib/marketStats";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useMarketStats } from "@/lib/useMarketStats";

/**
 * Home is the Drops page: hero, live drops, upcoming drops, then a
 * compact marketplace summary. It deliberately does not dump Genesis
 * items here — those live on the collection page.
 *
 * Every number on a drop card is read live: mint price / minted /
 * supply / phase from the collection contract, floor / top offer from
 * marketplace stats. Loading and error states say so instead of
 * falling back to demo figures.
 */

interface ChainDropState {
  mintPriceWei: bigint;
  totalMinted: number;
  maxSupply: number;
  /** 0 = closed, 1 = allowlist, 2 = public (see QimisyuCollection). */
  phase: number;
  paused: boolean;
}

/** A drop plus page-local presentation flags (browser-launched drops). */
interface PageDrop extends Drop {
  yours?: boolean;
  externalCollectionHref?: boolean;
}

const LAUNCHED_STORAGE_KEY = "qimisyu-launched-collections";

interface LaunchedCollection {
  name: string;
  symbol?: string;
  address: string;
}

async function readChainDropState(address: Address): Promise<ChainDropState> {
  const [mintPriceWei, totalMinted, maxSupply, phase, paused] = await Promise.all([
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "mintPrice" }),
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "totalMinted" }),
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "maxSupply" }),
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "phase" }),
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName: "paused" }),
  ]);
  return {
    mintPriceWei,
    totalMinted: Number(totalMinted),
    maxSupply: Number(maxSupply),
    phase: Number(phase),
    paused,
  };
}

function readLaunchedCollections(): LaunchedCollection[] {
  try {
    const raw = localStorage.getItem(LAUNCHED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LaunchedCollection[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c) =>
        c &&
        typeof c.name === "string" &&
        typeof c.address === "string" &&
        /^0x[0-9a-fA-F]{40}$/.test(c.address),
    );
  } catch {
    return [];
  }
}

function liveBadge(chain: ChainDropState | "error" | undefined): string {
  if (chain === undefined) return "CHECKING…";
  if (chain === "error") return "STATUS UNAVAILABLE";
  if (chain.paused) return "PAUSED";
  if (chain.phase === 0) return "MINT CLOSED";
  if (chain.phase === 1) return "LIVE · ALLOWLIST";
  return "LIVE";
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

function DropStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="directory-stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

function LiveDropCard({
  drop,
  chain,
  stats,
  statsLoading,
  statsError,
}: {
  drop: PageDrop;
  chain: ChainDropState | "error" | undefined;
  stats: CollectionStats | undefined;
  statsLoading: boolean;
  statsError: boolean;
}) {
  const readyChain = chain !== undefined && chain !== "error" ? chain : undefined;
  const chainState = chain === undefined ? "loading" : chain === "error" ? "error" : "ready";
  const statsState = statsLoading ? "loading" : statsError ? "error" : "ready";
  const mintOpen = readyChain !== undefined && readyChain.phase > 0 && !readyChain.paused;
  const mintKnownClosed = readyChain !== undefined && !mintOpen;
  const mintedPct =
    readyChain !== undefined && readyChain.maxSupply > 0
      ? Math.min(100, (readyChain.totalMinted / readyChain.maxSupply) * 100)
      : 0;

  return (
    <article className="directory-card">
      <div className="directory-art">
        <NftArt tokenId={drop.artwork.seed} hue={drop.artwork.hue} />
        <span className="badge badge-yours">{liveBadge(chain)}</span>
      </div>
      <div className="directory-body">
        <div className="directory-name">
          {drop.name}
          {drop.symbol && <span className="muted"> · {drop.symbol}</span>}
        </div>

        <div className="directory-stats">
          <DropStat
            label="Mint price"
            value={
              readyChain
                ? `${formatQms(readyChain.mintPriceWei)} QMS`
                : chainState === "loading"
                  ? "…"
                  : "Unavailable"
            }
          />
          <DropStat
            label="Floor"
            value={qmsStat(stats?.floor, statsState, "No listings yet")}
          />
          <DropStat
            label="Top offer"
            value={qmsStat(stats?.bestOffer, statsState, "No offers yet")}
          />
        </div>

        <div style={{ marginTop: 16 }}>
          {readyChain ? (
            <>
              <div
                className="progress"
                role="progressbar"
                aria-label={`${drop.name} mint progress`}
                aria-valuenow={Math.round(mintedPct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div style={{ width: `${mintedPct}%` }} />
              </div>
              <div className="mint-progress-label">
                {readyChain.totalMinted.toLocaleString()} /{" "}
                {readyChain.maxSupply.toLocaleString()} minted
              </div>
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {chainState === "loading" ? "Loading…" : "Mint progress unavailable."}
            </p>
          )}
        </div>

        <div className="hero-actions" style={{ marginTop: 18 }}>
          {drop.mintHref &&
            (mintKnownClosed ? (
              <button className="btn btn-primary" disabled>
                {readyChain?.paused ? "Mint paused" : "Mint closed"}
              </button>
            ) : (
              <Link className="btn btn-primary" href={drop.mintHref}>
                Mint
              </Link>
            ))}
          {drop.collectionHref &&
            (drop.externalCollectionHref ? (
              <a className="btn" href={drop.collectionHref} target="_blank" rel="noreferrer">
                View on QMSScan ↗
              </a>
            ) : (
              <Link className="btn" href={drop.collectionHref}>
                View collection
              </Link>
            ))}
          {drop.yours && (
            <Link className="btn btn-ghost" href="/marketplace">
              Marketplace
            </Link>
          )}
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
        <span className="badge badge-yours" style={{ color: "var(--warn)", borderColor: "var(--warn)" }}>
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
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [priceError, setPriceError] = useState(false);
  const [chainByAddress, setChainByAddress] = useState<
    Map<string, ChainDropState | "error">
  >(new Map());
  const [launchedDrops, setLaunchedDrops] = useState<PageDrop[]>([]);
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();

  useEffect(() => {
    getQmsPriceUsdc()
      .then(setQmsPrice)
      .catch(() => setPriceError(true));
  }, []);

  // Live chain state for the curated live drops, plus any collection
  // this browser launched whose mint is verifiably open on-chain.
  // Launched collections that are closed, paused, or unreadable are
  // left out rather than shown as live on a guess.
  useEffect(() => {
    let cancelled = false;
    const genesisAddress = QIMISYU_CONTRACTS.genesisCollection?.toLowerCase();
    const launched = readLaunchedCollections().filter(
      (c) => c.address.toLowerCase() !== genesisAddress,
    );
    const curatedAddresses = LIVE_DROPS.map((d) => d.collectionAddress).filter(
      (a): a is Address => Boolean(a),
    );

    void (async () => {
      const results = new Map<string, ChainDropState | "error">();
      await Promise.all([
        ...curatedAddresses.map(async (address) => {
          try {
            results.set(address.toLowerCase(), await readChainDropState(address));
          } catch {
            results.set(address.toLowerCase(), "error");
          }
        }),
        ...launched.map(async (c) => {
          try {
            results.set(
              c.address.toLowerCase(),
              await readChainDropState(c.address as Address),
            );
          } catch {
            results.set(c.address.toLowerCase(), "error");
          }
        }),
      ]);
      if (cancelled) return;
      setChainByAddress(results);
      setLaunchedDrops(
        launched.flatMap((c): PageDrop[] => {
          const chain = results.get(c.address.toLowerCase());
          if (!chain || chain === "error" || chain.phase === 0 || chain.paused) return [];
          return [
            {
              id: c.address.toLowerCase(),
              name: c.name,
              symbol: typeof c.symbol === "string" ? c.symbol : undefined,
              description: "",
              artwork: { hue: 160, seed: 1 },
              collectionAddress: c.address as Address,
              collectionHref: explorerAddressUrl(c.address),
              externalCollectionHref: true,
              yours: true,
            },
          ];
        }),
      );
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const liveDrops = useMemo<PageDrop[]>(() => [...LIVE_DROPS, ...launchedDrops], [launchedDrops]);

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
          <Link href="/launchpad">Open launchpad →</Link>
        </div>
        <div className="directory-grid" style={dropsGridStyle}>
          {liveDrops.map((drop) => (
            <LiveDropCard
              key={drop.id}
              drop={drop}
              chain={
                drop.collectionAddress
                  ? chainByAddress.get(drop.collectionAddress.toLowerCase())
                  : "error"
              }
              stats={collectionStats(stats, drop.collectionAddress)}
              statsLoading={statsLoading}
              statsError={statsError}
            />
          ))}
        </div>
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
