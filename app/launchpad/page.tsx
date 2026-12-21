"use client";

import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useCallback, useEffect, useState } from "react";
import { formatEther } from "viem";
import { NftArt } from "@/components/NftArt";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  GENESIS,
  NFT_CONTRACTS_DEPLOYED,
  QIMISYU_CONTRACTS,
  explorerAddressUrl,
  publicClient,
} from "@/lib/config";
import { DEMO_STATS } from "@/lib/demo";
import { getQmsPriceUsdc } from "@/lib/qwap";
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
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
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
      setError("Could not read the collection contract. Check the deployed address and RPC.");
    }
  }, [collection]);

  useEffect(() => {
    void loadLive();
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, [loadLive]);

  const minted = live?.totalMinted ?? DEMO_STATS.demoMinted;
  const supply = live?.maxSupply ?? GENESIS.maxSupply;
  const priceQms = live ? Number(formatEther(live.mintPriceWei)) : Number(GENESIS.mintPriceQms);
  const phaseLabel = live ? PHASE_LABELS[live.phase] ?? "Unknown" : "Public (demo preview)";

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
      setStatus(`Mint confirmed in block ${receipt.blockNumber}. Waiting for PQ finality…`);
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
        <p className="eyebrow">Launchpad</p>
        <h1>{GENESIS.name}</h1>
        <p>
          The first QIMISYU collection: {GENESIS.maxSupply.toLocaleString()} quantum cores, each one
          settling into a finalized QMS block. Creator royalty {GENESIS.royaltyBps / 100}% (ERC-2981),
          marketplace fee {GENESIS.marketplaceFeeBps / 100}%.
        </p>
      </section>

      <div className="modal-grid">
        <div className="modal-art">
          <NftArt tokenId={1} hue={262} />
        </div>
        <div className="card">
          <h2>Mint</h2>
          <div className="kv">
            <div>
              <div className="muted small">Phase</div>
              <strong>{phaseLabel}</strong>
              {live?.paused && <span className="muted"> · paused</span>}
            </div>
            <div>
              <div className="muted small">Price</div>
              <strong>
                {priceQms} QMS
                {qmsPrice !== undefined && (
                  <span className="muted"> ≈ ${(priceQms * qmsPrice).toFixed(2)}</span>
                )}
              </strong>
            </div>
            <div>
              <div className="muted small">Max per wallet</div>
              <strong>{GENESIS.maxPerWallet}</strong>
            </div>
            <div>
              <div className="muted small">Minted {live ? "(live)" : "(demo)"}</div>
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
            <span className="muted">
              Total {(priceQms * quantity).toFixed(2)} QMS
              {qmsPrice !== undefined && ` ≈ $${(priceQms * quantity * qmsPrice).toFixed(2)}`}
            </span>
          </div>

          <div style={{ marginTop: 18 }}>
            {!NFT_CONTRACTS_DEPLOYED ? (
              <>
                <button className="btn btn-primary full" disabled>
                  Mint — contracts not deployed yet
                </button>
                <p className="notice" style={{ marginTop: 14 }}>
                  Demo preview: the QimisyuCollection contract is written and compiled, but not yet
                  deployed to QMS Testnet. Minting unlocks as soon as the deployer wallet is funded
                  from the faucet and the contract addresses are configured. Swap is already live.
                </p>
              </>
            ) : !address ? (
              <button className="btn btn-primary full" onClick={() => void connect()}>
                Connect Wallet to Mint
              </button>
            ) : !onQms ? (
              <p className="notice">Switch your wallet to QMS Testnet (chain ID 19480) to mint.</p>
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

          {collection && (
            <p className="muted small" style={{ marginTop: 14 }}>
              Collection contract:{" "}
              <a href={explorerAddressUrl(collection)} target="_blank" rel="noreferrer">
                <code>{collection}</code>
              </a>{" "}
              — always verify the address on QMSScan before minting; beware copycat collections.
            </p>
          )}
          <p className="muted small">
            Reveal note: QMS PREVRANDAO is 0, so QIMISYU never uses on-chain randomness for mint
            ordering or reveal. Metadata hashes are committed before mint (commit-reveal).
          </p>
        </div>
      </div>
    </>
  );
}
