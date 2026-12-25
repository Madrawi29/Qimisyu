"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseEther, toEventSelector, type Address } from "viem";
import { qimisyuCollectionAbi, qimisyuMarketplaceAbi } from "@/lib/abis";
import { refreshActivity } from "@/lib/activity";
import { isGenesis } from "@/lib/collections";
import { QMS_EXPLORER_URL, QIMISYU_CONTRACTS, publicClient } from "@/lib/config";
import type { DemoNft } from "@/lib/demo";
import { friendlyError } from "@/lib/errors";
import { formatQms, refreshMarketStats } from "@/lib/marketStats";
import { fetchTokenMetadata, type NftMetadata } from "@/lib/metadata";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";
import { ActivityFeed } from "./ActivityFeed";
import type { CollectionItem } from "./NftCard";
import { NftArt } from "./NftArt";
import { TxLinks, type TxEntry } from "./TxLinks";
import { UserBadge } from "./UserBadge";

/**
 * Marketplace fee getter. lib/abis.ts does not carry it yet, so the
 * fragment lives here — the value is always read from the contract,
 * never hardcoded per collection.
 */
const marketplaceFeeAbi = [
  {
    type: "function",
    name: "feeBps",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
] as const;

type TxState =
  | { kind: "idle" }
  | { kind: "pending"; label: string; hash?: string }
  | { kind: "done"; label: string; hash: string; finalized: boolean | null }
  | { kind: "error"; message: string };

interface LiveOffer {
  buyer: Address;
  amount: bigint;
}

function formatPct(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

/** Parse a QMS amount input; null when empty, malformed or not > 0. */
function parseAmountInput(value: string): bigint | null {
  const text = value.trim();
  if (!/^\d*\.?\d+$/.test(text)) return null;
  try {
    const wei = parseEther(text);
    return wei > 0n ? wei : null;
  } catch {
    return null;
  }
}

export function ItemModal({
  nft,
  item,
  collection: collectionProp,
  collectionName,
  baseURI,
  qmsPriceUsdc,
  onClose,
  onTraded,
}: {
  /** Legacy Genesis item (profile pages). Prefer `item`. */
  nft?: DemoNft;
  /** Generic collection item. Takes precedence over `nft`. */
  item?: CollectionItem;
  /** Collection contract; defaults to Genesis for legacy callers. */
  collection?: Address;
  collectionName?: string;
  /** Metadata base URI, to fill name/image/traits when not loaded yet. */
  baseURI?: string;
  qmsPriceUsdc?: number;
  onClose: () => void;
  /** Called after a confirmed trade so the page can refresh. */
  onTraded?: () => void;
}) {
  const { address, onQms, walletClient, connect, refreshBalances } = useWallet();
  const [offerQms, setOfferQms] = useState("");
  const [listQms, setListQms] = useState("");
  const [formError, setFormError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [tx, setTx] = useState<TxState>({ kind: "idle" });
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [liveOwner, setLiveOwner] = useState<Address>();
  const [liveListing, setLiveListing] = useState<{
    seller: Address;
    price: bigint;
    active: boolean;
  }>();
  const [liveOffers, setLiveOffers] = useState<LiveOffer[]>([]);
  const [feeBps, setFeeBps] = useState<number>();
  const [royaltyBps, setRoyaltyBps] = useState<number>();
  const [liveState, setLiveState] = useState<"loading" | "loaded" | "error">("loading");
  // Price/amount the user must explicitly re-confirm after it changed
  // between display and click — never pay a new price silently.
  const [confirmBuyPrice, setConfirmBuyPrice] = useState<bigint>();
  const [confirmAccept, setConfirmAccept] = useState<LiveOffer>();
  const [metadata, setMetadata] = useState<NftMetadata>();
  const dialogRef = useRef<HTMLDivElement>(null);

  const marketplace = QIMISYU_CONTRACTS.marketplace;
  const collection = collectionProp ?? QIMISYU_CONTRACTS.genesisCollection;
  const tokenId = item?.tokenId ?? nft?.tokenId ?? 0;
  const genesis = isGenesis(collection);

  const baseItem: CollectionItem = item ?? {
    tokenId,
    name: genesis
      ? (nft?.name ?? `Qimisyu Genesis #${tokenId}`)
      : `${collectionName ?? "Item"} #${tokenId}`,
    hue: nft?.hue ?? (tokenId * 47) % 360,
    // Demo traits are only known for Genesis; never show them elsewhere.
    traits: genesis ? (nft?.traits ?? []) : [],
  };
  const view: CollectionItem = {
    ...baseItem,
    name: metadata?.name ?? baseItem.name,
    imageUrl: metadata?.imageUrl ?? baseItem.imageUrl,
    traits: metadata?.attributes.length
      ? metadata.attributes.map((a) => ({ type: a.trait_type, value: String(a.value) }))
      : baseItem.traits,
  };

  // Fill name/image/traits from metadata when the grid had not loaded
  // this token yet (e.g. opened from Offers or Best Deals).
  useEffect(() => {
    if (!baseURI || (baseItem.imageUrl && baseItem.traits.length > 0)) return;
    let cancelled = false;
    fetchTokenMetadata(baseURI, tokenId)
      .then((meta) => {
        if (!cancelled && meta) setMetadata(meta);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // baseItem identity changes per render; key on the stable inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseURI, tokenId]);

  // Basic dialog a11y: focus on open, Escape closes.
  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Live on-chain state: owner, listing, fee, royalty, active offers.
  // Offers have no on-chain enumeration, so candidate buyers come from
  // OfferMade logs via the QMSScan (Blockscout) API — the public QMS
  // RPC rejects eth_getLogs ranges over 100 blocks — and every
  // candidate is verified against offers() on-chain before it is shown.
  const loadLive = useCallback(async () => {
    const id = BigInt(tokenId);
    const [ownerResult, listingResult, feeResult, royaltyResult] = await Promise.allSettled([
      publicClient.readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "ownerOf",
        args: [id],
      }),
      publicClient.readContract({
        address: marketplace,
        abi: qimisyuMarketplaceAbi,
        functionName: "listings",
        args: [collection, id],
      }),
      publicClient.readContract({
        address: marketplace,
        abi: marketplaceFeeAbi,
        functionName: "feeBps",
      }),
      // royaltyInfo(tokenId, 10000): amount == royalty bps exactly.
      publicClient.readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "royaltyInfo",
        args: [id, 10_000n],
      }),
    ]);

    if (listingResult.status === "rejected") {
      setLiveState("error");
      return;
    }
    setLiveOwner(ownerResult.status === "fulfilled" ? ownerResult.value : undefined);
    const [seller, price, active] = listingResult.value;
    setLiveListing({ seller, price, active });
    setFeeBps(feeResult.status === "fulfilled" ? Number(feeResult.value) : undefined);
    setRoyaltyBps(
      royaltyResult.status === "fulfilled" ? Number(royaltyResult.value[1]) : undefined,
    );

    const candidates = new Set<string>();
    if (address) candidates.add(address.toLowerCase());
    try {
      const offerMadeTopic = toEventSelector("OfferMade(address,uint256,address,uint256)");
      let url: string | undefined = `${QMS_EXPLORER_URL}/api/v2/addresses/${marketplace}/logs`;
      for (let page = 0; page < 20 && url; page++) {
        const res: Response = await fetch(url);
        if (!res.ok) break;
        const data: {
          items?: { topics?: (string | null)[] }[];
          next_page_params?: Record<string, string | number> | null;
        } = await res.json();
        for (const log of data.items ?? []) {
          const topics = log.topics ?? [];
          if (topics[0]?.toLowerCase() !== offerMadeTopic.toLowerCase()) continue;
          const logCollection = topics[1] ? `0x${topics[1].slice(-40)}` : "";
          const logTokenId = topics[2] ? BigInt(topics[2]) : -1n;
          if (logCollection.toLowerCase() !== collection.toLowerCase() || logTokenId !== id) continue;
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

    const verified = await Promise.allSettled(
      [...candidates].map(async (buyer) => {
        const [amount, offerActive] = await publicClient.readContract({
          address: marketplace,
          abi: qimisyuMarketplaceAbi,
          functionName: "offers",
          args: [collection, id, buyer as Address],
        });
        return offerActive && amount > 0n ? { buyer: buyer as Address, amount } : undefined;
      }),
    );
    setLiveOffers(
      verified
        .flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []))
        .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0)),
    );
    setLiveState("loaded");
  }, [marketplace, collection, tokenId, address]);

  useEffect(() => {
    setLiveState("loading");
    void loadLive();
  }, [loadLive]);

  async function run(label: string, fn: () => Promise<`0x${string}`>) {
    setTx({ kind: "pending", label });
    setNotice(undefined);
    setFormError(undefined);
    try {
      const hash = await fn();
      setTx({ kind: "pending", label, hash });
      setTxs((prev) => [...prev, { label: `${label} transaction`, hash }]);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      setTx({ kind: "done", label, hash, finalized: null });
      const finalized = await waitForFinalized(receipt.blockNumber);
      setTx({ kind: "done", label, hash, finalized });
      setConfirmBuyPrice(undefined);
      setConfirmAccept(undefined);
      await refreshBalances();
      await loadLive();
      // Update grid stats/activity in place, no reload needed.
      void refreshMarketStats().catch(() => undefined);
      void refreshActivity([collection]).catch(() => undefined);
      onTraded?.();
    } catch (err) {
      setTx({ kind: "error", message: friendlyError(err, `${label} failed. Please try again.`) });
    }
  }

  function requireWallet() {
    if (!walletClient) throw new Error("Connect your wallet first.");
    return walletClient;
  }

  async function handleBuy() {
    if (liveState !== "loaded" || !liveListing?.active) return;
    setNotice(undefined);
    // Re-read the listing at click time: pay only the price shown, or
    // ask for an explicit second confirmation at the new price.
    let seller: Address;
    let price: bigint;
    let active: boolean;
    try {
      [seller, price, active] = await publicClient.readContract({
        address: marketplace,
        abi: qimisyuMarketplaceAbi,
        functionName: "listings",
        args: [collection, BigInt(tokenId)],
      });
    } catch (err) {
      setTx({ kind: "error", message: friendlyError(err, "Could not check the price. Please try again.") });
      return;
    }
    setLiveListing({ seller, price, active });
    if (!active) {
      setConfirmBuyPrice(undefined);
      setNotice("This item is no longer listed.");
      return;
    }
    if (price !== liveListing.price && confirmBuyPrice !== price) {
      setConfirmBuyPrice(price);
      setNotice(`Price changed to ${formatQms(price)} QMS. Confirm to buy at the new price.`);
      return;
    }
    await run("Buy", async () =>
      writeWithGasBuffer(requireWallet(), {
        address: marketplace,
        abi: qimisyuMarketplaceAbi as never,
        functionName: "buy",
        args: [collection, BigInt(tokenId)],
        value: price,
      } as never),
    );
  }

  async function handleAcceptOffer(offer: LiveOffer) {
    setNotice(undefined);
    // Same rule as buy: accept only the amount shown, or re-confirm.
    let amount: bigint;
    let active: boolean;
    try {
      [amount, active] = await publicClient.readContract({
        address: marketplace,
        abi: qimisyuMarketplaceAbi,
        functionName: "offers",
        args: [collection, BigInt(tokenId), offer.buyer],
      });
    } catch (err) {
      setTx({ kind: "error", message: friendlyError(err, "Could not check the offer. Please try again.") });
      return;
    }
    if (!active || amount === 0n) {
      setConfirmAccept(undefined);
      setNotice("That offer is no longer active.");
      await loadLive();
      return;
    }
    if (
      amount !== offer.amount &&
      !(
        confirmAccept &&
        confirmAccept.buyer.toLowerCase() === offer.buyer.toLowerCase() &&
        confirmAccept.amount === amount
      )
    ) {
      setConfirmAccept({ buyer: offer.buyer, amount });
      setLiveOffers((prev) =>
        prev
          .map((o) =>
            o.buyer.toLowerCase() === offer.buyer.toLowerCase() ? { ...o, amount } : o,
          )
          .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0)),
      );
      setNotice(
        `Offer changed to ${formatQms(amount)} QMS. Confirm to accept the new amount.`,
      );
      return;
    }
    await run("Accept offer", async () => {
      await ensureApproval();
      return writeWithGasBuffer(requireWallet(), {
        address: marketplace,
        abi: qimisyuMarketplaceAbi as never,
        functionName: "acceptOffer",
        args: [collection, BigInt(tokenId), offer.buyer],
      } as never);
    });
  }

  async function ensureApproval() {
    if (!address) throw new Error("Connect your wallet first.");
    const approved = await publicClient.readContract({
      address: collection,
      abi: qimisyuCollectionAbi,
      functionName: "isApprovedForAll",
      args: [address, marketplace],
    });
    if (!approved) {
      const hash = await writeWithGasBuffer(requireWallet(), {
        address: collection,
        abi: qimisyuCollectionAbi as never,
        functionName: "setApprovalForAll",
        args: [marketplace, true],
      } as never);
      setTxs((prev) => [...prev, { label: "Approval transaction", hash }]);
      await publicClient.waitForTransactionReceipt({ hash });
    }
  }

  function handleMakeOffer() {
    const amount = parseAmountInput(offerQms);
    if (amount === null) {
      setFormError("Enter an offer amount above zero.");
      return;
    }
    void run("Make offer", async () =>
      writeWithGasBuffer(requireWallet(), {
        address: marketplace,
        abi: qimisyuMarketplaceAbi as never,
        functionName: "makeOffer",
        args: [collection, BigInt(tokenId)],
        value: amount,
      } as never),
    );
  }

  function handleList() {
    const price = parseAmountInput(listQms);
    if (price === null) {
      setFormError("Enter a price above zero.");
      return;
    }
    void run("List", async () => {
      await ensureApproval();
      return writeWithGasBuffer(requireWallet(), {
        address: marketplace,
        abi: qimisyuMarketplaceAbi as never,
        functionName: "list",
        args: [collection, BigInt(tokenId), price],
      } as never);
    });
  }

  const sameAddress = (a?: string, b?: string) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase());
  const isOwner = sameAddress(address, liveOwner);
  const isSeller = Boolean(liveListing?.active && sameAddress(address, liveListing.seller));
  const myOffer = liveOffers.find((o) => sameAddress(address, o.buyer));
  const busy = tx.kind === "pending";
  const canTrade = liveState === "loaded" && Boolean(address) && onQms;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={view.name}
        tabIndex={-1}
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div className="modal-grid">
          <div className="modal-art">
            <NftArt
              tokenId={view.tokenId}
              hue={view.hue}
              imageUrl={view.imageUrl}
              label={view.name}
            />
          </div>
          <div>
            <h2>{view.name}</h2>
            <p>
              Owner:{" "}
              {liveOwner ? (
                <UserBadge address={liveOwner} size={22} youLabel={false} />
              ) : liveState === "loading" ? (
                "…"
              ) : (
                "Collector"
              )}
            </p>
            {liveState === "loading" ? (
              <p className="big-price muted">Loading…</p>
            ) : liveState === "error" ? (
              <>
                <p className="big-price muted">Price unavailable</p>
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setLiveState("loading");
                    void loadLive();
                  }}
                >
                  Retry
                </button>
              </>
            ) : liveListing?.active ? (
              <p className="big-price">{formatQms(liveListing.price)} QMS</p>
            ) : (
              <p className="big-price muted">Not listed</p>
            )}
            {(feeBps !== undefined || royaltyBps !== undefined) && (
              <p>
                {feeBps !== undefined && <>Fee {formatPct(feeBps)}</>}
                {feeBps !== undefined && royaltyBps !== undefined && " · "}
                {royaltyBps !== undefined && <>Royalty {formatPct(royaltyBps)}</>}
              </p>
            )}

            {view.traits.length > 0 && (
              <div className="trait-grid">
                {view.traits.map((trait) => (
                  <div key={`${trait.type}:${trait.value}`} className="trait">
                    <span className="trait-type">{trait.type}</span>
                    <strong>{trait.value}</strong>
                  </div>
                ))}
              </div>
            )}

            {!address && (
              <button className="btn btn-primary" onClick={() => void connect()}>
                Connect Wallet
              </button>
            )}
            {address && !onQms && <p className="notice">Switch to QMS Testnet to trade.</p>}

            {canTrade && (
              <div className="action-stack">
                {liveListing?.active && !isSeller && (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void handleBuy()}
                  >
                    {confirmBuyPrice !== undefined &&
                    confirmBuyPrice === liveListing.price
                      ? `Confirm buy · ${formatQms(liveListing.price)} QMS`
                      : `Buy now · ${formatQms(liveListing.price)} QMS`}
                  </button>
                )}
                {isSeller && (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void run("Cancel listing", async () =>
                        writeWithGasBuffer(requireWallet(), {
                          address: marketplace,
                          abi: qimisyuMarketplaceAbi as never,
                          functionName: "cancelListing",
                          args: [collection, BigInt(tokenId)],
                        } as never),
                      )
                    }
                  >
                    Cancel listing
                  </button>
                )}
                {!isOwner && (
                  <div className="inline-form">
                    <input
                      inputMode="decimal"
                      placeholder="Offer in QMS"
                      aria-label="Offer in QMS"
                      value={offerQms}
                      onChange={(e) => setOfferQms(e.target.value)}
                    />
                    <button
                      className="btn"
                      disabled={busy || !offerQms.trim()}
                      onClick={handleMakeOffer}
                    >
                      Make offer
                    </button>
                  </div>
                )}
                {myOffer && (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void run("Cancel my offer", async () =>
                        writeWithGasBuffer(requireWallet(), {
                          address: marketplace,
                          abi: qimisyuMarketplaceAbi as never,
                          functionName: "cancelOffer",
                          args: [collection, BigInt(tokenId)],
                        } as never),
                      )
                    }
                  >
                    Cancel my offer ({formatQms(myOffer.amount)} QMS back)
                  </button>
                )}
                {isOwner && (
                  <div className="inline-form">
                    <input
                      inputMode="decimal"
                      placeholder="List price in QMS"
                      aria-label="List price in QMS"
                      value={listQms}
                      onChange={(e) => setListQms(e.target.value)}
                    />
                    <button
                      className="btn"
                      disabled={busy || !listQms.trim()}
                      onClick={handleList}
                    >
                      {isSeller ? "Update price" : "List for sale"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Offers are public: visible with or without a wallet. */}
            {liveState === "loaded" && liveOffers.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <p style={{ marginBottom: 6 }}>
                  <strong>Offers</strong>
                </p>
                {liveOffers.map((offer) => (
                  <div
                    key={offer.buyer}
                    className="inline-form"
                    style={{ alignItems: "center", marginBottom: 6 }}
                  >
                    <span style={{ flex: 1 }}>
                      <strong>{formatQms(offer.amount)} QMS</strong>{" "}
                      <UserBadge address={offer.buyer} size={20} youLabel={false} />
                    </span>
                    {canTrade && isOwner && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => void handleAcceptOffer(offer)}
                      >
                        {confirmAccept &&
                        confirmAccept.buyer.toLowerCase() === offer.buyer.toLowerCase() &&
                        confirmAccept.amount === offer.amount
                          ? `Confirm accept · ${formatQms(offer.amount)} QMS`
                          : "Accept offer"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {notice && <p className="notice">{notice}</p>}
            {formError && <p className="notice notice-error">{formError}</p>}
            {tx.kind === "pending" && (
              <p className="notice">
                {tx.label} pending…{tx.hash ? "" : " confirm in your wallet."}
              </p>
            )}
            {tx.kind === "error" && <p className="notice notice-error">{tx.message}</p>}
            {tx.kind === "done" && (
              <p className="notice notice-ok">
                {tx.label} confirmed.
                {tx.finalized === null && " · waiting for finality…"}
                {tx.finalized === true && " · Finalized ✓"}
                {tx.finalized === false && " · finality pending"}
              </p>
            )}
            <TxLinks txs={txs} />
            <ActivityFeed
              compact
              collection={collection}
              collectionName={collectionName}
              itemFor={() => view}
              tokenId={tokenId}
              qmsPriceUsdc={qmsPriceUsdc}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
