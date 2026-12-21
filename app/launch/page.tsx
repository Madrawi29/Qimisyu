"use client";

import { useEffect, useState } from "react";
import { parseEther, type Address } from "viem";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useWallet, writeWithGasBuffer } from "@/lib/wallet";
import { explorerAddressUrl, publicClient } from "@/lib/config";
import { qimisyuCollectionAbi } from "@/lib/abis";
import { QIMISYU_COLLECTION_BYTECODE } from "@/lib/collectionBytecode";

interface LaunchedCollection {
  name: string;
  symbol: string;
  address: string;
  owner: string;
  at: string;
}

const STORAGE_KEY = "qimisyu-launched-collections";

export default function LaunchPage() {
  const { address, onQms, walletClient, connect, switchToQms } = useWallet();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [maxSupply, setMaxSupply] = useState("1000");
  const [mintPrice, setMintPrice] = useState("0.5");
  const [maxPerWallet, setMaxPerWallet] = useState("5");
  const [royaltyPct, setRoyaltyPct] = useState("5");
  const [baseUri, setBaseUri] = useState("");
  const [openPublic, setOpenPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [error, setError] = useState<string>();
  const [launched, setLaunched] = useState<LaunchedCollection[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setLaunched(JSON.parse(raw) as LaunchedCollection[]);
    } catch {
      // storage unavailable; list just starts empty
    }
  }, []);

  async function launch() {
    setError(undefined);
    setStatus(undefined);
    if (!walletClient || !address) {
      setError("Connect your wallet first.");
      return;
    }
    const supply = Number(maxSupply);
    const perWallet = Number(maxPerWallet);
    const royaltyBps = Math.round(Number(royaltyPct) * 100);
    if (!name.trim() || !symbol.trim()) return setError("Collection name and symbol are required.");
    if (!Number.isInteger(supply) || supply <= 0) return setError("Max supply must be a positive whole number.");
    if (!Number.isInteger(perWallet) || perWallet <= 0) return setError("Max per wallet must be a positive whole number.");
    if (royaltyBps < 0 || royaltyBps > 2000) return setError("Royalty must be between 0% and 20%.");
    let priceWei: bigint;
    try {
      priceWei = parseEther(mintPrice || "0");
    } catch {
      return setError("Mint price must be a number, e.g. 0.5");
    }

    setBusy(true);
    try {
      setStatus("Deploying your collection contract — confirm in your wallet…");
      const hash = await walletClient.deployContract({
        account: address,
        chain: undefined,
        abi: qimisyuCollectionAbi,
        bytecode: QIMISYU_COLLECTION_BYTECODE,
        args: [
          name.trim(),
          symbol.trim().toUpperCase(),
          BigInt(supply),
          priceWei,
          BigInt(perWallet),
          address,
          BigInt(royaltyBps),
          address,
        ],
      });
      setTxs([{ label: "Deploy collection", hash }]);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const contractAddress = receipt.contractAddress;
      if (!contractAddress) throw new Error("Deploy confirmed but no contract address returned.");
      setStatus(`Collection deployed at ${contractAddress}. Finishing setup…`);

      if (baseUri.trim()) {
        const uriHash = await writeWithGasBuffer(walletClient, {
          address: contractAddress as Address,
          abi: qimisyuCollectionAbi as never,
          functionName: "setBaseURI",
          args: [baseUri.trim()],
        });
        setTxs((prev) => [...prev, { label: "Set metadata URI", hash: uriHash }]);
        await publicClient.waitForTransactionReceipt({ hash: uriHash });
      }
      if (openPublic) {
        const phaseHash = await writeWithGasBuffer(walletClient, {
          address: contractAddress as Address,
          abi: qimisyuCollectionAbi as never,
          functionName: "setPhase",
          args: [2],
        });
        setTxs((prev) => [...prev, { label: "Open public mint", hash: phaseHash }]);
        await publicClient.waitForTransactionReceipt({ hash: phaseHash });
      }

      const entry: LaunchedCollection = {
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        address: contractAddress,
        owner: address,
        at: new Date().toISOString(),
      };
      const next = [entry, ...launched];
      setLaunched(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // non-fatal
      }
      setStatus(
        `🎉 ${entry.name} (${entry.symbol}) is live${openPublic ? " and public mint is open" : " (mint closed — open it when ready)"}. ` +
          `You are the owner: royalties and mint proceeds go to your wallet.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Launch failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Launch your NFT</p>
        <h1>Create your own collection</h1>
        <p>
          Deploy your own ERC-721 collection on QMS Testnet straight from your wallet. You own the
          contract: mint proceeds and ERC-2981 royalties go to your wallet, and your NFTs can be
          listed on the QIMISYU marketplace. You only pay the QMS gas (testnet — grab some from the
          faucet if your balance is empty).
        </p>
      </section>

      <div className="card launch-form">
        <div className="launch-grid">
          <label>
            Collection name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Origami Cats" />
          </label>
          <label>
            Symbol
            <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="e.g. OCAT" maxLength={10} />
          </label>
          <label>
            Max supply
            <input value={maxSupply} onChange={(e) => setMaxSupply(e.target.value)} inputMode="numeric" />
          </label>
          <label>
            Mint price (QMS)
            <input value={mintPrice} onChange={(e) => setMintPrice(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Max per wallet
            <input value={maxPerWallet} onChange={(e) => setMaxPerWallet(e.target.value)} inputMode="numeric" />
          </label>
          <label>
            Creator royalty % (max 20)
            <input value={royaltyPct} onChange={(e) => setRoyaltyPct(e.target.value)} inputMode="decimal" />
          </label>
        </div>
        <label>
          Metadata base URI (optional, e.g. ipfs://…/ — tokenURI becomes baseURI + tokenId)
          <input value={baseUri} onChange={(e) => setBaseUri(e.target.value)} placeholder="ipfs://bafy…/" />
        </label>
        <label className="check-row">
          <input type="checkbox" checked={openPublic} onChange={(e) => setOpenPublic(e.target.checked)} />
          Open public mint right after launch
        </label>

        {!address ? (
          <button className="btn btn-primary" onClick={connect}>
            Connect Wallet to Launch
          </button>
        ) : !onQms ? (
          <button className="btn btn-warn" onClick={switchToQms}>
            Switch to QMS Testnet
          </button>
        ) : (
          <button className="btn btn-primary" onClick={launch} disabled={busy}>
            {busy ? "Launching…" : "🚀 Launch Collection"}
          </button>
        )}
        {status && <p className="muted">{status}</p>}
        <TxLinks txs={txs} />
        {error && <p className="error">{error}</p>}
      </div>

      {launched.length > 0 && (
        <section className="card" style={{ marginTop: 24 }}>
          <h2>Your launched collections</h2>
          {launched.map((c) => (
            <p key={c.address}>
              <strong>
                {c.name} ({c.symbol})
              </strong>{" "}
              —{" "}
              <a href={explorerAddressUrl(c.address)} target="_blank" rel="noreferrer">
                {c.address}
              </a>
            </p>
          ))}
          <p className="muted small">
            Saved in this browser. Share the contract address so collectors can mint, and list minted
            NFTs on the Marketplace.
          </p>
        </section>
      )}
    </>
  );
}
