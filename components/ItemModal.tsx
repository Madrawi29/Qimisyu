"use client";

import { useState } from "react";
import { formatEther, parseEther } from "viem";
import { qimisyuCollectionAbi, qimisyuMarketplaceAbi } from "@/lib/abis";
import {
  GENESIS,
  NFT_CONTRACTS_DEPLOYED,
  QIMISYU_CONTRACTS,
  explorerTxUrl,
  publicClient,
} from "@/lib/config";
import type { DemoNft } from "@/lib/demo";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";
import { NftArt } from "./NftArt";

type TxState =
  | { kind: "idle" }
  | { kind: "pending"; label: string; hash?: string }
  | { kind: "done"; label: string; hash: string; finalized: boolean | null }
  | { kind: "error"; message: string };

export function ItemModal({
  nft,
  qmsPriceUsdc,
  onClose,
}: {
  nft: DemoNft;
  qmsPriceUsdc?: number;
  onClose: () => void;
}) {
  const { address, onQms, walletClient, connect, refreshBalances } = useWallet();
  const [offerQms, setOfferQms] = useState("");
  const [listQms, setListQms] = useState("");
  const [tx, setTx] = useState<TxState>({ kind: "idle" });
  const [approveHash, setApproveHash] = useState<string>();

  const feePct = GENESIS.marketplaceFeeBps / 100;
  const royaltyPct = GENESIS.royaltyBps / 100;

  async function run(label: string, fn: () => Promise<`0x${string}`>) {
    setTx({ kind: "pending", label });
    try {
      const hash = await fn();
      setTx({ kind: "pending", label, hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      setTx({ kind: "done", label, hash, finalized: null });
      const finalized = await waitForFinalized(receipt.blockNumber);
      setTx({ kind: "done", label, hash, finalized });
      await refreshBalances();
    } catch (err) {
      setTx({ kind: "error", message: err instanceof Error ? err.message : "Transaction failed." });
    }
  }

  const marketplace = QIMISYU_CONTRACTS.marketplace;
  const collection = QIMISYU_CONTRACTS.genesisCollection;

  async function buy(): Promise<`0x${string}`> {
    if (!walletClient || !marketplace || !collection || nft.priceQms === null) {
      throw new Error("Wallet or contracts not ready.");
    }
    // Read the live listing price instead of trusting demo data.
    const [, price, active] = await publicClient.readContract({
      address: marketplace,
      abi: qimisyuMarketplaceAbi,
      functionName: "listings",
      args: [collection, BigInt(nft.tokenId)],
    });
    if (!active) throw new Error("This item is not listed on-chain.");
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "buy",
      args: [collection, BigInt(nft.tokenId)],
      value: price,
    } as never);
  }

  async function makeOffer() {
    if (!walletClient || !marketplace || !collection) throw new Error("Wallet or contracts not ready.");
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "makeOffer",
      args: [collection, BigInt(nft.tokenId)],
      value: parseEther(offerQms || "0"),
    } as never);
  }

  async function list() {
    if (!walletClient || !marketplace || !collection || !address) throw new Error("Wallet or contracts not ready.");
    const approved = await publicClient.readContract({
      address: collection,
      abi: qimisyuCollectionAbi,
      functionName: "isApprovedForAll",
      args: [address, marketplace],
    });
    if (!approved) {
      const approveHash = await writeWithGasBuffer(walletClient, {
        address: collection,
        abi: qimisyuCollectionAbi as never,
        functionName: "setApprovalForAll",
        args: [marketplace, true],
      } as never);
      setApproveHash(approveHash);
      await publicClient.waitForTransactionReceipt({ hash: approveHash });
    }
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "list",
      args: [collection, BigInt(nft.tokenId), parseEther(listQms || "0")],
    } as never);
  }

  const live = NFT_CONTRACTS_DEPLOYED;
  const busy = tx.kind === "pending";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="modal-grid">
          <div className="modal-art">
            <NftArt tokenId={nft.tokenId} hue={nft.hue} />
          </div>
          <div>
            <h2>{nft.name}</h2>
            <p className="muted">
              {GENESIS.name} · Rarity rank #{nft.rarityRank} (score {nft.rarityScore})
              {!live && " · demo item"}
            </p>
            <p className="muted">Owner: {nft.owner}</p>
            {nft.priceQms !== null ? (
              <p className="big-price">
                {nft.priceQms.toFixed(2)} QMS
                {qmsPriceUsdc !== undefined && (
                  <span className="muted"> ≈ ${(nft.priceQms * qmsPriceUsdc).toFixed(2)} in tUSDC (QIMISYU AMM)</span>
                )}
              </p>
            ) : (
              <p className="big-price muted">Not listed</p>
            )}
            <p className="muted small">
              Sale split: marketplace fee {feePct}%, creator royalty {royaltyPct}%, remainder to seller.
            </p>

            <div className="trait-grid">
              {nft.traits.map((trait) => (
                <div key={trait.type} className="trait">
                  <span className="muted small">{trait.type}</span>
                  <strong>{trait.value}</strong>
                  <span className="muted small">{trait.rarityPct}% have this</span>
                </div>
              ))}
            </div>

            {!live && (
              <p className="notice">
                Demo mode: QIMISYU contracts are not deployed yet, so Buy / Offer / List are disabled.
                Swap runs on the QIMISYU AMM.
              </p>
            )}

            {live && !address && (
              <button className="btn btn-primary" onClick={() => void connect()}>
                Connect Wallet
              </button>
            )}
            {live && address && !onQms && <p className="notice">Switch to QMS Testnet to trade.</p>}

            {live && address && onQms && (
              <div className="action-stack">
                {nft.priceQms !== null && (
                  <button className="btn btn-primary" disabled={busy} onClick={() => void run("Buy", buy)}>
                    Buy now
                  </button>
                )}
                <div className="inline-form">
                  <input
                    inputMode="decimal"
                    placeholder="Offer in QMS"
                    value={offerQms}
                    onChange={(e) => setOfferQms(e.target.value)}
                  />
                  <button
                    className="btn"
                    disabled={busy || !offerQms}
                    onClick={() => void run("Make offer", makeOffer)}
                  >
                    Make offer (escrow)
                  </button>
                </div>
                <div className="inline-form">
                  <input
                    inputMode="decimal"
                    placeholder="List price in QMS"
                    value={listQms}
                    onChange={(e) => setListQms(e.target.value)}
                  />
                  <button className="btn" disabled={busy || !listQms} onClick={() => void run("List", list)}>
                    List for sale
                  </button>
                </div>
                <p className="muted small">
                  Offers are escrowed on-chain in native QMS. Listing is non-custodial (approval only).
                </p>
              </div>
            )}

            {tx.kind === "pending" && (
              <p className="notice">
                {tx.label} pending…{" "}
                {tx.hash ? (
                  <a href={explorerTxUrl(tx.hash)} target="_blank" rel="noreferrer">
                    View on QMSScan
                  </a>
                ) : (
                  "confirm in your wallet."
                )}
              </p>
            )}
            {approveHash && (
              <p className="muted small">
                🔗 Approval transaction:{" "}
                <a href={explorerTxUrl(approveHash)} target="_blank" rel="noreferrer">
                  View on QMSScan
                </a>
              </p>
            )}
            {tx.kind === "error" && <p className="notice notice-error">{tx.message}</p>}
            {tx.kind === "done" && (
              <p className="notice notice-ok">
                {tx.label} confirmed.{" "}
                <a href={explorerTxUrl(tx.hash)} target="_blank" rel="noreferrer">
                  View on QMSScan
                </a>
                {tx.finalized === null && " · waiting for PQ finality…"}
                {tx.finalized === true && " · Finalized ✓ (post-quantum finality layer)"}
                {tx.finalized === false && " · finality not observed yet, check explorer"}
              </p>
            )}
            <p className="muted small">
              Price reference: 1 QMS ≈ {qmsPriceUsdc !== undefined ? `$${qmsPriceUsdc.toFixed(4)}` : "…"} test
              tUSDC on the QIMISYU AMM. Testnet value only. Fee example on 1 QMS:{" "}
              {formatEther((parseEther("1") * BigInt(GENESIS.marketplaceFeeBps)) / 10_000n)} QMS.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
