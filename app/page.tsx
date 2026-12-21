"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { GENESIS, NFT_CONTRACTS_DEPLOYED, QMS_FAUCET_URL } from "@/lib/config";
import { DEMO_NFTS, DEMO_STATS, type DemoNft } from "@/lib/demo";
import { getQmsPriceUsdc } from "@/lib/qwap";

export default function HomePage() {
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [priceError, setPriceError] = useState(false);
  const [selected, setSelected] = useState<DemoNft | null>(null);

  useEffect(() => {
    getQmsPriceUsdc()
      .then(setQmsPrice)
      .catch(() => setPriceError(true));
  }, []);

  const topListings = DEMO_NFTS.filter((n) => n.priceQms !== null)
    .sort((a, b) => (a.priceQms ?? 0) - (b.priceQms ?? 0))
    .slice(0, 4);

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
          <div className="label">Genesis floor {NFT_CONTRACTS_DEPLOYED ? "" : "(demo)"}</div>
          <div className="value">{DEMO_STATS.floorQms.toFixed(2)} QMS</div>
          <div className="sub">
            {qmsPrice !== undefined
              ? `≈ $${(DEMO_STATS.floorQms * qmsPrice).toFixed(2)}`
              : "USDC estimate loading"}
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
          <h2>Top listings {NFT_CONTRACTS_DEPLOYED ? "" : "(demo)"}</h2>
          <Link href="/marketplace">View all →</Link>
        </div>
        <div className="grid">
          {topListings.map((nft) => (
            <NftCard
              key={nft.tokenId}
              nft={nft}
              qmsPriceUsdc={qmsPrice}
              demo={!NFT_CONTRACTS_DEPLOYED}
              onSelect={setSelected}
            />
          ))}
        </div>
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
