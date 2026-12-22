"use client";

import { useEffect, useState } from "react";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  NFT_CONTRACTS_DEPLOYED,
  QIMISYU_CONTRACTS,
  QMS_EXPLORER_URL,
  QMS_FAUCET_URL,
  explorerAddressUrl,
  publicClient,
  shortAddress,
} from "@/lib/config";
import { DEMO_NFTS, type DemoNft } from "@/lib/demo";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useWallet } from "@/lib/wallet";

export default function ProfilePage() {
  const { address, onQms, balances, connect, switchToQms, refreshBalances, error } = useWallet();
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [ownedIds, setOwnedIds] = useState<number[] | undefined>();
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  useEffect(() => {
    const collection = QIMISYU_CONTRACTS.genesisCollection;
    if (!address || !collection) {
      setOwnedIds(undefined);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const count = await publicClient.readContract({
          address: collection,
          abi: qimisyuCollectionAbi,
          functionName: "balanceOf",
          args: [address],
        });
        const ids: number[] = [];
        for (let i = 0n; i < count && i < 100n; i++) {
          const id = await publicClient.readContract({
            address: collection,
            abi: qimisyuCollectionAbi,
            functionName: "tokenOfOwnerByIndex",
            args: [address, i],
          });
          ids.push(Number(id));
        }
        if (!cancelled) setOwnedIds(ids);
      } catch {
        if (!cancelled) setOwnedIds(undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address]);

  if (!address) {
    return (
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1>Connect your wallet.</h1>
        <p>
          Your QMS, test USDC and test USDT balances are read live from QMS Testnet. Use a throwaway
          testnet account — never a wallet holding real funds.
        </p>
        <div className="hero-actions">
          <button className="btn btn-primary" onClick={() => void connect()}>
            Connect Wallet
          </button>
          <a className="btn btn-ghost" href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">
            Get Test QMS
          </a>
        </div>
        {error && <p className="notice notice-error" style={{ marginTop: 16 }}>{error}</p>}
      </section>
    );
  }

  const ownedDemo = DEMO_NFTS.slice(0, 3);
  const listedDemo = DEMO_NFTS.filter((n) => n.priceQms !== null).slice(0, 2);

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1 className="profile-address">
          <span title={address}>{shortAddress(address)}</span>
          <button
            className="btn btn-ghost copy-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(address).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              });
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </h1>
        <p>
          {onQms ? "Connected to QMS Testnet (chain ID 19480)." : "Wallet is on a different network."}{" "}
          <a href={explorerAddressUrl(address)} target="_blank" rel="noreferrer">
            View on QMSScan
          </a>{" "}
          ·{" "}
          <a href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">
            Faucet
          </a>{" "}
          ·{" "}
          <a href={QMS_EXPLORER_URL} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </p>
        {!onQms && (
          <button className="btn btn-warn" onClick={() => void switchToQms()}>
            Switch to QMS Testnet
          </button>
        )}
      </section>

      <section className="stats" aria-label="Wallet balances (live)">
        <div className="stat">
          <div className="label">QMS balance (live)</div>
          <div className="value">{balances ? Number(balances.qms).toFixed(4) : "…"}</div>
          <div className="sub">
            {balances && qmsPrice !== undefined
              ? `≈ $${(Number(balances.qms) * qmsPrice).toFixed(2)} via QWAP`
              : "Native gas token"}
          </div>
        </div>
        <div className="stat">
          <div className="label">Test USDC (live)</div>
          <div className="value">{balances ? Number(balances.usdc).toFixed(4) : "…"}</div>
          <div className="sub">QWAP test stablecoin</div>
        </div>
        <div className="stat">
          <div className="label">Test USDT (live)</div>
          <div className="value">{balances ? Number(balances.usdt).toFixed(4) : "…"}</div>
          <div className="sub">QWAP test stablecoin</div>
        </div>
        <div className="stat">
          <div className="label">Genesis NFTs {NFT_CONTRACTS_DEPLOYED ? "(live)" : "(demo)"}</div>
          <div className="value">{ownedIds !== undefined ? ownedIds.length : NFT_CONTRACTS_DEPLOYED ? "…" : ownedDemo.length}</div>
          <div className="sub">
            <button className="btn btn-ghost" style={{ padding: "4px 12px" }} onClick={() => void refreshBalances()}>
              Refresh balances
            </button>
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Owned {NFT_CONTRACTS_DEPLOYED ? "" : "(demo)"}</h2>
        {!NFT_CONTRACTS_DEPLOYED && (
          <p className="notice">
            Demo items: QIMISYU contracts are not deployed yet, so ownership below is illustrative.
            Balances above are live. After deployment this grid reads your real token IDs from the
            collection contract.
          </p>
        )}
        {NFT_CONTRACTS_DEPLOYED && ownedIds !== undefined && ownedIds.length === 0 && (
          <p className="muted">No Qimisyu Genesis NFTs in this wallet yet. Mint one on the Launchpad.</p>
        )}
        <div className="grid">
          {(NFT_CONTRACTS_DEPLOYED
            ? DEMO_NFTS.filter((n) => (ownedIds ?? []).includes(n.tokenId))
            : ownedDemo
          ).map((nft) => (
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

      <section className="section">
        <h2>Listed &amp; offers {NFT_CONTRACTS_DEPLOYED ? "" : "(demo)"}</h2>
        <p className="muted">
          {NFT_CONTRACTS_DEPLOYED
            ? "Listings are non-custodial and offers are escrowed on-chain in native QMS. A full activity indexer arrives in MVP 2; until then, verify state on QMSScan."
            : "Demo preview only — no real listings or offers exist until the marketplace contract is deployed."}
        </p>
        <div className="grid">
          {listedDemo.map((nft) => (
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

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
