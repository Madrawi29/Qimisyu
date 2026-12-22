"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  GENESIS,
  QIMISYU_CONTRACTS,
  explorerAddressUrl,
  publicClient,
  shortAddress,
} from "@/lib/config";
import {
  OWNER_SCAN_LIMIT,
  fetchOwners,
  holdersFromOwners,
  ownersFromActivity,
  volumeStats,
} from "@/lib/collectionInsights";
import { collectionStats, formatQms } from "@/lib/marketStats";
import { useActivity } from "@/lib/useActivity";
import { useMarketStats } from "@/lib/useMarketStats";
import { NftArt } from "./NftArt";

/**
 * Marketplace landing page: a directory of collections (OpenSea style),
 * not the inside of one collection. Clicking a collection card opens its
 * full collection page. Stats are live on-chain, shared through the same
 * module caches the collection page uses.
 *
 * Collections shown: Qimisyu Genesis (the live collection) plus any
 * collections this browser launched via /launch (localStorage). There is
 * no indexer yet, so other users' launched collections cannot be listed
 * here — the UI says so instead of inventing collections.
 */

interface LaunchedCollection {
  name: string;
  symbol: string;
  address: string;
  owner: string;
  at: string;
}

const STORAGE_KEY = "qimisyu-launched-collections";

type SortTab = "all" | "trending" | "top-volume";

const TABS: { key: SortTab; label: string }[] = [
  { key: "all", label: "All collections" },
  { key: "trending", label: "Trending" },
  { key: "top-volume", label: "Top by volume" },
];

interface CardData {
  key: string;
  name: string;
  symbol?: string;
  address: Address;
  href?: string;
  external?: boolean;
  yours?: boolean;
  floor?: bigint;
  topOffer?: bigint;
  listedCount?: number;
  volume24h?: bigint;
  totalVolume?: bigint;
  owners?: number;
  itemsMinted?: number;
  statsError: boolean;
  activityError: boolean;
}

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
  return n === undefined ? "—" : String(n);
}

function CollectionCard({ card, loading }: { card: CardData; loading: boolean }) {
  const body = (
    <>
      <div className="directory-art">
        <NftArt tokenId={1} hue={card.yours ? 160 : 262} />
        <span className="badge badge-chain">QMS TESTNET</span>
        {card.yours && <span className="badge badge-yours">YOURS</span>}
      </div>
      <div className="directory-body">
        <div className="directory-name">
          {card.name}
          {card.symbol && <span className="muted"> · {card.symbol}</span>}
        </div>
        <div className="muted small">{shortAddress(card.address)}</div>
        <div className="directory-stats">
          <Stat label="Floor" value={qmsOrDash(card.floor, card.statsError, loading)} />
          <Stat label="Top offer" value={qmsOrDash(card.topOffer, card.statsError, loading)} />
          <Stat
            label="Volume"
            value={qmsOrDash(card.totalVolume, card.activityError, loading)}
          />
          <Stat
            label="Listed"
            value={countOrDash(card.listedCount, card.statsError, loading)}
          />
          <Stat label="Owners" value={countOrDash(card.owners, false, loading)} />
          <Stat label="Items" value={countOrDash(card.itemsMinted, false, loading)} />
        </div>
        {card.yours && (
          <p className="muted small">
            Full collection page for launched collections arrives with the indexer —
            this card opens the contract on QMSScan for now.
          </p>
        )}
      </div>
    </>
  );
  if (card.href && !card.external) {
    return (
      <Link href={card.href} className="directory-card">
        {body}
      </Link>
    );
  }
  return (
    <a
      href={card.href ?? explorerAddressUrl(card.address)}
      target="_blank"
      rel="noreferrer"
      className="directory-card"
    >
      {body}
    </a>
  );
}

/** totalMinted + unique owners for one collection contract (ownerOf scan, capped). */
async function fetchMintedAndOwners(
  address: Address,
  genesisOwners?: Map<string, Address>,
): Promise<{ minted?: number; owners?: number }> {
  const minted = Number(
    await publicClient.readContract({
      address,
      abi: qimisyuCollectionAbi,
      functionName: "totalMinted",
    }),
  );
  if (genesisOwners) {
    return { minted, owners: holdersFromOwners(genesisOwners).length };
  }
  if (minted > OWNER_SCAN_LIMIT) return { minted };
  const owners = new Map<string, Address>();
  const ids = Array.from({ length: minted }, (_, i) => i + 1);
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        const owner = await publicClient.readContract({
          address,
          abi: qimisyuCollectionAbi,
          functionName: "ownerOf",
          args: [BigInt(id)],
        });
        owners.set(String(id), owner as Address);
      } catch {
        // Burned / nonexistent token: skip.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(10, ids.length) }, worker));
  return { minted, owners: holdersFromOwners(owners).length };
}

export function CollectionsDirectory() {
  const [tab, setTab] = useState<SortTab>("all");
  const [launched, setLaunched] = useState<LaunchedCollection[]>([]);
  const [chainInfo, setChainInfo] = useState<
    Map<string, { minted?: number; owners?: number }>
  >(new Map());
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();
  const { items: activity, loading: activityLoading, error: activityError } = useActivity();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as LaunchedCollection[];
      if (Array.isArray(parsed)) {
        setLaunched(
          parsed.filter(
            (c) =>
              c &&
              typeof c.name === "string" &&
              typeof c.address === "string" &&
              /^0x[0-9a-fA-F]{40}$/.test(c.address),
          ),
        );
      }
    } catch {
      // storage unavailable; directory just shows Genesis + launch CTA
    }
  }, []);

  const genesisAddress = QIMISYU_CONTRACTS.genesisCollection;

  // Minted/owners per collection, read once the launched list is known.
  useEffect(() => {
    if (!genesisAddress) return;
    let cancelled = false;
    const targets: Address[] = [
      genesisAddress,
      ...launched.map((c) => c.address as Address),
    ];
    (async () => {
      for (const address of targets) {
        try {
          // Genesis owners reuse the shared exact-scan cache when possible;
          // fetchOwners needs the minted count first, so read it here.
          let info: { minted?: number; owners?: number };
          if (address.toLowerCase() === genesisAddress.toLowerCase()) {
            const minted = Number(
              await publicClient.readContract({
                address,
                abi: qimisyuCollectionAbi,
                functionName: "totalMinted",
              }),
            );
            if (minted <= OWNER_SCAN_LIMIT) {
              const owners = await fetchOwners(minted);
              info = { minted, owners: holdersFromOwners(owners).length };
            } else if (activity) {
              info = {
                minted,
                owners: holdersFromOwners(ownersFromActivity(activity)).length,
              };
            } else {
              info = { minted };
            }
          } else {
            info = await fetchMintedAndOwners(address);
          }
          if (!cancelled) {
            setChainInfo((prev) => new Map(prev).set(address.toLowerCase(), info));
          }
        } catch {
          // Card keeps "—" for minted/owners; other stats still show.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // activity only matters for the >500-minted fallback; re-running then is fine.
  }, [genesisAddress, launched, activity]);

  const cards = useMemo<CardData[]>(() => {
    if (!genesisAddress) return [];
    const volumeFor = (address: Address) =>
      activity
        ? volumeStats(
            activity.filter(
              (i) => i.collection.toLowerCase() === address.toLowerCase(),
            ),
          )
        : undefined;
    const build = (
      base: Omit<CardData, "floor" | "topOffer" | "listedCount" | "volume24h" | "totalVolume" | "owners" | "itemsMinted" | "statsError" | "activityError">,
    ): CardData => {
      const s = collectionStats(stats, base.address);
      const v = volumeFor(base.address);
      const info = chainInfo.get(base.address.toLowerCase());
      return {
        ...base,
        floor: s?.floor,
        topOffer: s?.bestOffer,
        listedCount: stats ? (s?.listedCount ?? 0) : undefined,
        volume24h: v?.volume24h,
        totalVolume: v?.totalVolume,
        owners: info?.owners,
        itemsMinted: info?.minted,
        statsError,
        activityError,
      };
    };
    const all: CardData[] = [
      build({
        key: "genesis",
        name: GENESIS.name,
        symbol: GENESIS.symbol,
        address: genesisAddress,
        href: `/collection/${GENESIS.slug}`,
      }),
      ...launched
        .filter((c) => c.address.toLowerCase() !== genesisAddress.toLowerCase())
        .map((c) =>
          build({
            key: c.address.toLowerCase(),
            name: c.name,
            symbol: c.symbol,
            address: c.address as Address,
            href: explorerAddressUrl(c.address),
            external: true,
            yours: true,
          }),
        ),
    ];
    if (tab === "trending") {
      all.sort((a, b) => Number((b.volume24h ?? 0n) - (a.volume24h ?? 0n)));
    } else if (tab === "top-volume") {
      all.sort((a, b) => Number((b.totalVolume ?? 0n) - (a.totalVolume ?? 0n)));
    }
    return all;
  }, [genesisAddress, launched, stats, activity, chainInfo, statsError, activityError, tab]);

  const loading = statsLoading || activityLoading;

  return (
    <section>
      <div className="collection-header">
        <div className="eyebrow">QIMISYU Marketplace</div>
        <h1>Marketplace</h1>
        <p className="muted">
          Browse collections on QMS Testnet. Open a collection to see its items,
          offers, holders, traits, activity, and analytics.
        </p>
      </div>

      <div className="collection-tabs" role="tablist" aria-label="Collection sorting">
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

      {loading && <p className="muted">Loading live collection stats…</p>}
      {(statsError || activityError) && (
        <p className="notice">
          Some live stats could not be loaded from QMSScan right now; affected
          numbers show as unavailable instead of estimates.
        </p>
      )}

      <div className="directory-grid">
        {cards.map((card) => (
          <CollectionCard key={card.key} card={card} loading={loading} />
        ))}
        <Link href="/launch" className="directory-card directory-cta">
          <div className="directory-body">
            <div className="directory-name">Launch your collection</div>
            <p className="muted">
              Deploy your own NFT collection on QMS Testnet from your wallet —
              you own the contract, royalties, and mint proceeds.
            </p>
            <span className="btn btn-primary">Launch</span>
          </div>
        </Link>
      </div>

      {launched.length === 0 && (
        <p className="muted small" style={{ marginTop: 18 }}>
          Collections launched from this browser will appear here as “Your launched
          collections”. Listing every user&apos;s collection for everyone needs an
          indexer, which is still to come.
        </p>
      )}
    </section>
  );
}
