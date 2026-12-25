"use client";

/**
 * Creator dashboard on /launch: manage every collection the connected
 * wallet owns (from lib/collections.ts fetchCollections — registry,
 * Genesis and this browser's launched collections), without showing
 * wallet or contract addresses.
 *
 * This is also the path for the project owner to register Genesis in
 * the registry and feature it: the Featured toggle only renders when
 * the connected wallet is the registry owner() read on-chain.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatEther, parseEther, type Address } from "viem";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { NftArt } from "@/components/NftArt";
import { qimisyuCollectionAbi, qimisyuRegistryAbi } from "@/lib/abis";
import {
  collectionHref,
  fetchCollections,
  refreshCollections,
  type CollectionInfo,
} from "@/lib/collections";
import { QIMISYU_CONTRACTS, publicClient } from "@/lib/config";
import { formatMintStart, toDateTimeLocalValue } from "@/lib/drops";
import { friendlyError } from "@/lib/errors";
import { formatQms } from "@/lib/marketStats";
import {
  fetchTokenMetadata,
  probeMetadata,
  resolveIpfsUrl,
  validateMetadataBaseUri,
  type NftMetadata,
} from "@/lib/metadata";
import { useWallet, writeWithGasBuffer } from "@/lib/wallet";

/* ------------------------------------------------------------------ */
/* Shared form validation (also used by app/launch/page.tsx)           */
/* ------------------------------------------------------------------ */

/** Parse a QMS amount ("0", "0.5", "12.25") to wei; undefined if invalid. */
export function parseQmsPrice(value: string): bigint | undefined {
  const text = value.trim();
  if (!/^(?:\d+(?:\.\d{1,18})?|\.\d{1,18})$/.test(text)) return undefined;
  try {
    return parseEther(text);
  } catch {
    return undefined;
  }
}

/** Parse a royalty percent ("5", "2.5") to basis points; 0–20, max 2dp. */
export function royaltyBpsFromPct(value: string): number | undefined {
  const text = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return undefined;
  const pct = Number(text);
  if (!Number.isFinite(pct) || pct < 0 || pct > 20) return undefined;
  return Math.round(pct * 100);
}

export function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export interface BannerValidation {
  ok: boolean;
  error?: string;
  /** URI to store on-chain ("" when left empty). */
  normalized: string;
}

/** Banner is a single image URI (ipfs://… or https://…), max 512 bytes. */
export function validateBannerUri(value: string): BannerValidation {
  const text = value.trim();
  if (!text) return { ok: true, normalized: "" };
  if (byteLength(text) > 512) {
    return { ok: false, error: "Banner link is too long (max 512 characters).", normalized: "" };
  }
  if (/\s/.test(text) || /replace/i.test(text) || /[<>]/.test(text)) {
    return { ok: false, error: "Paste the real banner link, without spaces or placeholders.", normalized: "" };
  }
  if (text.startsWith("ipfs://")) {
    const path = text.slice("ipfs://".length).replace(/^ipfs\//, "");
    const cid = path.split("/")[0] ?? "";
    if (!/^[a-zA-Z0-9]{32,}$/.test(cid)) {
      return { ok: false, error: "That does not look like an IPFS link. Expected ipfs://<CID>/banner.png", normalized: "" };
    }
    return { ok: true, normalized: `ipfs://${path}` };
  }
  if (text.startsWith("https://")) {
    try {
      const url = new URL(text);
      if (!url.hostname.includes(".")) throw new Error("no host");
    } catch {
      return { ok: false, error: "That does not look like a valid https:// link.", normalized: "" };
    }
    return { ok: true, normalized: text };
  }
  return { ok: false, error: "Use an ipfs:// or https:// banner link.", normalized: "" };
}

/** Deterministic generated-art hue for a collection (internal only). */
export function collectionHue(address: string): number {
  let hash = 0;
  for (let i = 2; i < address.length; i++) {
    hash = (hash * 31 + address.charCodeAt(i)) % 360;
  }
  return hash;
}

/**
 * Collection artwork: registry banner if set, else the sample (token
 * #1) metadata image, else deterministic generated art. Shared by
 * Drops, Launchpad, Marketplace directory and profiles.
 */
export function CollectionArt({ info }: { info: CollectionInfo }) {
  const [sampleUrl, setSampleUrl] = useState<string | undefined>();
  useEffect(() => {
    if (info.bannerUrl || !info.baseURI) return;
    let cancelled = false;
    fetchTokenMetadata(info.baseURI, 1)
      .then((metadata) => {
        if (!cancelled && metadata?.imageUrl) setSampleUrl(metadata.imageUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [info.bannerUrl, info.baseURI]);

  const src = info.bannerUrl ?? sampleUrl;
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
      />
    );
  }
  return <NftArt tokenId={1} hue={collectionHue(info.address)} />;
}

function trimEther(wei: bigint): string {
  const text = formatEther(wei);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export function LaunchDashboard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { address, connect } = useWallet();
  const [collections, setCollections] = useState<CollectionInfo[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [registryOwner, setRegistryOwner] = useState<Address | undefined>();
  const [reloadCount, setReloadCount] = useState(0);

  const reload = useCallback(async (force: boolean) => {
    setLoading(true);
    try {
      const next = force ? await refreshCollections() : await fetchCollections();
      setCollections(next);
      setError(false);
      if (force) setReloadCount((c) => c + 1);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload(refreshKey > 0);
  }, [reload, refreshKey]);

  useEffect(() => {
    const registry = QIMISYU_CONTRACTS.registry;
    if (!registry) {
      setRegistryOwner(undefined);
      return;
    }
    let cancelled = false;
    publicClient
      .readContract({ address: registry, abi: qimisyuRegistryAbi, functionName: "owner" })
      .then((owner) => {
        if (!cancelled) setRegistryOwner(owner);
      })
      .catch(() => {
        if (!cancelled) setRegistryOwner(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, reloadCount]);

  const mine = address
    ? (collections ?? []).filter(
        (c) => c.owner.toLowerCase() === address.toLowerCase(),
      )
    : [];
  const isRegistryOwner = Boolean(
    address && registryOwner && address.toLowerCase() === registryOwner.toLowerCase(),
  );

  return (
    <section className="section" id="manage" aria-label="Your collections">
      <div className="section-head">
        <h2>Your collections</h2>
        {address && (
          <button className="btn btn-ghost" onClick={() => void reload(true)} disabled={loading}>
            Refresh
          </button>
        )}
      </div>

      {!address ? (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ marginTop: 0 }}>Connect your wallet to manage your collections.</p>
          <button className="btn btn-primary" onClick={() => void connect()}>
            Connect Wallet
          </button>
        </div>
      ) : loading && collections === undefined ? (
        <p className="muted">Loading…</p>
      ) : error && collections === undefined ? (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ marginTop: 0 }}>Collections are unavailable right now.</p>
          <button className="btn" onClick={() => void reload(true)}>
            Try again
          </button>
        </div>
      ) : mine.length === 0 ? (
        <p className="muted">No collections yet. Launch one above.</p>
      ) : (
        mine.map((info) => (
          <ManageCollection
            key={`${info.address.toLowerCase()}-${address.toLowerCase()}`}
            info={info}
            isRegistryOwner={isRegistryOwner}
            extraRefreshKey={reloadCount}
            onChanged={() => reload(true)}
          />
        ))
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* One owned collection                                                */
/* ------------------------------------------------------------------ */

interface ProbeState {
  forUri: string;
  ok: boolean;
  sample?: NftMetadata;
  error?: string;
}

function ManageCollection({
  info,
  isRegistryOwner,
  extraRefreshKey,
  onChanged,
}: {
  info: CollectionInfo;
  isRegistryOwner: boolean;
  extraRefreshKey: number;
  onChanged: () => Promise<void>;
}) {
  const { address, onQms, walletClient, switchToQms } = useWallet();
  const registry = QIMISYU_CONTRACTS.registry;

  const [price, setPrice] = useState(trimEther(info.mintPriceWei));
  const [maxPerWallet, setMaxPerWallet] = useState(String(info.maxPerWallet || ""));
  const [royaltyPct, setRoyaltyPct] = useState("");
  const [royaltyReceiver, setRoyaltyReceiver] = useState<Address | undefined>();
  const [baseUri, setBaseUri] = useState(info.baseURI);
  const [scheduleAt, setScheduleAt] = useState(() =>
    toDateTimeLocalValue(
      info.mintStartsAt && info.mintStartsAt > 0
        ? info.mintStartsAt
        : Math.floor(Date.now() / 1000) + 3600,
    ),
  );
  const [description, setDescription] = useState(info.description);
  const [bannerUri, setBannerUri] = useState("");
  const [balanceWei, setBalanceWei] = useState<bigint | undefined>();
  const [registered, setRegistered] = useState<boolean | undefined>(
    registry ? (info.source === "registry" ? true : undefined) : false,
  );
  const [featured, setFeatured] = useState(info.featured);
  const [probe, setProbe] = useState<ProbeState | undefined>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const registryFieldsSeeded = useRef(false);

  useEffect(() => setFeatured(info.featured), [info.featured]);
  useEffect(() => {
    if (info.mintStartsAt && info.mintStartsAt > 0) {
      setScheduleAt(toDateTimeLocalValue(info.mintStartsAt));
    }
  }, [info.mintStartsAt]);

  const loadExtra = useCallback(async (forceRegistryFields = false) => {
    const [balance, royalty, registryEntry] = await Promise.allSettled([
      publicClient.getBalance({ address: info.address }),
      publicClient.readContract({
        address: info.address,
        abi: qimisyuCollectionAbi,
        functionName: "royaltyInfo",
        args: [1n, 10_000n],
      }),
      registry
        ? publicClient.readContract({
            address: registry,
            abi: qimisyuRegistryAbi,
            functionName: "getCollection",
            args: [info.address],
          })
        : Promise.resolve(undefined),
    ]);
    if (balance.status === "fulfilled") setBalanceWei(balance.value);
    if (royalty.status === "fulfilled") {
      const [receiver, amount] = royalty.value;
      setRoyaltyReceiver(receiver);
      setRoyaltyPct(trimEther(amount * 10n ** 16n)); // bps -> percent
    }
    if (registry) {
      if (registryEntry.status === "fulfilled" && registryEntry.value) {
        const entry = registryEntry.value;
        const isReg =
          entry.collection.toLowerCase() !==
          "0x0000000000000000000000000000000000000000";
        setRegistered(isReg);
        if (isReg) {
          setFeatured(entry.featured);
          if (forceRegistryFields || !registryFieldsSeeded.current) {
            registryFieldsSeeded.current = true;
            setDescription(entry.description);
            setBannerUri(entry.bannerURI);
          }
        }
      } else {
        setRegistered(undefined);
      }
    }
  }, [info.address, registry]);

  useEffect(() => {
    void loadExtra();
  }, [loadExtra]);

  // Parent Refresh re-reads balance / royalty / registry state too.
  useEffect(() => {
    if (extraRefreshKey > 0) void loadExtra();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraRefreshKey]);

  async function run(
    action: string,
    label: string,
    send: () => Promise<`0x${string}`>,
    success: string,
    forceRegistryFields = false,
  ) {
    if (!walletClient || !address) return setError("Connect your wallet first.");
    if (!onQms) return setError("Switch your wallet to QMS Testnet first.");
    setBusy(action);
    setError(undefined);
    setStatus(undefined);
    try {
      const hash = await send();
      setTxs((prev) => [{ label, hash }, ...prev]);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status === "reverted") {
        throw new Error("The transaction was reverted on-chain.");
      }
      setStatus(success);
      await onChanged();
      await loadExtra(forceRegistryFields);
    } catch (err) {
      setError(friendlyError(err, `${label} failed. Please try again.`));
    } finally {
      setBusy(undefined);
    }
  }

  const writeCollection = (functionName: string, args: unknown[]) => () =>
    writeWithGasBuffer(walletClient!, {
      address: info.address,
      abi: qimisyuCollectionAbi as never,
      functionName,
      args,
    } as never);

  const writeRegistry = (functionName: string, args: unknown[]) => () =>
    writeWithGasBuffer(walletClient!, {
      address: registry!,
      abi: qimisyuRegistryAbi as never,
      functionName,
      args,
    } as never);

  async function checkMetadata(): Promise<boolean> {
    const validation = validateMetadataBaseUri(baseUri);
    if (!validation.ok || !validation.normalized) {
      setProbe({ forUri: baseUri.trim(), ok: false, error: validation.error });
      return false;
    }
    setChecking(true);
    try {
      const result = await probeMetadata(validation.normalized);
      setProbe({
        forUri: validation.normalized,
        ok: result.ok,
        sample: result.sample,
        error: result.error,
      });
      return result.ok;
    } finally {
      setChecking(false);
    }
  }

  async function saveMetadata() {
    setError(undefined);
    if (!baseUri.trim()) {
      await run("metadata", "Clear metadata URI", writeCollection("setBaseURI", [""]), "Metadata URI cleared.");
      return;
    }
    const validation = validateMetadataBaseUri(baseUri);
    if (!validation.ok || !validation.normalized) {
      return setError(validation.error ?? "Invalid metadata URI.");
    }
    if (!probe?.ok || probe.forUri !== validation.normalized) {
      const ok = await checkMetadata();
      if (!ok) return setError("Metadata check failed — fix the URI, then check again.");
    }
    await run(
      "metadata",
      "Set metadata URI",
      writeCollection("setBaseURI", [validation.normalized]),
      "Metadata URI saved.",
    );
  }

  function savePrice() {
    const wei = parseQmsPrice(price);
    if (wei === undefined) return setError("Mint price must be a number, e.g. 0.5");
    void run("price", "Set mint price", writeCollection("setMintPrice", [wei]), "Mint price saved.");
  }

  function saveMaxPerWallet() {
    const value = Number(maxPerWallet);
    if (!Number.isInteger(value) || value < 1) {
      return setError("Max per wallet must be a whole number of at least 1.");
    }
    if (info.maxSupply > 0 && value > info.maxSupply) {
      return setError("Max per wallet cannot exceed the max supply.");
    }
    void run(
      "maxPerWallet",
      "Set max per wallet",
      writeCollection("setMaxPerWallet", [BigInt(value)]),
      "Max per wallet saved.",
    );
  }

  function saveRoyalty() {
    const bps = royaltyBpsFromPct(royaltyPct);
    if (bps === undefined) return setError("Royalty must be a number between 0% and 20%.");
    if (!royaltyReceiver) {
      return setError("Royalty settings are still loading. Try again in a moment.");
    }
    void run(
      "royalty",
      "Set royalty",
      writeCollection("setRoyalty", [royaltyReceiver, BigInt(bps)]),
      "Royalty saved.",
    );
  }

  async function saveSchedule() {
    const parsed = scheduleAt ? new Date(scheduleAt).getTime() : NaN;
    if (!Number.isFinite(parsed)) return setError("Pick the launch date and time.");
    if (parsed <= Date.now() + 60_000) {
      return setError("Launch time must be at least a minute from now.");
    }
    const startsAt = Math.floor(parsed / 1000);
    if (info.phase === 2) {
      await run(
        "schedule",
        "Set launch schedule",
        writeCollection("setMintStartsAt", [BigInt(startsAt)]),
        `Scheduled for ${formatMintStart(startsAt)}. It now shows in Upcoming Drops and mint opens automatically then.`,
      );
      return;
    }
    // Arm the mint too, otherwise a scheduled-but-closed collection
    // would never appear in Upcoming Drops or open on its own.
    if (!walletClient || !address) return setError("Connect your wallet first.");
    if (!onQms) return setError("Switch your wallet to QMS Testnet first.");
    setBusy("schedule");
    setError(undefined);
    setStatus(undefined);
    try {
      const scheduleHash = await writeCollection("setMintStartsAt", [BigInt(startsAt)])();
      setTxs((prev) => [{ label: "Set launch schedule", hash: scheduleHash }, ...prev]);
      const scheduleReceipt = await publicClient.waitForTransactionReceipt({ hash: scheduleHash });
      if (scheduleReceipt.status === "reverted") {
        throw new Error("The transaction was reverted on-chain.");
      }
      const phaseHash = await writeCollection("setPhase", [2])();
      setTxs((prev) => [{ label: "Arm scheduled mint", hash: phaseHash }, ...prev]);
      const phaseReceipt = await publicClient.waitForTransactionReceipt({ hash: phaseHash });
      if (phaseReceipt.status === "reverted") {
        throw new Error("The transaction was reverted on-chain.");
      }
      setStatus(
        `Scheduled for ${formatMintStart(startsAt)}. It now shows in Upcoming Drops and mint opens automatically then.`,
      );
      await onChanged();
      await loadExtra();
    } catch (err) {
      setError(friendlyError(err, "Set launch schedule failed. Please try again."));
    } finally {
      setBusy(undefined);
    }
  }

  function clearSchedule() {
    void run(
      "schedule",
      "Clear launch schedule",
      writeCollection("setMintStartsAt", [0n]),
      info.phase === 2
        ? "Schedule cleared — mint is open now."
        : "Schedule cleared.",
    );
  }

  function saveRegistryInfo() {
    if (!registry) return;
    if (byteLength(description) > 512) {
      return setError("Description is too long (max 512 characters).");
    }
    const banner = validateBannerUri(bannerUri);
    if (!banner.ok) return setError(banner.error ?? "Invalid banner link.");
    const args = [info.address, description.trim(), banner.normalized];
    if (registered) {
      void run("registry", "Update registry info", writeRegistry("updateMetadata", args), "Registry info saved.", true);
    } else {
      void run("registry", "Register collection", writeRegistry("register", args), "Collection registered ✓", true);
    }
  }

  const soldOut = info.maxSupply > 0 && info.totalSupply >= info.maxSupply;
  const scheduledFuture = Boolean(
    info.mintStartsAt && info.mintStartsAt > Math.floor(Date.now() / 1000),
  );
  const phaseLabel = soldOut
    ? "Sold out"
    : info.paused
      ? "Paused"
      : scheduledFuture && info.phase === 2
        ? "Upcoming drop"
        : scheduledFuture
          ? "Scheduled"
          : info.phase === 2
            ? "Mint open"
            : info.phase === 1
              ? "Allowlist"
              : "Mint closed";
  const bannerPreview = validateBannerUri(bannerUri).ok
    ? resolveIpfsUrl(bannerUri.trim())
    : "";
  const disabled = Boolean(busy) || !walletClient || !onQms;

  return (
    <article className="card" style={{ marginTop: 18 }}>
      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div
          aria-hidden="true"
          style={{ width: 56, height: 56, borderRadius: 12, overflow: "hidden", flex: "none" }}
        >
          <CollectionArt info={info} />
        </div>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div className="directory-name">
            {info.name}
            {info.symbol && <span className="muted"> · {info.symbol}</span>}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <span className="badge-chip">{phaseLabel}</span>
            {featured && <span className="badge-chip">Featured</span>}
            {registry &&
              (registered === undefined ? (
                <span className="badge-chip">Checking registry…</span>
              ) : registered ? (
                <span className="badge-chip">Registered</span>
              ) : (
                <span className="badge-chip">Not registered</span>
              ))}
          </div>
        </div>
        <Link className="btn" href={collectionHref(info)}>
          View collection
        </Link>
      </div>

      <div className="kv">
        <div>
          <div className="label">Minted</div>
          <strong>
            {info.totalSupply.toLocaleString()}
            {info.maxSupply > 0 ? ` / ${info.maxSupply.toLocaleString()}` : ""}
          </strong>
        </div>
        <div>
          <div className="label">Mint price</div>
          <strong>{formatQms(info.mintPriceWei)} QMS</strong>
        </div>
        <div>
          <div className="label">Max per wallet</div>
          <strong>{info.maxPerWallet || "—"}</strong>
        </div>
        <div>
          <div className="label">Launch time</div>
          <strong>
            {info.mintStartsAt === undefined
              ? "Not supported"
              : info.mintStartsAt > 0
                ? formatMintStart(info.mintStartsAt)
                : "No schedule"}
          </strong>
        </div>
        <div>
          <div className="label">Contract balance</div>
          <strong>{balanceWei === undefined ? "…" : `${formatQms(balanceWei)} QMS`}</strong>
        </div>
      </div>

      {!onQms && address && (
        <button className="btn btn-warn" onClick={() => void switchToQms()}>
          Switch to QMS Testnet
        </button>
      )}

      <div className="toolbar" style={{ marginTop: 6 }}>
        {info.phase === 2 ? (
          <button
            className="btn"
            disabled={disabled}
            onClick={() =>
              void run("phase", "Close mint", writeCollection("setPhase", [0]), "Mint closed.")
            }
          >
            {busy === "phase" ? "Working…" : "Close mint"}
          </button>
        ) : (
          <button
            className="btn btn-primary"
            disabled={disabled || soldOut}
            onClick={() =>
              void run("phase", "Open mint", writeCollection("setPhase", [2]), "Mint is open ✓")
            }
          >
            {busy === "phase" ? "Working…" : "Open mint"}
          </button>
        )}
        <button
          className="btn"
          disabled={disabled}
          onClick={() =>
            void run(
              "paused",
              info.paused ? "Unpause" : "Pause",
              writeCollection("setPaused", [!info.paused]),
              info.paused ? "Unpaused." : "Paused.",
            )
          }
        >
          {busy === "paused" ? "Working…" : info.paused ? "Unpause" : "Pause"}
        </button>
        <button
          className="btn"
          disabled={disabled || !balanceWei}
          onClick={() =>
            void run("withdraw", "Withdraw proceeds", writeCollection("withdraw", []), "Proceeds withdrawn ✓")
          }
        >
          {busy === "withdraw"
            ? "Working…"
            : `Withdraw${balanceWei ? ` ${formatQms(balanceWei)} QMS` : ""}`}
        </button>
        {registry && isRegistryOwner && (
          <button
            className="btn"
            disabled={disabled || !registered}
            onClick={() =>
              void run(
                "featured",
                featured ? "Remove featured" : "Feature collection",
                writeRegistry("setFeatured", [info.address, !featured]),
                featured ? "Featured removed." : "Featured ✓",
              )
            }
          >
            {busy === "featured" ? "Working…" : featured ? "Unfeature" : "Feature"}
          </button>
        )}
      </div>
      {registry && isRegistryOwner && !registered && (
        <p className="muted" style={{ marginBottom: 0 }}>
          Register first, then feature.
        </p>
      )}

      <div className="launch-grid" style={{ marginTop: 20 }}>
        <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
          Mint price (QMS)
          <span className="inline-form">
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
            <button className="btn" disabled={disabled} onClick={savePrice}>
              Save
            </button>
          </span>
        </label>
        <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
          Max per wallet
          <span className="inline-form">
            <input
              value={maxPerWallet}
              onChange={(e) => setMaxPerWallet(e.target.value)}
              inputMode="numeric"
            />
            <button className="btn" disabled={disabled} onClick={saveMaxPerWallet}>
              Save
            </button>
          </span>
        </label>
        <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
          Creator royalty % (max 20)
          <span className="inline-form">
            <input
              value={royaltyPct}
              onChange={(e) => setRoyaltyPct(e.target.value)}
              inputMode="decimal"
              placeholder="Loading…"
            />
            <button className="btn" disabled={disabled || !royaltyReceiver} onClick={saveRoyalty}>
              Save
            </button>
          </span>
        </label>
      </div>

      <div style={{ display: "grid", gap: 7, marginTop: 18 }}>
        <label htmlFor={`schedule-${info.address}`} style={{ fontWeight: 600 }}>
          Launch schedule
        </label>
        {info.mintStartsAt === undefined ? (
          <p className="muted" style={{ margin: 0 }}>
            This older collection contract has no schedule setting. New
            collections launched from QIMISYU can be scheduled.
          </p>
        ) : (
          <>
            <div className="inline-form">
              <input
                id={`schedule-${info.address}`}
                type="datetime-local"
                value={scheduleAt}
                min={toDateTimeLocalValue(Math.floor(Date.now() / 1000) + 120)}
                onChange={(e) => setScheduleAt(e.target.value)}
              />
              <button
                className="btn btn-primary"
                disabled={disabled || soldOut}
                onClick={() => void saveSchedule()}
              >
                {busy === "schedule"
                  ? "Working…"
                  : info.phase === 2
                    ? "Save schedule"
                    : "Save schedule + arm mint"}
              </button>
              {info.mintStartsAt > 0 && (
                <button className="btn" disabled={disabled} onClick={clearSchedule}>
                  Clear schedule
                </button>
              )}
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {scheduledFuture
                ? `Mint opens ${formatMintStart(info.mintStartsAt!)} (${Intl.DateTimeFormat().resolvedOptions().timeZone}). It shows in Upcoming Drops and opens automatically.`
                : `Pick a future date/time (${Intl.DateTimeFormat().resolvedOptions().timeZone}) and it will show in Upcoming Drops, then open automatically.`}
            </p>
          </>
        )}
      </div>

      <div style={{ display: "grid", gap: 7, marginTop: 18 }}>
        <label htmlFor={`metadata-${info.address}`} style={{ fontWeight: 600 }}>
          Metadata base URI
        </label>
        <div className="inline-form">
          <input
            id={`metadata-${info.address}`}
            value={baseUri}
            onChange={(e) => {
              setBaseUri(e.target.value);
              setProbe(undefined);
            }}
            placeholder="ipfs://bafy…/"
          />
          <button
            className="btn"
            disabled={checking || !baseUri.trim()}
            onClick={() => void checkMetadata()}
          >
            {checking ? "Checking…" : probe && !probe.ok ? "Check again" : "Check"}
          </button>
          <button className="btn" disabled={disabled || checking} onClick={() => void saveMetadata()}>
            Save
          </button>
        </div>
        {!baseUri.trim() && (
          <p className="notice" style={{ margin: 0 }}>
            No metadata — artwork won&apos;t show.
          </p>
        )}
        {probe?.ok && (
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {probe.sample?.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={probe.sample.imageUrl}
                alt=""
                style={{ width: 56, height: 56, borderRadius: 12, objectFit: "cover" }}
              />
            )}
            <span className="field-ok">
              Metadata checked ✓{probe.sample?.name ? ` · ${probe.sample.name}` : ""}
            </span>
          </div>
        )}
        {probe && !probe.ok && probe.error && (
          <p className="error" style={{ margin: 0 }}>
            {probe.error}
          </p>
        )}
      </div>

      <div style={{ display: "grid", gap: 12, marginTop: 22 }}>
        <strong>Registry listing</strong>
        {!registry ? (
          <p className="muted" style={{ margin: 0 }}>
            Registry not live yet — register here once it launches.
          </p>
        ) : (
          <>
            <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
              Description (optional)
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={512}
              />
            </label>
            <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
              Banner link (optional)
              <input
                value={bannerUri}
                onChange={(e) => setBannerUri(e.target.value)}
                placeholder="ipfs://bafy…/banner.png"
              />
            </label>
            {bannerPreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={bannerPreview}
                alt=""
                style={{
                  width: "100%",
                  maxHeight: 160,
                  borderRadius: 14,
                  objectFit: "cover",
                  display: "block",
                }}
              />
            )}
            <div>
              <button
                className="btn btn-primary"
                disabled={disabled || registered === undefined}
                onClick={saveRegistryInfo}
              >
                {busy === "registry"
                  ? "Working…"
                  : registered === undefined
                    ? "Checking…"
                    : registered
                      ? "Save registry info"
                      : "Register collection"}
              </button>
            </div>
          </>
        )}
      </div>

      {status && (
        <p className="notice notice-ok" style={{ marginTop: 16 }}>
          {status}
        </p>
      )}
      <TxLinks txs={txs} />
      {error && (
        <p className="notice notice-error" style={{ marginTop: 16 }}>
          {error}
        </p>
      )}
    </article>
  );
}
