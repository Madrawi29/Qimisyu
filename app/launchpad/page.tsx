"use client";

/**
 * Launchpad: every collection from lib/collections.ts, mintable ones
 * first, with direct mint per collection. Sold out / allowlist /
 * paused / closed are labelled honestly and cannot be minted here.
 * No demo figures: loading and error states say so, with retry.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CollectionArt } from "@/components/LaunchDashboard";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { qimisyuCollectionAbi } from "@/lib/abis";
import {
  collectionHref,
  fetchCollections,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import { publicClient } from "@/lib/config";
import { formatCountdown, formatMintStart, isUpcomingDrop } from "@/lib/drops";
import { friendlyError } from "@/lib/errors";
import { formatQms } from "@/lib/marketStats";
import { useWallet, writeWithGasBuffer } from "@/lib/wallet";

/** mintedPerWallet is not in the shared ABI; read it with a local fragment. */
const mintedPerWalletAbi = [
  {
    type: "function",
    name: "mintedPerWallet",
    inputs: [{ name: "", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
] as const;

const MAX_SHOWN = 50;

type MintStatus = "open" | "upcoming" | "allowlist" | "paused" | "closed" | "sold-out";

function mintStatus(info: CollectionInfo): MintStatus {
  if (info.maxSupply > 0 && info.totalSupply >= info.maxSupply) return "sold-out";
  if (info.paused) return "paused";
  if (isUpcomingDrop(info)) return "upcoming";
  if (info.phase === 2) return "open";
  if (info.phase === 1) return "allowlist";
  return "closed";
}

const STATUS_LABEL: Record<MintStatus, string> = {
  open: "Mint open",
  upcoming: "Upcoming",
  allowlist: "Allowlist only",
  paused: "Paused",
  closed: "Mint closed",
  "sold-out": "Sold out",
};

const STATUS_ORDER: Record<MintStatus, number> = {
  open: 0,
  upcoming: 1,
  allowlist: 2,
  paused: 3,
  closed: 4,
  "sold-out": 5,
};

function MintCard({
  info,
  onMinted,
}: {
  info: CollectionInfo;
  onMinted: () => Promise<void>;
}) {
  const { address, onQms, walletClient, connect, switchToQms, refreshBalances } =
    useWallet();
  const [quantity, setQuantity] = useState("1");
  const [mintedByWallet, setMintedByWallet] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);

  const state = mintStatus(info);
  const remainingSupply =
    info.maxSupply > 0 ? Math.max(0, info.maxSupply - info.totalSupply) : undefined;
  const remainingAllowance =
    mintedByWallet === undefined
      ? undefined
      : Math.max(0, info.maxPerWallet - mintedByWallet);
  const walletCap = info.maxPerWallet || 1;
  const maxQuantity = Math.min(
    walletCap,
    remainingSupply ?? walletCap,
    remainingAllowance ?? walletCap,
  );
  const qty = Number(quantity);
  const qtyValid = Number.isInteger(qty) && qty >= 1 && qty <= maxQuantity;
  const mintedPct =
    info.maxSupply > 0
      ? Math.min(100, (info.totalSupply / info.maxSupply) * 100)
      : 0;

  useEffect(() => {
    if (!address) {
      setMintedByWallet(undefined);
      return;
    }
    let cancelled = false;
    publicClient
      .readContract({
        address: info.address,
        abi: mintedPerWalletAbi,
        functionName: "mintedPerWallet",
        args: [address],
      })
      .then((count) => {
        if (!cancelled) setMintedByWallet(Number(count));
      })
      .catch(() => {
        if (!cancelled) setMintedByWallet(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [address, info.address, info.totalSupply]);

  async function mint() {
    if (!walletClient || !address || !qtyValid) return;
    setBusy(true);
    setError(undefined);
    setStatus("Confirm the mint in your wallet…");
    try {
      const hash = await writeWithGasBuffer(walletClient, {
        address: info.address,
        abi: qimisyuCollectionAbi as never,
        functionName: "mint",
        // Public phase only here; allowlist proofs are not served in-app.
        args: [BigInt(qty), []],
        value: info.mintPriceWei * BigInt(qty),
      } as never);
      setTxs([{ label: `Mint ${info.name}`, hash }]);
      setStatus("Mint sent — waiting for confirmation…");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status === "reverted") {
        throw new Error("The transaction was reverted on-chain.");
      }
      setStatus(`Minted ${qty} ${info.name} ✓`);
      await onMinted();
      await refreshBalances();
    } catch (err) {
      setError(friendlyError(err, "Mint failed. Please try again."));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="directory-card">
      <div className="directory-art">
        <CollectionArt info={info} />
        <span className="badge badge-yours">{STATUS_LABEL[state].toUpperCase()}</span>
        {info.featured && (
          <span className="badge" style={{ left: 10 }}>
            Featured
          </span>
        )}
      </div>
      <div className="directory-body">
        <div className="directory-name">
          {info.name}
          {info.symbol && <span className="muted"> · {info.symbol}</span>}
        </div>

        {state === "upcoming" && info.mintStartsAt && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Mint opens {formatMintStart(info.mintStartsAt)} ({formatCountdown(info.mintStartsAt)})
          </p>
        )}
        <div className="kv" style={{ margin: "14px 0" }}>
          <div>
            <div className="label">Price</div>
            <strong>{formatQms(info.mintPriceWei)} QMS</strong>
          </div>
          <div>
            <div className="label">Max per wallet</div>
            <strong>{info.maxPerWallet || "—"}</strong>
          </div>
          <div>
            <div className="label">Minted</div>
            <strong>
              {info.totalSupply.toLocaleString()}
              {info.maxSupply > 0 ? ` / ${info.maxSupply.toLocaleString()}` : ""}
            </strong>
          </div>
          {address && mintedByWallet !== undefined && (
            <div>
              <div className="label">You minted</div>
              <strong>{mintedByWallet}</strong>
            </div>
          )}
        </div>
        <div
          className="progress"
          role="progressbar"
          aria-label={`${info.name} mint progress`}
          aria-valuenow={Math.round(mintedPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div style={{ width: `${mintedPct}%` }} />
        </div>

        {state === "open" ? (
          <>
            <div className="toolbar">
              <label className="muted" htmlFor={`qty-${info.address}`}>
                Quantity
              </label>
              <input
                id={`qty-${info.address}`}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputMode="numeric"
                style={{ width: 84 }}
                aria-invalid={!qtyValid}
              />
              <span>
                Total{" "}
                <strong>
                  {qtyValid ? formatQms(info.mintPriceWei * BigInt(qty)) : "—"} QMS
                </strong>
              </span>
            </div>
            {!qtyValid && (
              <p className="error" style={{ marginBottom: 0 }}>
                {remainingAllowance === 0
                  ? "You reached the per-wallet limit."
                  : `Enter 1–${maxQuantity}.`}
              </p>
            )}
            <div className="hero-actions" style={{ marginTop: 16 }}>
              {!address ? (
                <button className="btn btn-primary" onClick={() => void connect()}>
                  Connect Wallet to Mint
                </button>
              ) : !onQms ? (
                <button className="btn btn-warn" onClick={() => void switchToQms()}>
                  Switch to QMS Testnet
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={busy || !qtyValid}
                  onClick={() => void mint()}
                >
                  {busy ? "Minting…" : `Mint ${qtyValid ? qty : ""}`}
                </button>
              )}
              <Link className="btn" href={collectionHref(info)}>
                View collection
              </Link>
            </div>
          </>
        ) : (
          <div className="hero-actions" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" disabled>
              {STATUS_LABEL[state]}
            </button>
            <Link className="btn" href={collectionHref(info)}>
              View collection
            </Link>
          </div>
        )}

        {status && (
          <p className="notice notice-ok" style={{ marginTop: 14 }}>
            {status}
          </p>
        )}
        <TxLinks txs={txs} />
        {error && (
          <p className="notice notice-error" style={{ marginTop: 14 }}>
            {error}
          </p>
        )}
      </div>
    </article>
  );
}

export default function LaunchpadPage() {
  const [collections, setCollections] = useState<CollectionInfo[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const reload = useCallback(async (force: boolean) => {
    setLoading(true);
    try {
      const next = force ? await refreshCollections() : await fetchCollections();
      setCollections(next);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload(false);
  }, [reload]);

  const sorted = useMemo(() => {
    const list = [...(collections ?? [])];
    list.sort((a, b) => {
      const byStatus = STATUS_ORDER[mintStatus(a)] - STATUS_ORDER[mintStatus(b)];
      if (byStatus !== 0) return byStatus;
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [collections]);

  const shown = sorted.slice(0, MAX_SHOWN);

  return (
    <>
      <section className="hero">
        <h1>Launchpad</h1>
      </section>

      <div className="section-head">
        <h2>Drops</h2>
        <button
          className="btn btn-ghost"
          onClick={() => void reload(true)}
          disabled={loading}
        >
          Refresh
        </button>
      </div>

      {loading && collections === undefined ? (
        <p className="muted">Loading…</p>
      ) : error && collections === undefined ? (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ marginTop: 0 }}>Drops are unavailable right now.</p>
          <button className="btn" onClick={() => void reload(true)}>
            Try again
          </button>
        </div>
      ) : sorted.length === 0 ? (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ marginTop: 0 }}>
            <strong>No drops yet</strong>
          </p>
          <button className="btn" onClick={() => void reload(true)}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div
            className="directory-grid"
            style={{
              gridTemplateColumns: "repeat(auto-fill, minmax(min(420px, 100%), 1fr))",
              marginTop: 18,
            }}
          >
            {shown.map((info) => (
              <MintCard
                key={info.address.toLowerCase()}
                info={info}
                onMinted={() => reload(true)}
              />
            ))}
          </div>
          {sorted.length > MAX_SHOWN && (
            <p className="muted">
              Showing {MAX_SHOWN} of {sorted.length} collections.{" "}
              <Link href="/marketplace">Browse all in Marketplace</Link>
            </p>
          )}
        </>
      )}
    </>
  );
}
