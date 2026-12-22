"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { GENESIS, NFT_CONTRACTS_DEPLOYED, QIMISYU_CONTRACTS, QMS_FAUCET_URL } from "@/lib/config";
import { DEMO_NFTS, type DemoNft } from "@/lib/demo";
import { collectionStats, formatQms } from "@/lib/marketStats";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useMarketStats } from "@/lib/useMarketStats";

export default function HomePage() {
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [priceError, setPriceError] = useState(false);
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const { stats, loading: statsLoading, error: statsError } = useMarketStats();
  const genesisStats = collectionStats(stats, QIMISYU_CONTRACTS.genesisCollection);
  const statsLoaded = Boolean(stats) && !statsError;

  useEffect(() => {
    getQmsPriceUsdc()
      .then(setQmsPrice)
      .catch(() => setPriceError(true));
  }, []);

  // Live listings only, cheapest first; demo prices never shown as live.
  const topListings = statsLoaded
    ? DEMO_NFTS.filter(
        (n) => genesisStats?.byToken.get(String(n.tokenId))?.listingPrice !== undefined,
      )
        .sort((a, b) => {
          const pa = genesisStats?.byToken.get(String(a.tokenId))?.listingPrice ?? 0n;
          const pb = genesisStats?.byToken.get(String(b.tokenId))?.listingPrice ?? 0n;
          return pa < pb ? -1 : pa > pb ? 1 : 0;
        })
        .slice(0, 4)
    : [];

  return (
    <>
      <section className="hero">
        <p className="eyebrow">QMS Testnet · Chain ID 19480</p>
        <h1>The quantum-ready NFT marketplace on QMS.</h1>
        <p>
          Launch collections, mint, and trade NFTs with provenance anchored by QMS post-quantum
          consensus and finality — and swap QMS, test USDC and test USDT in the same app via QWAP.
          Honest by design: accounts still use standard Ethereum signatures today, so QIMISYU is
          quantum-ready, not quantum-proof marketing.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary" href="/launchpad">
            Mint Qimisyu Genesis
          </Link>
          <Link className="btn" href="/marketplace">
            Explore marketplace
          </Link>
          <Link className="btn btn-ghost" href="/swap">
            Swap on QWAP
          </Link>
        </div>
      </section>

      <section className="stats" aria-label="Market statistics">
        <div className="stat">
          <div className="label">QMS price (live, QWAP)</div>
          <div className="value">
            {qmsPrice !== undefined ? `$${qmsPrice.toFixed(4)}` : priceError ? "Unavailable" : "Loading…"}
          </div>
          <div className="sub">1 QMS in test USDC, quoted on-chain</div>
        </div>
        <div className="stat">
          <div className="label">Genesis floor (live)</div>
          <div className="value">
            {statsLoading
              ? "Loading…"
              : statsError
                ? "Unavailable"
                : genesisStats?.floor !== undefined
                  ? `${formatQms(genesisStats.floor)} QMS`
                  : "—"}
          </div>
          <div className="sub">
            {statsError
              ? "Live stats could not be loaded"
              : genesisStats?.floor !== undefined
                ? qmsPrice !== undefined
                  ? `≈ $${(Number(formatQms(genesisStats.floor)) * qmsPrice).toFixed(2)} · ${genesisStats.listedCount} listed`
                  : `${genesisStats.listedCount} listed`
                : statsLoaded
                  ? "No listings yet"
                  : "Reading listings on-chain"}
          </div>
        </div>
        <div className="stat">
          <div className="label">Genesis best offer (live)</div>
          <div className="value">
            {statsLoading
              ? "Loading…"
              : statsError
                ? "Unavailable"
                : genesisStats?.bestOffer !== undefined
                  ? `${formatQms(genesisStats.bestOffer)} QMS`
                  : "—"}
          </div>
          <div className="sub">
            {statsError
              ? "Live stats could not be loaded"
              : genesisStats?.bestOffer !== undefined
                ? qmsPrice !== undefined
                  ? `≈ $${(Number(formatQms(genesisStats.bestOffer)) * qmsPrice).toFixed(2)} · ${genesisStats.offerCount} offers`
                  : `${genesisStats.offerCount} offers`
                : statsLoaded
                  ? "No offers yet"
                  : "Reading offers on-chain"}
          </div>
        </div>
        <div className="stat">
          <div className="label">Genesis supply</div>
          <div className="value">{GENESIS.maxSupply.toLocaleString()}</div>
          <div className="sub">
            Mint {GENESIS.mintPriceQms} QMS · max {GENESIS.maxPerWallet} per wallet
          </div>
        </div>
        <div className="stat">
          <div className="label">Marketplace fee</div>
          <div className="value">{GENESIS.marketplaceFeeBps / 100}%</div>
          <div className="sub">Creator royalty {GENESIS.royaltyBps / 100}% via ERC-2981</div>
        </div>
      </section>

      {!NFT_CONTRACTS_DEPLOYED && (
        <p className="notice">
          Testnet preview: QIMISYU NFT contracts are not deployed yet, so collection items below are
          labelled demo data. The QMS price, wallet balances and the Swap page are already live
          against QWAP. Need gas?{" "}
          <a href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">
            Get free test QMS from the faucet
          </a>
          .
        </p>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Launch live: {GENESIS.name}</h2>
          <Link href="/launchpad">Open launchpad →</Link>
        </div>
        <p className="muted">
          1,000 entangled cores settling into finalized blocks. Allowlist phase first, then public
          mint at {GENESIS.mintPriceQms} QMS.
        </p>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Top listings (live)</h2>
          <Link href="/marketplace">View all →</Link>
        </div>
        {statsLoading ? (
          <p className="muted">Loading live stats…</p>
        ) : statsError ? (
          <p className="muted">Live listings are unavailable right now.</p>
        ) : topListings.length === 0 ? (
          <p className="muted">
            No live listings yet. Mint a Genesis NFT and list it to set the floor.
          </p>
        ) : (
          <div className="grid">
            {topListings.map((nft) => {
              const token = genesisStats?.byToken.get(String(nft.tokenId));
              return (
                <NftCard
                  key={nft.tokenId}
                  nft={nft}
                  qmsPriceUsdc={qmsPrice}
                  demo={!NFT_CONTRACTS_DEPLOYED}
                  liveListingPrice={token?.listingPrice}
                  liveBestOffer={token?.bestOffer}
                  statsLoaded={statsLoaded}
                  statsFailed={statsError}
                  onSelect={setSelected}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="section card">
        <h2>Why quantum-ready matters for NFTs</h2>
        <p className="muted">
          NFTs are long-lived assets. QMS block production is quantum-resistant by design and its
          finality layer uses post-quantum signatures, so once your trade shows{" "}
          <strong>Finalized</strong> in QIMISYU, that provenance record is permanent. Wallet
          accounts upgrade to post-quantum signatures in a later QMS release — until then we say so
          plainly instead of overclaiming.
        </p>
      </section>

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
