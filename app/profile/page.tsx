"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { nftFor } from "@/components/CollectionPanels";
import { ItemModal } from "@/components/ItemModal";
import { NftCard } from "@/components/NftCard";
import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { UserAvatar } from "@/components/UserBadge";
import { qimisyuCollectionAbi, qimisyuProfilesAbi } from "@/lib/abis";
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
import { collectionStats } from "@/lib/marketStats";
import {
  AVATAR_PRESETS,
  parseAvatar,
  presetAvatarValue,
  refreshProfile,
  resolveName,
  setCachedProfile,
  useProfile,
  validateAvatarUrl,
  validateUsername,
} from "@/lib/profiles";
import { getQmsPriceUsdc } from "@/lib/qwap";
import { useMarketStats } from "@/lib/useMarketStats";
import { useWallet, writeWithGasBuffer } from "@/lib/wallet";

type AvatarMode = "preset" | "url" | "none";
type NameStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available" }
  | { kind: "yours" }
  | { kind: "taken" }
  | { kind: "error" };
type SaveState =
  | { kind: "idle" }
  | { kind: "pending"; hash?: string }
  | { kind: "done"; hash: string }
  | { kind: "error"; message: string };

export default function ProfilePage() {
  const {
    address,
    onQms,
    balances,
    walletClient,
    connect,
    switchToQms,
    refreshBalances,
    error,
  } = useWallet();
  const profile = useProfile(address);
  const { stats } = useMarketStats();
  const [qmsPrice, setQmsPrice] = useState<number | undefined>();
  const [ownedIds, setOwnedIds] = useState<number[] | undefined>();
  const [selected, setSelected] = useState<DemoNft | null>(null);
  const [copied, setCopied] = useState(false);

  // Edit-form state, initialised once per wallet from the on-chain profile.
  const [nameInput, setNameInput] = useState("");
  const [avatarMode, setAvatarMode] = useState<AvatarMode>("preset");
  const [presetId, setPresetId] = useState(AVATAR_PRESETS[0].id);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [nameStatus, setNameStatus] = useState<NameStatus>({ kind: "idle" });
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const formInitFor = useRef<string | undefined>(undefined);

  useEffect(() => {
    getQmsPriceUsdc().then(setQmsPrice).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!address || !profile || formInitFor.current === address.toLowerCase()) return;
    formInitFor.current = address.toLowerCase();
    setNameInput(profile.name);
    const parsed = parseAvatar(profile.avatar);
    if (parsed.kind === "preset") {
      setAvatarMode("preset");
      setPresetId(parsed.preset.id);
    } else if (parsed.kind === "url") {
      setAvatarMode("url");
      setAvatarUrl(profile.avatar);
    } else if (profile.name) {
      setAvatarMode("none");
    }
  }, [address, profile]);

  // Live availability check (debounced) via resolveName.
  const nameError = nameInput ? validateUsername(nameInput) : null;
  useEffect(() => {
    if (!address || !nameInput || nameError) {
      setNameStatus({ kind: "idle" });
      return;
    }
    if (profile?.name && profile.name.toLowerCase() === nameInput.toLowerCase()) {
      setNameStatus({ kind: "yours" });
      return;
    }
    setNameStatus({ kind: "checking" });
    let cancelled = false;
    const timer = setTimeout(() => {
      resolveName(nameInput)
        .then((owner) => {
          if (cancelled) return;
          if (!owner) setNameStatus({ kind: "available" });
          else if (owner.toLowerCase() === address.toLowerCase())
            setNameStatus({ kind: "yours" });
          else setNameStatus({ kind: "taken" });
        })
        .catch(() => {
          if (!cancelled) setNameStatus({ kind: "error" });
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [address, nameInput, nameError, profile?.name]);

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
        const indexes = Array.from({ length: Math.min(Number(count), 100) }, (_, i) => i);
        const ids = await Promise.all(
          indexes.map((i) =>
            publicClient.readContract({
              address: collection,
              abi: qimisyuCollectionAbi,
              functionName: "tokenOfOwnerByIndex",
              args: [address, BigInt(i)],
            }),
          ),
        );
        if (!cancelled) setOwnedIds(ids.map(Number));
      } catch {
        if (!cancelled) setOwnedIds(undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address]);

  const genesisStats = collectionStats(stats, QIMISYU_CONTRACTS.genesisCollection);
  const myListedIds = useMemo(() => {
    if (!address || !genesisStats) return undefined;
    return [...genesisStats.byToken.values()]
      .filter(
        (t) =>
          t.listingPrice !== undefined &&
          t.seller?.toLowerCase() === address.toLowerCase(),
      )
      .map((t) => Number(t.tokenId));
  }, [address, genesisStats]);
  const myOfferCount = useMemo(() => {
    if (!address || !genesisStats) return undefined;
    let count = 0;
    for (const token of genesisStats.byToken.values()) {
      count += token.offers.filter(
        (o) => o.buyer.toLowerCase() === address.toLowerCase(),
      ).length;
    }
    return count;
  }, [address, genesisStats]);

  if (!address) {
    return (
      <section className="hero">
        <p className="eyebrow">Profile</p>
        <h1>Connect your wallet.</h1>
        <p>
          Claim your QIMISYU username and avatar, and see your QMS, test USDC and test USDT
          balances read live from QMS Testnet. Use a throwaway testnet account — never a wallet
          holding real funds.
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

  const avatarValue =
    avatarMode === "preset"
      ? presetAvatarValue(presetId)
      : avatarMode === "url"
        ? avatarUrl.trim()
        : "";
  const avatarError = avatarMode === "url" ? validateAvatarUrl(avatarUrl) : null;
  const dirty =
    profile !== undefined &&
    (nameInput !== profile.name || avatarValue !== profile.avatar);
  const canSave =
    Boolean(walletClient) &&
    onQms &&
    !nameError &&
    nameInput.length > 0 &&
    !avatarError &&
    nameStatus.kind !== "taken" &&
    nameStatus.kind !== "checking" &&
    save.kind !== "pending" &&
    dirty;

  async function saveProfile() {
    if (!walletClient || !address) return;
    setSave({ kind: "pending" });
    try {
      const hash = await writeWithGasBuffer(walletClient, {
        address: QIMISYU_CONTRACTS.profiles,
        abi: qimisyuProfilesAbi as never,
        functionName: "setProfile",
        args: [nameInput, avatarValue],
      } as never);
      setSave({ kind: "pending", hash });
      setTxs((prev) => [{ label: "Save profile", hash }, ...prev]);
      await publicClient.waitForTransactionReceipt({ hash });
      // Refresh the shared profile cache so Header, Activity, Holders and
      // every other badge show the new name/avatar right away.
      setCachedProfile(address, { name: nameInput, avatar: avatarValue });
      await refreshProfile(address).catch(() => undefined);
      setSave({ kind: "done", hash });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Transaction failed.";
      const message = /name taken/i.test(raw)
        ? `“${nameInput}” was just claimed by someone else. Pick another name.`
        : /user rejected|denied/i.test(raw)
          ? "Transaction rejected in your wallet — profile not saved."
          : raw;
      setSave({ kind: "error", message });
      if (/name taken/i.test(raw)) setNameStatus({ kind: "taken" });
    }
  }

  const ownedDemo = DEMO_NFTS.slice(0, 3);
  const displayName = profile?.name ?? "";

  return (
    <>
      <section className="profile-head">
        <UserAvatar avatar={profile?.avatar} seed={displayName || address} size={96} />
        <div className="profile-head-text">
          <p className="eyebrow" style={{ color: "var(--accent-2)", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", fontSize: "0.8rem", margin: "0 0 6px" }}>
            Your profile
          </p>
          <h1>{displayName || "Set your name"}</h1>
          {displayName ? (
            <p className="muted" style={{ margin: "0 0 8px" }}>
              Public profile:{" "}
              <Link href={`/user/${encodeURIComponent(displayName)}`}>
                qimisyu.vercel.app/user/{displayName}
              </Link>{" "}
              — other users see this name and avatar, not your address.
            </p>
          ) : (
            <p className="muted" style={{ margin: "0 0 8px" }}>
              {profile === undefined
                ? "Loading your on-chain profile…"
                : "You have no username yet, so other users see your short wallet address. Claim a name below and it replaces your address everywhere on QIMISYU."}
            </p>
          )}
          <div className="profile-address-small">
            <span>{shortAddress(address)}</span>
            <button
              className="btn btn-ghost copy-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                });
              }}
            >
              {copied ? "Copied" : "Copy address"}
            </button>
            <a href={explorerAddressUrl(address)} target="_blank" rel="noreferrer">
              QMSScan
            </a>
            <span>
              {onQms ? "· QMS Testnet (19480)" : "· Wrong network"}
            </span>
          </div>
          {!onQms && (
            <button
              className="btn btn-warn"
              style={{ marginTop: 12 }}
              onClick={() => void switchToQms()}
            >
              Switch to QMS Testnet
            </button>
          )}
        </div>
      </section>

      <section className="card" aria-label="Edit profile">
        <h2>{displayName ? "Edit profile" : "Claim your username"}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Your name and avatar are stored on-chain in the QIMISYU profile registry — one
          transaction, no account or password. Renaming releases your old name for anyone else
          to claim.
        </p>
        <div className="profile-form">
          <label>
            Username
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value.trim())}
              placeholder="e.g. MadCat_29"
              maxLength={20}
              autoComplete="off"
              aria-invalid={Boolean(nameError) || nameStatus.kind === "taken"}
            />
            {nameError && <span className="field-error">{nameError}</span>}
            {!nameError && nameStatus.kind === "checking" && (
              <span className="field-hint">Checking availability on-chain…</span>
            )}
            {!nameError && nameStatus.kind === "available" && (
              <span className="field-ok">“{nameInput}” is available ✓</span>
            )}
            {!nameError && nameStatus.kind === "yours" && (
              <span className="field-ok">This is your current name ✓</span>
            )}
            {!nameError && nameStatus.kind === "taken" && (
              <span className="field-error">
                “{nameInput}” is already taken by another user. Names are unique
                (case-insensitive) — try a variation.
              </span>
            )}
            {!nameError && nameStatus.kind === "error" && (
              <span className="field-hint">
                Could not check availability right now; the contract still enforces uniqueness
                when you save.
              </span>
            )}
            <span className="field-hint">
              3–20 characters: letters, numbers and underscores. Your public page will be
              /user/{nameInput || "yourname"}.
            </span>
          </label>

          <div>
            <p style={{ fontWeight: 600, fontSize: "0.92rem", margin: "0 0 8px" }}>Avatar</p>
            <div className="avatar-mode-row" role="tablist" aria-label="Avatar type">
              <button
                role="tab"
                aria-selected={avatarMode === "preset"}
                className={`chip${avatarMode === "preset" ? " chip-active" : ""}`}
                onClick={() => setAvatarMode("preset")}
              >
                Built-in avatar
              </button>
              <button
                role="tab"
                aria-selected={avatarMode === "url"}
                className={`chip${avatarMode === "url" ? " chip-active" : ""}`}
                onClick={() => setAvatarMode("url")}
              >
                My photo (link)
              </button>
              <button
                role="tab"
                aria-selected={avatarMode === "none"}
                className={`chip${avatarMode === "none" ? " chip-active" : ""}`}
                onClick={() => setAvatarMode("none")}
              >
                No avatar
              </button>
            </div>

            {avatarMode === "preset" && (
              <>
                <div className="preset-grid" style={{ marginTop: 12 }}>
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      className={`preset-option${presetId === preset.id ? " preset-option-selected" : ""}`}
                      onClick={() => setPresetId(preset.id)}
                      aria-pressed={presetId === preset.id}
                    >
                      <UserAvatar avatar={presetAvatarValue(preset.id)} seed={preset.id} size={48} />
                      {preset.label.replace("Origami ", "")}
                    </button>
                  ))}
                </div>
                <p className="field-hint" style={{ marginTop: 8 }}>
                  Built-in origami-cat avatars are drawn by the app — nothing to upload, and
                  they always load.
                </p>
              </>
            )}

            {avatarMode === "url" && (
              <label style={{ marginTop: 12 }}>
                Photo link
                <input
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://… or ipfs://…"
                  autoComplete="off"
                  aria-invalid={Boolean(avatarError && avatarUrl)}
                />
                {avatarError && avatarUrl && <span className="field-error">{avatarError}</span>}
                <span className="field-hint">
                  Paste a link to a photo you host elsewhere (https:// or ipfs://). Only the
                  link is saved on-chain — uploading a file is not supported and no image is
                  stored by QIMISYU, so the link must stay online for your photo to show.
                </span>
              </label>
            )}

            {avatarMode === "none" && (
              <p className="field-hint" style={{ marginTop: 10 }}>
                A coloured origami-cat identicon generated from your name will be shown instead.
              </p>
            )}
          </div>

          <div className="profile-preview" aria-label="Profile preview">
            <UserAvatar avatar={avatarValue} seed={nameInput || address} size={64} />
            <div>
              <div className="preview-name">{nameInput || "Your name"}</div>
              <div className="muted small">
                Preview — this is how you appear in Activity, Holders, Offers and item pages.
              </div>
            </div>
          </div>

          <div>
            <button
              className="btn btn-primary"
              disabled={!canSave}
              onClick={() => void saveProfile()}
            >
              {save.kind === "pending"
                ? save.hash
                  ? "Saving on-chain…"
                  : "Confirm in your wallet…"
                : displayName
                  ? "Save profile"
                  : "Claim name & save"}
            </button>
            {!onQms && (
              <span className="field-hint" style={{ marginLeft: 12 }}>
                Switch to QMS Testnet to save.
              </span>
            )}
            {onQms && profile !== undefined && !dirty && save.kind !== "done" && (
              <span className="field-hint" style={{ marginLeft: 12 }}>
                No changes to save.
              </span>
            )}
            {save.kind === "pending" && (
              <p className="notice" style={{ marginTop: 14 }}>
                {save.hash
                  ? "Transaction sent — waiting for confirmation…"
                  : "Confirm the transaction in your wallet…"}
              </p>
            )}
            {save.kind === "done" && (
              <p className="notice notice-ok" style={{ marginTop: 14 }}>
                Profile saved ✓ You now appear as <strong>{displayName || nameInput}</strong>{" "}
                across QIMISYU.{" "}
                <Link href={`/user/${encodeURIComponent(displayName || nameInput)}`}>
                  View your public profile
                </Link>
              </p>
            )}
            {save.kind === "error" && (
              <p className="notice notice-error" style={{ marginTop: 14 }}>{save.message}</p>
            )}
            <TxLinks txs={txs} />
          </div>
        </div>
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
            Balances above are live.
          </p>
        )}
        {NFT_CONTRACTS_DEPLOYED && ownedIds !== undefined && ownedIds.length === 0 && (
          <p className="muted">No Qimisyu Genesis NFTs in this wallet yet. Mint one on the Launchpad.</p>
        )}
        <div className="grid">
          {(NFT_CONTRACTS_DEPLOYED
            ? (ownedIds ?? []).map(nftFor)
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
        <h2>Listed &amp; offers</h2>
        <p className="muted">
          {myListedIds === undefined || myOfferCount === undefined
            ? "Loading your live listings and escrowed offers…"
            : `${myListedIds.length} active listing${myListedIds.length === 1 ? "" : "s"} · ${myOfferCount} active offer${myOfferCount === 1 ? "" : "s"} escrowed on-chain. Open an item to cancel a listing or offer.`}
        </p>
        <div className="grid">
          {(myListedIds ?? []).map(nftFor).map((nft) => (
            <NftCard
              key={nft.tokenId}
              nft={nft}
              qmsPriceUsdc={qmsPrice}
              demo={false}
              liveListingPrice={genesisStats?.byToken.get(String(nft.tokenId))?.listingPrice}
              liveBestOffer={genesisStats?.byToken.get(String(nft.tokenId))?.bestOffer}
              statsLoaded={Boolean(genesisStats)}
              onSelect={setSelected}
            />
          ))}
        </div>
        <p className="muted small">
          <a href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">Faucet</a>
          {" · "}
          <a href={QMS_EXPLORER_URL} target="_blank" rel="noreferrer">QMSScan explorer</a>
        </p>
      </section>

      {selected && (
        <ItemModal nft={selected} qmsPriceUsdc={qmsPrice} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
