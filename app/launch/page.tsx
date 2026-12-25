"use client";

/**
 * Launch a collection: deploy QimisyuCollection, set metadata, open
 * mint, register in the registry (once it is live).
 *
 * Recovery: as soon as the deploy transaction is sent, the whole setup
 * state is persisted in localStorage (per launching wallet). If a later
 * step fails or the page reloads, "Continue setup" resumes from the
 * deployed contract — checking on-chain state before each step so
 * finished steps are skipped — instead of deploying a second contract.
 * The collection is also saved to the local launched list immediately
 * after deploy, so it shows in the dashboard even if setup never
 * finishes.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import {
  LaunchDashboard,
  byteLength,
  parseQmsPrice,
  royaltyBpsFromPct,
  validateBannerUri,
} from "@/components/LaunchDashboard";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { qimisyuCollectionAbi, qimisyuRegistryAbi } from "@/lib/abis";
import { QIMISYU_COLLECTION_BYTECODE } from "@/lib/collectionBytecode";
import {
  LAUNCHED_COLLECTIONS_STORAGE_KEY,
  collectionHref,
  refreshCollections,
} from "@/lib/collections";
import { QIMISYU_CONTRACTS, publicClient } from "@/lib/config";
import { formatMintStart, toDateTimeLocalValue } from "@/lib/drops";
import { friendlyError } from "@/lib/errors";
import {
  probeMetadata,
  resolveIpfsUrl,
  validateMetadataBaseUri,
  type NftMetadata,
} from "@/lib/metadata";
import { useWallet, writeWithGasBuffer } from "@/lib/wallet";

type LaunchMode = "now" | "schedule" | "closed";

interface LaunchForm {
  name: string;
  symbol: string;
  maxSupply: string;
  mintPrice: string;
  maxPerWallet: string;
  royaltyPct: string;
  baseUri: string;
  description: string;
  bannerUri: string;
  launchMode: LaunchMode;
  /** datetime-local value, only used when launchMode is "schedule". */
  scheduleAt: string;
}

const EMPTY_FORM: LaunchForm = {
  name: "",
  symbol: "",
  maxSupply: "1000",
  mintPrice: "0.5",
  maxPerWallet: "5",
  royaltyPct: "5",
  baseUri: "",
  description: "",
  bannerUri: "",
  launchMode: "now",
  scheduleAt: "",
};

interface PendingSetup {
  version: 1;
  owner: string;
  form: LaunchForm;
  deployHash?: string;
  collectionAddress?: string;
  txs: TxEntry[];
  at: string;
}

const PENDING_STORAGE_KEY = "qimisyu-launch-setup-v1";

type PendingMap = Record<string, PendingSetup>;

function loadPendingMap(): PendingMap {
  try {
    const raw = localStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: PendingMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const pending = value as PendingSetup;
      if (
        pending &&
        pending.version === 1 &&
        typeof pending.owner === "string" &&
        pending.form &&
        typeof pending.form.name === "string"
      ) {
        const legacy = pending.form as LaunchForm & { openPublic?: boolean };
        const form: LaunchForm = {
          ...EMPTY_FORM,
          ...legacy,
          launchMode:
            legacy.launchMode ?? (legacy.openPublic === false ? "closed" : "now"),
          scheduleAt: legacy.scheduleAt ?? "",
        };
        out[key.toLowerCase()] = {
          ...pending,
          form,
          txs: Array.isArray(pending.txs) ? pending.txs : [],
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function savePendingMap(map: PendingMap) {
  try {
    localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage unavailable: recovery just won't survive a reload.
  }
}

/** Save to the local launched list right after deploy (dashboard source). */
function saveLocalCollection(pending: PendingSetup) {
  if (!pending.collectionAddress) return;
  try {
    const raw = localStorage.getItem(LAUNCHED_COLLECTIONS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    const entry = {
      name: pending.form.name.trim(),
      symbol: pending.form.symbol.trim().toUpperCase(),
      address: pending.collectionAddress,
      owner: pending.owner,
      at: pending.at,
    };
    const next = [
      entry,
      ...list.filter(
        (c) =>
          !c ||
          typeof c !== "object" ||
          String((c as { address?: unknown }).address ?? "").toLowerCase() !==
            pending.collectionAddress!.toLowerCase(),
      ),
    ];
    localStorage.setItem(LAUNCHED_COLLECTIONS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal: the registry/dashboard refresh still finds it on-chain
    // once registered.
  }
}

interface ValidatedLaunch {
  errors: Partial<Record<keyof LaunchForm, string>>;
  name: string;
  symbol: string;
  supply: number;
  perWallet: number;
  royaltyBps: number;
  priceWei: bigint;
  /** Normalized metadata URI, "" when intentionally left empty. */
  baseUri: string;
  description: string;
  bannerUri: string;
  launchMode: LaunchMode;
  /** Unix seconds for a scheduled launch; 0 otherwise. */
  mintStartsAt: number;
}

function validateForm(form: LaunchForm): ValidatedLaunch {
  const errors: ValidatedLaunch["errors"] = {};
  const name = form.name.trim();
  if (name.length < 1 || name.length > 40) {
    errors.name = "Name must be 1–40 characters.";
  }
  const symbol = form.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) {
    errors.symbol = "Symbol must be 1–10 letters or numbers.";
  }
  const supply = Number(form.maxSupply);
  if (!/^\d+$/.test(form.maxSupply.trim()) || supply < 1 || supply > 100_000) {
    errors.maxSupply = "Max supply must be a whole number between 1 and 100,000.";
  }
  const perWallet = Number(form.maxPerWallet);
  if (!/^\d+$/.test(form.maxPerWallet.trim()) || perWallet < 1) {
    errors.maxPerWallet = "Max per wallet must be a whole number of at least 1.";
  } else if (!errors.maxSupply && perWallet > supply) {
    errors.maxPerWallet = "Max per wallet cannot exceed the max supply.";
  }
  const royaltyBps = royaltyBpsFromPct(form.royaltyPct);
  if (royaltyBps === undefined) {
    errors.royaltyPct = "Royalty must be a number between 0% and 20%.";
  }
  const priceWei = parseQmsPrice(form.mintPrice);
  if (priceWei === undefined) {
    errors.mintPrice = "Mint price must be a number, e.g. 0.5 (0 is allowed).";
  }
  let baseUri = "";
  if (form.baseUri.trim()) {
    const validation = validateMetadataBaseUri(form.baseUri);
    if (!validation.ok || !validation.normalized) {
      errors.baseUri = validation.error ?? "Invalid metadata URI.";
    } else {
      baseUri = validation.normalized;
    }
  }
  if (byteLength(form.description) > 512) {
    errors.description = "Description is too long (max 512 characters).";
  }
  const banner = validateBannerUri(form.bannerUri);
  if (!banner.ok) errors.bannerUri = banner.error;
  let mintStartsAt = 0;
  if (form.launchMode === "schedule") {
    const parsed = form.scheduleAt ? new Date(form.scheduleAt).getTime() : NaN;
    if (!Number.isFinite(parsed)) {
      errors.scheduleAt = "Pick the launch date and time.";
    } else {
      mintStartsAt = Math.floor(parsed / 1000);
      if (parsed <= Date.now() + 60_000) {
        errors.scheduleAt = "Launch time must be at least a minute from now.";
      }
    }
  }

  return {
    errors,
    name,
    symbol,
    supply: Number.isInteger(supply) ? supply : 0,
    perWallet: Number.isInteger(perWallet) ? perWallet : 0,
    royaltyBps: royaltyBps ?? 0,
    priceWei: priceWei ?? 0n,
    baseUri,
    description: form.description.trim(),
    bannerUri: banner.normalized,
    launchMode: form.launchMode,
    mintStartsAt,
  };
}

interface ProbeState {
  forUri: string;
  ok: boolean;
  sample?: NftMetadata;
  error?: string;
}

export default function LaunchPage() {
  const { address, onQms, walletClient, connect, switchToQms } = useWallet();
  const [form, setForm] = useState<LaunchForm>(EMPTY_FORM);
  const [submitted, setSubmitted] = useState(false);
  const [probe, setProbe] = useState<ProbeState | undefined>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [pendingMap, setPendingMap] = useState<PendingMap>({});
  const [launched, setLaunched] = useState<{ name: string; href: string } | undefined>();
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);

  const validated = useMemo(() => validateForm(form), [form]);
  const registry = QIMISYU_CONTRACTS.registry;
  const pending = address ? pendingMap[address.toLowerCase()] : undefined;
  const pendingForOtherWallet = Object.values(pendingMap).some(
    (p) => !address || p.owner.toLowerCase() !== address.toLowerCase(),
  );

  useEffect(() => {
    setPendingMap(loadPendingMap());
  }, []);

  // Surface the pending setup's transactions when it becomes current.
  useEffect(() => {
    if (pending && txs.length === 0 && pending.txs.length > 0) {
      setTxs(pending.txs);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.owner, pending?.collectionAddress]);

  function updatePending(next: PendingSetup | null) {
    setPendingMap((prev) => {
      const map = { ...prev };
      const key = (next?.owner ?? address ?? "").toLowerCase();
      if (next) map[key] = next;
      else delete map[key];
      savePendingMap(map);
      return map;
    });
  }

  function setField<K extends keyof LaunchForm>(key: K, value: LaunchForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === "baseUri") setProbe(undefined);
  }

  function fieldError(key: keyof LaunchForm): string | undefined {
    const message = validated.errors[key];
    if (!message) return undefined;
    // Don't shout about untouched empty fields before the first submit.
    if (!submitted && typeof form[key] === "string" && !(form[key] as string).trim()) {
      return undefined;
    }
    return message;
  }

  async function checkMetadata(uri: string): Promise<boolean> {
    const validation = validateMetadataBaseUri(uri);
    if (!validation.ok || !validation.normalized) {
      setProbe({ forUri: uri.trim(), ok: false, error: validation.error });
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

  function recordTx(current: PendingSetup, label: string, hash: string): PendingSetup {
    const next = { ...current, txs: [...current.txs, { label, hash }] };
    updatePending(next);
    setTxs(next.txs);
    return next;
  }

  async function waitSuccess(hash: string) {
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: hash as `0x${string}`,
    });
    if (receipt.status === "reverted") {
      throw new Error("The transaction was reverted on-chain.");
    }
    return receipt;
  }

  /**
   * Steps after deploy: metadata -> phase -> registry. Each step first
   * reads on-chain state and skips itself when already done, so
   * continuing after a mid-setup failure never repeats a finished step.
   */
  async function runSetup(start: PendingSetup) {
    if (!walletClient || !address || !start.collectionAddress) {
      throw new Error("Connect the launching wallet to continue setup.");
    }
    const collection = start.collectionAddress as Address;
    const values = validateForm(start.form);
    let current = start;

    if (values.baseUri) {
      const onChain = await publicClient.readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "baseURI",
      });
      if (onChain !== values.baseUri) {
        setStatus("Checking metadata…");
        const result = await probeMetadata(values.baseUri);
        if (!result.ok) {
          throw new Error(
            result.error ??
              "Metadata check failed. Fix the metadata, then continue setup.",
          );
        }
        setStatus("Setting metadata URI — confirm in your wallet…");
        const hash = await writeWithGasBuffer(walletClient, {
          address: collection,
          abi: qimisyuCollectionAbi as never,
          functionName: "setBaseURI",
          args: [values.baseUri],
        } as never);
        current = recordTx(current, "Set metadata URI", hash);
        await waitSuccess(hash);
      }
    }

    if (values.launchMode === "schedule" && values.mintStartsAt > 0) {
      const onChainStart = await publicClient.readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "mintStartsAt",
      });
      if (Number(onChainStart) !== values.mintStartsAt) {
        setStatus("Setting launch schedule — confirm in your wallet…");
        const hash = await writeWithGasBuffer(walletClient, {
          address: collection,
          abi: qimisyuCollectionAbi as never,
          functionName: "setMintStartsAt",
          args: [BigInt(values.mintStartsAt)],
        } as never);
        current = recordTx(current, "Set launch schedule", hash);
        await waitSuccess(hash);
      }
    }

    if (values.launchMode !== "closed") {
      const phase = await publicClient.readContract({
        address: collection,
        abi: qimisyuCollectionAbi,
        functionName: "phase",
      });
      if (Number(phase) !== 2) {
        setStatus(
          values.launchMode === "schedule"
            ? "Arming scheduled mint — confirm in your wallet…"
            : "Opening public mint — confirm in your wallet…",
        );
        const hash = await writeWithGasBuffer(walletClient, {
          address: collection,
          abi: qimisyuCollectionAbi as never,
          functionName: "setPhase",
          args: [2],
        } as never);
        current = recordTx(
          current,
          values.launchMode === "schedule" ? "Arm scheduled mint" : "Open public mint",
          hash,
        );
        await waitSuccess(hash);
      }
    }

    if (registry) {
      const isRegistered = await publicClient.readContract({
        address: registry,
        abi: qimisyuRegistryAbi,
        functionName: "isRegistered",
        args: [collection],
      });
      if (!isRegistered) {
        setStatus("Registering collection — confirm in your wallet…");
        const hash = await writeWithGasBuffer(walletClient, {
          address: registry,
          abi: qimisyuRegistryAbi as never,
          functionName: "register",
          args: [collection, values.description, values.bannerUri],
        } as never);
        current = recordTx(current, "Register collection", hash);
        await waitSuccess(hash);
      }
    }

    updatePending(null);
    saveLocalCollection(current);
    await refreshCollections().catch(() => undefined);
    setDashboardRefreshKey((k) => k + 1);
    setLaunched({ name: values.name, href: collectionHref(collection) });
    const scheduledFuture =
      values.launchMode === "schedule" &&
      values.mintStartsAt > Math.floor(Date.now() / 1000);
    setStatus(
      scheduledFuture
        ? `${values.name} (${values.symbol}) is scheduled for ${formatMintStart(values.mintStartsAt)} and will appear in Upcoming Drops. Mint opens automatically at that time.`
        : `${values.name} (${values.symbol}) is live${values.launchMode !== "closed" ? " and public mint is open" : ""}.` +
            (registry ? "" : " Register it below once the registry launches."),
    );
  }

  async function launch() {
    setError(undefined);
    setStatus(undefined);
    setLaunched(undefined);
    setSubmitted(true);
    if (!walletClient || !address) return setError("Connect your wallet first.");
    if (!onQms) return setError("Switch your wallet to QMS Testnet first.");
    if (pending) {
      return setError("Finish the unfinished setup below first, or discard it.");
    }
    if (Object.keys(validated.errors).length > 0) {
      return setError("Fix the highlighted fields first.");
    }
    // Filled metadata must actually load before any deploy gas is spent.
    if (validated.baseUri && (!probe?.ok || probe.forUri !== validated.baseUri)) {
      const ok = await checkMetadata(validated.baseUri);
      if (!ok) {
        return setError("Metadata check failed — deploy blocked. Fix the URI and check again.");
      }
    }

    setBusy(true);
    let current: PendingSetup = {
      version: 1,
      owner: address,
      form: { ...form },
      txs: [],
      at: new Date().toISOString(),
    };
    setTxs([]);
    try {
      setStatus("Deploying your collection — confirm in your wallet…");
      let hash: `0x${string}`;
      try {
        hash = await walletClient.deployContract({
          account: address,
          chain: undefined,
          abi: qimisyuCollectionAbi,
          bytecode: QIMISYU_COLLECTION_BYTECODE,
          args: [
            validated.name,
            validated.symbol,
            BigInt(validated.supply),
            validated.priceWei,
            BigInt(validated.perWallet),
            address,
            BigInt(validated.royaltyBps),
            address,
          ],
        });
      } catch (err) {
        // Nothing was sent (e.g. rejected in wallet): no recovery state.
        throw err;
      }
      // From here on, persist everything so setup can be resumed.
      current = { ...current, deployHash: hash };
      updatePending(current);
      current = recordTx(current, "Deploy collection", hash);
      setStatus("Deploy sent — waiting for confirmation…");
      const receipt = await waitSuccess(hash).catch((err) => {
        if (err instanceof Error && /reverted/.test(err.message)) {
          updatePending(null); // deploy failed on-chain; start fresh
        }
        throw err;
      });
      if (!receipt.contractAddress) {
        throw new Error("Deploy confirmed but no contract address returned. Continue setup to retry.");
      }
      current = { ...current, collectionAddress: receipt.contractAddress };
      updatePending(current);
      saveLocalCollection(current);
      setDashboardRefreshKey((k) => k + 1);
      await runSetup(current);
    } catch (err) {
      setError(friendlyError(err, "Launch failed. Please try again."));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function continueSetup() {
    if (!pending) return;
    setError(undefined);
    setStatus(undefined);
    setLaunched(undefined);
    if (!walletClient || !address) return setError("Connect the launching wallet first.");
    if (!onQms) return setError("Switch your wallet to QMS Testnet first.");
    setBusy(true);
    try {
      let current = pending;
      setTxs(current.txs);
      if (!current.collectionAddress) {
        if (!current.deployHash) {
          updatePending(null);
          throw new Error("No deploy transaction was recorded. Launch again.");
        }
        setStatus("Checking the deploy transaction…");
        const receipt = await waitSuccess(current.deployHash).catch((err) => {
          if (err instanceof Error && /reverted/.test(err.message)) {
            updatePending(null);
          }
          throw err;
        });
        if (!receipt.contractAddress) {
          throw new Error("Deploy confirmed but no contract address returned.");
        }
        current = { ...current, collectionAddress: receipt.contractAddress };
        updatePending(current);
        saveLocalCollection(current);
        setDashboardRefreshKey((k) => k + 1);
      }
      await runSetup(current);
    } catch (err) {
      setError(friendlyError(err, "Setup failed. You can continue again."));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  function discardSetup() {
    updatePending(null);
    setTxs([]);
    setError(undefined);
    setStatus("Setup dismissed. Manage the collection below.");
    setDashboardRefreshKey((k) => k + 1);
  }

  const bannerPreview =
    !validated.errors.bannerUri && form.bannerUri.trim()
      ? resolveIpfsUrl(validateBannerUri(form.bannerUri).normalized)
      : "";
  const metadataSummary = !form.baseUri.trim()
    ? "None — artwork won't show"
    : probe?.ok && probe.forUri === validated.baseUri
      ? `Checked ✓${probe.sample?.name ? ` · ${probe.sample.name}` : ""}`
      : validated.errors.baseUri
        ? "Invalid"
        : "Not checked yet";

  return (
    <>
      <section className="hero">
        <h1>Create your own collection</h1>
      </section>

      {pending && (
        <div className="card" style={{ marginBottom: 24, width: "min(760px, 100%)", marginInline: "auto" }} role="status">
          <h2>Setup unfinished</h2>
          <p style={{ marginTop: 0 }}>
            <strong>{pending.form.name.trim() || "Your collection"}</strong>
            {pending.collectionAddress
              ? " is deployed. Continue setup to finish — no new deploy needed."
              : " deploy was sent. Continue setup to check it."}
          </p>
          <div className="hero-actions" style={{ marginTop: 0 }}>
            {!address ? (
              <button className="btn btn-primary" onClick={() => void connect()}>
                Connect Wallet
              </button>
            ) : !onQms ? (
              <button className="btn btn-warn" onClick={() => void switchToQms()}>
                Switch to QMS Testnet
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => void continueSetup()} disabled={busy}>
                {busy ? "Working…" : "Continue setup"}
              </button>
            )}
            <button className="btn btn-ghost" onClick={discardSetup} disabled={busy}>
              Discard setup
            </button>
          </div>
        </div>
      )}
      {!pending && pendingForOtherWallet && (
        <p className="notice" style={{ marginBottom: 24 }}>
          Unfinished setup saved for another wallet. Connect that wallet to continue it.
        </p>
      )}

      <div className="card launch-form">
        <div className="launch-grid">
          <label>
            Collection name
            <input
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="e.g. Coobee"
              maxLength={40}
              aria-invalid={Boolean(fieldError("name"))}
            />
            {fieldError("name") && <span className="field-error">{fieldError("name")}</span>}
          </label>
          <label>
            Symbol
            <input
              value={form.symbol}
              onChange={(e) => setField("symbol", e.target.value.toUpperCase())}
              placeholder="e.g. COOBEE"
              maxLength={10}
              aria-invalid={Boolean(fieldError("symbol"))}
            />
            {fieldError("symbol") && <span className="field-error">{fieldError("symbol")}</span>}
          </label>
          <label>
            Max supply
            <input
              value={form.maxSupply}
              onChange={(e) => setField("maxSupply", e.target.value)}
              inputMode="numeric"
              aria-invalid={Boolean(fieldError("maxSupply"))}
            />
            {fieldError("maxSupply") && (
              <span className="field-error">{fieldError("maxSupply")}</span>
            )}
          </label>
          <label>
            Mint price (QMS)
            <input
              value={form.mintPrice}
              onChange={(e) => setField("mintPrice", e.target.value)}
              inputMode="decimal"
              aria-invalid={Boolean(fieldError("mintPrice"))}
            />
            {fieldError("mintPrice") && (
              <span className="field-error">{fieldError("mintPrice")}</span>
            )}
          </label>
          <label>
            Max per wallet
            <input
              value={form.maxPerWallet}
              onChange={(e) => setField("maxPerWallet", e.target.value)}
              inputMode="numeric"
              aria-invalid={Boolean(fieldError("maxPerWallet"))}
            />
            {fieldError("maxPerWallet") && (
              <span className="field-error">{fieldError("maxPerWallet")}</span>
            )}
          </label>
          <label>
            Creator royalty % (max 20)
            <input
              value={form.royaltyPct}
              onChange={(e) => setField("royaltyPct", e.target.value)}
              inputMode="decimal"
              aria-invalid={Boolean(fieldError("royaltyPct"))}
            />
            {fieldError("royaltyPct") && (
              <span className="field-error">{fieldError("royaltyPct")}</span>
            )}
          </label>
        </div>

        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="launch-metadata" style={{ fontWeight: 600 }}>
            Metadata base URI (optional)
          </label>
          <div className="inline-form">
            <input
              id="launch-metadata"
              value={form.baseUri}
              onChange={(e) => setField("baseUri", e.target.value)}
              placeholder="ipfs://bafy…/"
              aria-invalid={Boolean(fieldError("baseUri"))}
            />
            <button
              className="btn"
              disabled={checking || !form.baseUri.trim() || Boolean(validated.errors.baseUri)}
              onClick={() => void checkMetadata(form.baseUri)}
            >
              {checking ? "Checking…" : probe && !probe.ok ? "Check again" : "Check metadata"}
            </button>
          </div>
          {fieldError("baseUri") && <span className="field-error">{fieldError("baseUri")}</span>}
          {!form.baseUri.trim() && (
            <p className="notice" style={{ margin: 0 }}>
              No metadata — artwork won&apos;t show. You can add it later below.
            </p>
          )}
          {probe?.ok && (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {probe.sample?.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={probe.sample.imageUrl}
                  alt=""
                  style={{ width: 72, height: 72, borderRadius: 14, objectFit: "cover" }}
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
          <details>
            <summary style={{ fontWeight: 600, cursor: "pointer" }}>
              How to prepare IPFS metadata
            </summary>
            <ol style={{ margin: "10px 0 0", paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>Upload your images folder to IPFS (e.g. Pinata or IPFS Desktop). Copy its CID.</li>
              <li>
                In each metadata file (<code>1.json</code>, <code>2.json</code>, …) set{" "}
                <code>image</code> to <code>ipfs://&lt;images CID&gt;/1.png</code> (matching file).
              </li>
              <li>
                Upload the metadata folder to IPFS, paste{" "}
                <code>ipfs://&lt;metadata CID&gt;/</code> above, then Check metadata.
              </li>
            </ol>
            <p className="muted" style={{ marginBottom: 0 }}>
              QIMISYU doesn&apos;t upload files — bring your own IPFS account.
            </p>
          </details>
        </div>

        <label>
          Description (optional)
          <textarea
            value={form.description}
            onChange={(e) => setField("description", e.target.value)}
            rows={3}
            maxLength={512}
            aria-invalid={Boolean(fieldError("description"))}
          />
          {fieldError("description") && (
            <span className="field-error">{fieldError("description")}</span>
          )}
        </label>
        <label>
          Banner link (optional)
          <input
            value={form.bannerUri}
            onChange={(e) => setField("bannerUri", e.target.value)}
            placeholder="ipfs://bafy…/banner.png"
            aria-invalid={Boolean(fieldError("bannerUri"))}
          />
          {fieldError("bannerUri") && (
            <span className="field-error">{fieldError("bannerUri")}</span>
          )}
        </label>
        {bannerPreview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={bannerPreview}
            alt=""
            style={{
              width: "100%",
              maxHeight: 180,
              borderRadius: 14,
              objectFit: "cover",
              display: "block",
            }}
          />
        )}

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: 10 }}>
          <legend style={{ fontWeight: 600, padding: 0 }}>Launch timing</legend>
          <label className="check-row">
            <input
              type="radio"
              name="launch-mode"
              checked={form.launchMode === "now"}
              onChange={() => setField("launchMode", "now")}
            />
            Open public mint right after launch
          </label>
          <label className="check-row">
            <input
              type="radio"
              name="launch-mode"
              checked={form.launchMode === "schedule"}
              onChange={() => {
                setField("launchMode", "schedule");
                if (!form.scheduleAt) {
                  setField(
                    "scheduleAt",
                    toDateTimeLocalValue(Math.floor(Date.now() / 1000) + 3600),
                  );
                }
              }}
            />
            Schedule launch — appears in Upcoming Drops
          </label>
          {form.launchMode === "schedule" && (
            <div style={{ display: "grid", gap: 7, marginLeft: 28 }}>
              <label htmlFor="launch-schedule" style={{ fontWeight: 600 }}>
                Mint opens at
              </label>
              <input
                id="launch-schedule"
                type="datetime-local"
                value={form.scheduleAt}
                min={toDateTimeLocalValue(Math.floor(Date.now() / 1000) + 120)}
                onChange={(e) => setField("scheduleAt", e.target.value)}
                aria-invalid={Boolean(fieldError("scheduleAt"))}
              />
              {fieldError("scheduleAt") && (
                <span className="field-error">{fieldError("scheduleAt")}</span>
              )}
              <p className="muted" style={{ margin: 0 }}>
                Your timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. The
                collection shows in Upcoming Drops right away and mint opens
                automatically at this time — you can change it later below.
              </p>
            </div>
          )}
          <label className="check-row">
            <input
              type="radio"
              name="launch-mode"
              checked={form.launchMode === "closed"}
              onChange={() => setField("launchMode", "closed")}
            />
            Keep mint closed for now
          </label>
        </fieldset>

        <div aria-label="Launch summary">
          <strong>Summary</strong>
          <div className="kv" style={{ marginBottom: 0 }}>
            <div>
              <div className="label">Collection</div>
              <strong>
                {validated.name || "—"}
                {validated.symbol ? ` · ${validated.symbol}` : ""}
              </strong>
            </div>
            <div>
              <div className="label">Supply</div>
              <strong>{validated.supply ? validated.supply.toLocaleString() : "—"}</strong>
            </div>
            <div>
              <div className="label">Mint price</div>
              <strong>
                {validated.errors.mintPrice ? "—" : `${form.mintPrice.trim() || "0"} QMS`}
              </strong>
            </div>
            <div>
              <div className="label">Max per wallet</div>
              <strong>{validated.perWallet || "—"}</strong>
            </div>
            <div>
              <div className="label">Royalty</div>
              <strong>
                {validated.errors.royaltyPct ? "—" : `${validated.royaltyBps / 100}%`}
              </strong>
            </div>
            <div>
              <div className="label">Metadata</div>
              <strong>{metadataSummary}</strong>
            </div>
            <div>
              <div className="label">Mint</div>
              <strong>
                {form.launchMode === "now"
                  ? "Open public"
                  : form.launchMode === "closed"
                    ? "Closed"
                    : validated.mintStartsAt
                      ? `Upcoming · ${formatMintStart(validated.mintStartsAt)}`
                      : "Scheduled"}
              </strong>
            </div>
            <div>
              <div className="label">Registry</div>
              <strong>{registry ? "Register on launch" : "Not live yet"}</strong>
            </div>
          </div>
        </div>

        {!address ? (
          <button className="btn btn-primary" onClick={() => void connect()}>
            Connect Wallet to Launch
          </button>
        ) : !onQms ? (
          <button className="btn btn-warn" onClick={() => void switchToQms()}>
            Switch to QMS Testnet
          </button>
        ) : (
          <button
            className="btn btn-primary"
            onClick={() => void launch()}
            disabled={busy || checking || Boolean(pending)}
          >
            {busy ? "Launching…" : pending ? "Finish setup above first" : "Launch Collection"}
          </button>
        )}
        {status && <p className="notice notice-ok" style={{ margin: 0 }}>{status}</p>}
        {launched && (
          <div className="hero-actions" style={{ marginTop: 0 }}>
            <Link className="btn btn-primary" href={launched.href}>
              View {launched.name}
            </Link>
            <a className="btn" href="#manage">
              Manage below
            </a>
          </div>
        )}
        <TxLinks txs={txs} />
        {error && <p className="notice notice-error" style={{ margin: 0 }}>{error}</p>}
      </div>

      <LaunchDashboard refreshKey={dashboardRefreshKey} />
    </>
  );
}
