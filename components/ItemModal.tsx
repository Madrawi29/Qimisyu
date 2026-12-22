"use client";

import { useCallback, useEffect, useState } from "react";
import { formatEther, parseEther, toEventSelector, type Address } from "viem";
import { qimisyuCollectionAbi, qimisyuMarketplaceAbi } from "@/lib/abis";
import {
  GENESIS,
  NFT_CONTRACTS_DEPLOYED,
  QMS_EXPLORER_URL,
  QIMISYU_CONTRACTS,
  explorerTxUrl,
  publicClient,
} from "@/lib/config";
import type { DemoNft } from "@/lib/demo";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";
import { ActivityFeed } from "./ActivityFeed";
import { UserBadge } from "./UserBadge";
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
  const [liveOwner, setLiveOwner] = useState<Address>();
  const [liveListing, setLiveListing] = useState<{ seller: Address; price: bigint; active: boolean }>();
  const [liveOffers, setLiveOffers] = useState<{ buyer: Address; amount: bigint }[]>([]);
  const [liveLoaded, setLiveLoaded] = useState(false);

  const marketplace = QIMISYU_CONTRACTS.marketplace;
  const collection = QIMISYU_CONTRACTS.genesisCollection;

  // Live on-chain state: owner, listing, and active offers. Offers have no
  // on-chain enumeration, so candidate buyers come from OfferMade logs via
  // the QMSScan (Blockscout) API — the public QMS RPC rejects eth_getLogs
  // ranges over 100 blocks — and every candidate is verified against
  // offers() on-chain before it is shown.
  const loadLive = useCallback(async () => {
    if (!marketplace || !collection) return;
    try {
      const tokenId = BigInt(nft.tokenId);
      const [owner, listing] = await Promise.all([
        publicClient.readContract({
          address: collection,
          abi: qimisyuCollectionAbi,
          functionName: "ownerOf",
          args: [tokenId],
        }).catch(() => undefined),
        publicClient.readContract({
          address: marketplace,
          abi: qimisyuMarketplaceAbi,
          functionName: "listings",
          args: [collection, tokenId],
        }),
      ]);
      setLiveOwner(owner);
      setLiveListing({ seller: listing[0], price: listing[1], active: listing[2] });

      const candidates = new Set<string>();
      if (address) candidates.add(address.toLowerCase());
      try {
        const offerMadeTopic = toEventSelector("OfferMade(address,uint256,address,uint256)");
        let url: string | undefined =
          `${QMS_EXPLORER_URL}/api/v2/addresses/${marketplace}/logs`;
        for (let page = 0; page < 20 && url; page++) {
          const res: Response = await fetch(url);
          if (!res.ok) break;
          const data: {
            items?: { topics?: (string | null)[] }[];
            next_page_params?: Record<string, string | number> | null;
          } = await res.json();
          for (const item of data.items ?? []) {
            const topics = item.topics ?? [];
            if (topics[0]?.toLowerCase() !== offerMadeTopic.toLowerCase()) continue;
            const logCollection = topics[1] ? `0x${topics[1].slice(-40)}` : "";
            const logTokenId = topics[2] ? BigInt(topics[2]) : -1n;
            if (logCollection.toLowerCase() !== collection.toLowerCase() || logTokenId !== tokenId) continue;
            if (topics[3]) candidates.add(`0x${topics[3].slice(-40)}`.toLowerCase());
          }
          url = data.next_page_params
            ? `${QMS_EXPLORER_URL}/api/v2/addresses/${marketplace}/logs?${new URLSearchParams(
                Object.entries(data.next_page_params).map(([k, v]) => [k, String(v)]),
              ).toString()}`
            : undefined;
        }
      } catch {
        // Explorer unavailable: still verify the connected wallet's own offer.
      }

      const verified = await Promise.all(
        [...candidates].map(async (buyer) => {
          const [amount, active] = await publicClient.readContract({
            address: marketplace,
            abi: qimisyuMarketplaceAbi,
            functionName: "offers",
            args: [collection, tokenId, buyer as Address],
          });
          return active && amount > 0n ? { buyer: buyer as Address, amount } : undefined;
        }),
      );
      setLiveOffers(
        verified
          .filter((o): o is { buyer: Address; amount: bigint } => Boolean(o))
          .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0)),
      );
      setLiveLoaded(true);
    } catch {
      // Keep demo display if live reads fail.
    }
  }, [marketplace, collection, nft.tokenId, address]);

  useEffect(() => {
    void loadLive();
  }, [loadLive]);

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
      await loadLive();
    } catch (err) {
      setTx({ kind: "error", message: err instanceof Error ? err.message : "Transaction failed." });
    }
  }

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

  async function ensureApproval() {
    if (!walletClient || !marketplace || !collection || !address) throw new Error("Wallet or contracts not ready.");
    const approved = await publicClient.readContract({
      address: collection,
      abi: qimisyuCollectionAbi,
      functionName: "isApprovedForAll",
      args: [address, marketplace],
    });
    if (!approved) {
      const hash = await writeWithGasBuffer(walletClient, {
        address: collection,
        abi: qimisyuCollectionAbi as never,
        functionName: "setApprovalForAll",
        args: [marketplace, true],
      } as never);
      setApproveHash(hash);
      await publicClient.waitForTransactionReceipt({ hash });
    }
  }

  async function cancelListing() {
    if (!walletClient || !marketplace || !collection) throw new Error("Wallet or contracts not ready.");
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "cancelListing",
      args: [collection, BigInt(nft.tokenId)],
    } as never);
  }

  async function acceptOffer(buyer: Address) {
    if (!walletClient || !marketplace || !collection) throw new Error("Wallet or contracts not ready.");
    await ensureApproval();
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "acceptOffer",
      args: [collection, BigInt(nft.tokenId), buyer],
    } as never);
  }

  async function cancelMyOffer() {
    if (!walletClient || !marketplace || !collection) throw new Error("Wallet or contracts not ready.");
    return writeWithGasBuffer(walletClient, {
      address: marketplace,
      abi: qimisyuMarketplaceAbi as never,
      functionName: "cancelOffer",
      args: [collection, BigInt(nft.tokenId)],
    } as never);
  }

  const sameAddress = (a?: string, b?: string) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase());
  const isOwner = sameAddress(address, liveOwner);
  const isSeller = Boolean(liveListing?.active && sameAddress(address, liveListing.seller));
  const myOffer = liveOffers.find((o) => sameAddress(address, o.buyer));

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
            <p className="muted">
              Owner:{" "}
              {liveOwner ? <UserBadge address={liveOwner} size={22} /> : nft.owner}
            </p>
            {liveLoaded ? (
              liveListing?.active ? (
                <p className="big-price">
                  {formatEther(liveListing.price)} QMS
                  {qmsPriceUsdc !== undefined && (
                    <span className="muted">
                      {" "}
                      ≈ ${(Number(formatEther(liveListing.price)) * qmsPriceUsdc).toFixed(2)} via QWAP
                    </span>
                  )}
                </p>
              ) : (
                <p className="big-price muted">Not listed</p>
              )
            ) : nft.priceQms !== null ? (
              <p className="big-price">
                {nft.priceQms.toFixed(2)} QMS
                {qmsPriceUsdc !== undefined && (
                  <span className="muted"> ≈ ${(nft.priceQms * qmsPriceUsdc).toFixed(2)} via QWAP</span>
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
                Swap and balances are already live via QWAP.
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
                {liveListing?.active && !isSeller && (
                  <button className="btn btn-primary" disabled={busy} onClick={() => void run("Buy", buy)}>
                    Buy now
                  </button>
                )}
                {isSeller && (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => void run("Cancel listing", cancelListing)}
                  >
                    Cancel listing
                  </button>
                )}
                {!isOwner && (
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
                )}
                {myOffer && (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => void run("Cancel my offer", cancelMyOffer)}
                  >
                    Cancel my offer ({formatEther(myOffer.amount)} QMS back)
                  </button>
                )}
                {isOwner && (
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
                )}
                {liveOffers.length > 0 && (
                  <div>
                    <p className="muted small" style={{ marginBottom: 6 }}>
                      Active offers (escrowed on-chain, highest first)
                    </p>
                    {liveOffers.map((offer) => (
                      <div
                        key={offer.buyer}
                        className="inline-form"
                        style={{ alignItems: "center", marginBottom: 6 }}
                      >
                        <span style={{ flex: 1 }}>
                          <strong>{formatEther(offer.amount)} QMS</strong>{" "}
                          <span className="muted small">
                            from <UserBadge address={offer.buyer} size={20} />
                          </span>
                        </span>
                        {isOwner && (
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => void run("Accept offer", () => acceptOffer(offer.buyer))}
                          >
                            Accept offer
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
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
            {live && (
              <ActivityFeed compact tokenId={nft.tokenId} qmsPriceUsdc={qmsPriceUsdc} />
            )}
            <p className="muted small">
              Price reference: 1 QMS ≈ {qmsPriceUsdc !== undefined ? `$${qmsPriceUsdc.toFixed(4)}` : "…"} test
              USDC on QWAP. Testnet value only. Fee example on 1 QMS:{" "}
              {formatEther((parseEther("1") * BigInt(GENESIS.marketplaceFeeBps)) / 10_000n)} QMS.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
