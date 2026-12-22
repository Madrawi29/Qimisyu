"use client";

/**
 * Public profile page (/user/<name>). The username is resolved to a
 * wallet address behind the scenes for data reads, but the address is
 * never rendered anywhere on this page — visitors see the name, avatar,
 * items and activity only.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { ActivityFeed } from "@/components/ActivityFeed";
import { nftFor } from "@/components/CollectionPanels";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { UserAvatar } from "@/components/UserBadge";
import { qimisyuCollectionAbi } from "@/lib/abis";
import { GENESIS, QIMISYU_CONTRACTS, publicClient } from "@/lib/config";
import type { DemoNft } from "@/lib/demo";
import { collectionStats } from "@/lib/marketStats";
import { resolveName, useProfile, validateUsername } from "@/lib/profiles";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useMarketStats } from "@/lib/useMarketStats";
import { useWallet } from "@/lib/wallet";

type Resolution =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "found"; address: Address };

const OWNED_GRID_LIMIT = 100;

export function PublicProfile({ name }: { name: string }) {
  const { address: connected } = useWallet();
  const [resolution, setResolution] = useState<Resolution>({ kind: "loading" });
  const [ownedIds, setOwnedIds] = useState<number[] | undefined>();
  const [ownedCount, setOwnedCount] = useState<number | undefined>();
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const { stats, loading: statsLoading } = useMarketStats();

  const ownerAddress = resolution.kind === "found" ? resolution.address : undefined;
  const profile = useProfile(ownerAddress);
  // Prefer the casing stored on-chain over the casing in the URL.
  const displayName = profile?.name || name;
  const isSelf = Boolean(
    connected && ownerAddress && connected.toLowerCase() === ownerAddress.toLowerCase(),
  );

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (validateUsername(name)) {
      setResolution({ kind: "not-found" });
      return;
    }
    let cancelled = false;
    setResolution({ kind: "loading" });
    resolveName(name)
      .then((owner) => {
        if (cancelled) return;
        setResolution(owner ? { kind: "found", address: owner } : { kind: "not-found" });
      })
      .catch(() => {
        if (!cancelled) setResolution({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [name]);

  useEffect(() => {
    const collection = QIMISYU_CONTRACTS.genesisCollection;
    if (!ownerAddress || !collection) {
      setOwnedIds(undefined);
      setOwnedCount(undefined);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const count = await publicClient.readContract({
          address: collection,
          abi: qimisyuCollectionAbi,
          functionName: "balanceOf",
          args: [ownerAddress],
        });
        const indexes = Array.from(
          { length: Math.min(Number(count), OWNED_GRID_LIMIT) },
          (_, i) => i,
        );
        const ids = await Promise.all(
          indexes.map((i) =>
            publicClient.readContract({
              address: collection,
              abi: qimisyuCollectionAbi,
              functionName: "tokenOfOwnerByIndex",
              args: [ownerAddress, BigInt(i)],
            }),
          ),
        );
        if (!cancelled) {
          setOwnedCount(Number(count));
          setOwnedIds(ids.map(Number).sort((a, b) => a - b));
        }
      } catch {
        if (!cancelled) {
          setOwnedCount(undefined);
          setOwnedIds(undefined);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ownerAddress]);

  const genesisStats = collectionStats(stats, QIMISYU_CONTRACTS.genesisCollection);
  const { listedCount, offerCount } = useMemo(() => {
    if (!ownerAddress || !genesisStats) return { listedCount: undefined, offerCount: undefined };
    const wanted = ownerAddress.toLowerCase();
    let listed = 0;
    let offers = 0;
    for (const token of genesisStats.byToken.values()) {
      if (token.listingPrice !== undefined && token.seller?.toLowerCase() === wanted) listed++;
      offers += token.offers.filter((o) => o.buyer.toLowerCase() === wanted).length;
    }
    return { listedCount: listed, offerCount: offers };
  }, [ownerAddress, genesisStats]);

  if (resolution.kind === "loading") {
    return (
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1>{name}</h1>
        <p>Looking up this user on-chain…</p>
      </section>
    );
  }

  if (resolution.kind === "not-found") {
    return (
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1>No user named “{name}”.</h1>
        <p>
          Nobody has claimed this username on QIMISYU yet — it may be misspelled, or its owner
          renamed and released it. Names are claimed on the Profile page, first come, first
          served.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" href="/profile">
            Claim your username
          </Link>
          <Link className="btn btn-ghost" href="/marketplace">
            Browse marketplace
          </Link>
        </div>
      </section>
    );
  }

  if (resolution.kind === "error") {
    return (
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1>{name}</h1>
        <p className="notice">
          Could not read the profile registry from QMS Testnet right now. Please try again in a
          moment.
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="profile-head">
        <UserAvatar avatar={profile?.avatar} seed={displayName} size={96} alt={displayName} />
        <div className="profile-head-text">
          <p
            className="eyebrow"
            style={{
              color: "var(--accent-2)",
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              fontSize: "0.8rem",
              margin: "0 0 6px",
            }}
          >
            QIMISYU user
          </p>
          <h1>{displayName}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Collector on QMS Testnet · {GENESIS.name}
            {isSelf && (
              <>
                {" · "}
                <Link href="/profile">Edit your profile</Link>
              </>
            )}
          </p>
        </div>
      </section>

      <section className="stats" aria-label={`${displayName} statistics`}>
        <div className="stat">
          <div className="label">Genesis items owned</div>
          <div className="value">{ownedCount !== undefined ? ownedCount : "…"}</div>
          <div className="sub">Read live on-chain</div>
        </div>
        <div className="stat">
          <div className="label">Listed for sale</div>
          <div className="value">
            {listedCount !== undefined ? listedCount : statsLoading ? "…" : "—"}
          </div>
          <div className="sub">Active marketplace listings</div>
        </div>
        <div className="stat">
          <div className="label">Active offers</div>
          <div className="value">
            {offerCount !== undefined ? offerCount : statsLoading ? "…" : "—"}
          </div>
          <div className="sub">Escrowed on-chain in QMS</div>
        </div>
      </section>

      <section className="section">
        <h2>Items owned</h2>
        {ownedIds === undefined && <p className="muted">Loading items from the collection contract…</p>}
        {ownedIds !== undefined && ownedIds.length === 0 && (
          <p className="muted">{displayName} does not own any {GENESIS.name} items yet.</p>
        )}
        <div className="grid">
          {(ownedIds ?? []).map(nftFor).map((nft) => (
            <NftCard
              key={nft.tokenId}
              nft={nft}
              qmsPriceUsdc={qmsPrice}
              demo={false}
              liveListingPrice={genesisStats?.byToken.get(String(nft.tokenId))?.listingPrice}
              liveBestOffer={genesisStats?.byToken.get(String(nft.tokenId))?.bestOffer}
              statsLoaded={Boolean(genesisStats)}
              onSelect={setSelected}
            />
          ))}
        </div>
        {ownedCount !== undefined && ownedCount > OWNED_GRID_LIMIT && (
          <p className="muted small">
            Showing the first {OWNED_GRID_LIMIT} of {ownedCount} items.
          </p>
        )}
      </section>

      <ActivityFeed
        qmsPriceUsdc={qmsPrice}
        address={ownerAddress}
        scopeLabel={`${displayName} · ${GENESIS.name}`}
      />

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
