"use client";

import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useCallback, useEffect, useState } from "react";
import { formatEther } from "viem";
import { NftArt } from "@/components/NftArt";
import { qimisyuCollectionAbi } from "@/lib/abis";
import { GENESIS, NFT_CONTRACTS_DEPLOYED, QIMISYU_CONTRACTS, publicClient } from "@/lib/config";
import { DEMO_STATS } from "@/lib/demo";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";

const PHASE_LABELS = ["Closed", "Allowlist", "Public"] as const;

interface LiveState {
  totalMinted: number;
  maxSupply: number;
  mintPriceWei: bigint;
  phase: number;
  paused: boolean;
}

export default function LaunchpadPage() {
  const { address, onQms, walletClient, connect, refreshBalances } = useWallet();
  const [live, setLive] = useState<LiveState | undefined>();
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const collection = QIMISYU_CONTRACTS.genesisCollection;

  const loadLive = useCallback(async () => {
    if (!collection) return;
    try {
      const [totalMinted, maxSupply, mintPriceWei, phase, paused] = await Promise.all([
        publicClient.readContract({ address: collection, abi: qimisyuCollectionAbi, functionName: "totalMinted" }),
        publicClient.readContract({ address: collection, abi: qimisyuCollectionAbi, functionName: "maxSupply" }),
        publicClient.readContract({ address: collection, abi: qimisyuCollectionAbi, functionName: "mintPrice" }),
        publicClient.readContract({ address: collection, abi: qimisyuCollectionAbi, functionName: "phase" }),
        publicClient.readContract({ address: collection, abi: qimisyuCollectionAbi, functionName: "paused" }),
      ]);
      setLive({
        totalMinted: Number(totalMinted),
        maxSupply: Number(maxSupply),
        mintPriceWei,
        phase: Number(phase),
        paused,
      });
    } catch {
      setError("Could not load the collection right now. Please try again.");
    }
  }, [collection]);

  useEffect(() => {
    void loadLive();
  }, [loadLive]);

  const minted = live?.totalMinted ?? DEMO_STATS.demoMinted;
  const supply = live?.maxSupply ?? GENESIS.maxSupply;
  const priceQms = live ? Number(formatEther(live.mintPriceWei)) : Number(GENESIS.mintPriceQms);
  const phaseLabel = live ? PHASE_LABELS[live.phase] ?? "Unknown" : "Public";

  async function mint() {
    if (!walletClient || !collection || !live) return;
    setBusy(true);
    setError(undefined);
    setStatus("Confirm the mint in your wallet…");
    try {
      const hash = await writeWithGasBuffer(walletClient, {
        address: collection,
        abi: qimisyuCollectionAbi as never,
        functionName: "mint",
        // Public phase needs no Merkle proof. Allowlist proofs are served by
        // the creator backend in MVP 2; the contract already verifies them.
        args: [BigInt(quantity), []],
        value: live.mintPriceWei * BigInt(quantity),
      } as never);
      setTxs([{ label: "Mint transaction", hash }]);
      setStatus("Mint submitted — waiting for confirmation…");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      setStatus("Mint confirmed. Waiting for finality…");
      const finalized = await waitForFinalized(receipt.blockNumber);
      setStatus(
        finalized
          ? "Mint finalized ✓"
          : "Mint confirmed.",
      );
      await loadLive();
      await refreshBalances();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mint failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="hero">
        <h1>{GENESIS.name}</h1>
      </section>

      <div className="modal-grid">
        <div className="modal-art">
          <NftArt tokenId={1} hue={262} />
        </div>
        <div className="card">
          <h2>Mint</h2>
          <div className="kv">
            <div>
              <div className="label">Phase</div>
              <strong>{phaseLabel}</strong>
              {live?.paused && <span className="muted"> · paused</span>}
            </div>
            <div>
              <div className="label">Price</div>
              <strong>{priceQms} QMS</strong>
            </div>
            <div>
              <div className="label">Max per wallet</div>
              <strong>{GENESIS.maxPerWallet}</strong>
            </div>
            <div>
              <div className="label">Minted</div>
              <strong>
                {minted.toLocaleString()} / {supply.toLocaleString()}
              </strong>
            </div>
          </div>
          <div className="progress" aria-label="Mint progress">
            <div style={{ width: `${Math.min(100, (minted / supply) * 100)}%` }} />
          </div>

          <div className="toolbar">
            <label className="muted" htmlFor="qty">
              Quantity
            </label>
            <select id="qty" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
              {Array.from({ length: GENESIS.maxPerWallet }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>
              Total <strong>{(priceQms * quantity).toFixed(2)} QMS</strong>
            </span>
          </div>

          <div style={{ marginTop: 18 }}>
            {!NFT_CONTRACTS_DEPLOYED ? (
              <>
                <button className="btn btn-primary full" disabled>
                  Mint — contracts not deployed yet
                </button>
              </>
            ) : !address ? (
              <button className="btn btn-primary full" onClick={() => void connect()}>
                Connect Wallet to Mint
              </button>
            ) : !onQms ? (
              <p className="notice">Switch your wallet to QMS Testnet to mint.</p>
            ) : (
              <button
                className="btn btn-primary full"
                disabled={busy || !live || live.phase === 0 || live.paused}
                onClick={() => void mint()}
              >
                {busy
                  ? "Minting…"
                  : live?.phase === 0
                    ? "Mint is closed"
                    : `Mint ${quantity} for ${(priceQms * quantity).toFixed(2)} QMS`}
              </button>
            )}
          </div>

          {status && <p className="notice notice-ok" style={{ marginTop: 14 }}>{status}</p>}
          <TxLinks txs={txs} />
          {error && <p className="notice notice-error" style={{ marginTop: 14 }}>{error}</p>}

        </div>
      </div>
    </>
  );
}
