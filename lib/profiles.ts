"use client";

/**
 * On-chain user profiles (QimisyuProfiles registry): unique username +
 * avatar string per address.
 *
 * Display rule (Mad): once a user sets a name, the UI shows the name —
 * never their wallet address. The short address is only a fallback for
 * users who have not set a name yet.
 *
 * Reads are batched: every profile requested in the same tick is
 * coalesced into one Multicall3 `getProfile` batch (the canonical
 * Multicall3 deployment answers on QMS Testnet, verified 2026-12-23),
 * with a concurrency-capped `Promise.all` fallback if multicall is
 * unavailable. Results live in a module cache shared by all components,
 * so Activity / Holders / Offers / Header resolve the same addresses
 * once per session (5-minute TTL, invalidated on save).
 *
 * Avatar string formats stored on-chain:
 *   "preset:<id>"        built-in origami-cat avatar (rendered as SVG)
 *   "https://…"          photo hosted elsewhere (link only, no upload)
 *   "ipfs://<cid>[/…]"   IPFS photo, rendered via a public gateway
 *   "<cid>"              bare IPFS CID, same gateway treatment
 *   ""                   no avatar → deterministic identicon cat
 */
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { qimisyuProfilesAbi } from "./abis";
import { QIMISYU_CONTRACTS, publicClient } from "./config";

export interface UserProfile {
  /** Username as stored on-chain ("" = not set). */
  name: string;
  /** Raw avatar string as stored on-chain ("" = not set). */
  avatar: string;
}

export const EMPTY_PROFILE: UserProfile = { name: "", avatar: "" };

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
/** Canonical Multicall3 deployment; verified live on QMS Testnet. */
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const CACHE_TTL_MS = 5 * 60_000;
const FAILURE_TTL_MS = 15_000;
const FALLBACK_CONCURRENCY = 8;

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

/** Human-readable validation error, or null when the name is valid. */
export function validateUsername(name: string): string | null {
  if (name.length < 3 || name.length > 20) return "Name must be 3–20 characters.";
  if (!/^[A-Za-z0-9_]+$/.test(name)) return "Only letters, numbers and underscores.";
  return null;
}

export function isValidAddress(value?: string | null): value is Address {
  return Boolean(value && /^0x[0-9a-fA-F]{40}$/.test(value) && value.toLowerCase() !== ZERO_ADDRESS);
}

/* ------------------------------------------------------------------ */
/* Avatar presets + rendering helpers                                  */
/* ------------------------------------------------------------------ */

export interface AvatarPreset {
  id: string;
  label: string;
  /** Background gradient stops. */
  bg: [string, string];
  face: string;
  facet: string;
  ear: string;
  accent: string;
  eyes: "closed" | "open" | "wink";
  blush: boolean;
}

/** Built-in origami-cat avatars — pure SVG, no binary files. */
export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: "violet", label: "Origami Violet", bg: ["#e6e9fc", "#ffb3c9"], face: "#ede9ff", facet: "#c9bcff", ear: "#7c5cff", accent: "#22d3ee", eyes: "closed", blush: true },
  { id: "cyan", label: "Origami Cyan", bg: ["#ecfeff", "#a5f3fc"], face: "#ecfeff", facet: "#a5f3fc", ear: "#0e7490", accent: "#fbbf24", eyes: "open", blush: false },
  { id: "mint", label: "Origami Mint", bg: ["#ecfdf5", "#a7f3d0"], face: "#ecfdf5", facet: "#a7f3d0", ear: "#047857", accent: "#f472b6", eyes: "closed", blush: true },
  { id: "amber", label: "Origami Amber", bg: ["#fffbeb", "#fde68a"], face: "#fffbeb", facet: "#fde68a", ear: "#b45309", accent: "#7c5cff", eyes: "wink", blush: true },
  { id: "rose", label: "Origami Rose", bg: ["#fff1f2", "#fecdd3"], face: "#fff1f2", facet: "#fecdd3", ear: "#be123c", accent: "#22d3ee", eyes: "open", blush: true },
  { id: "ocean", label: "Origami Ocean", bg: ["#eff6ff", "#bfdbfe"], face: "#eff6ff", facet: "#bfdbfe", ear: "#1d4ed8", accent: "#34d399", eyes: "closed", blush: false },
  { id: "lime", label: "Origami Lime", bg: ["#f7fee7", "#d9f99d"], face: "#f7fee7", facet: "#d9f99d", ear: "#4d7c0f", accent: "#f59e0b", eyes: "open", blush: false },
  { id: "coral", label: "Origami Coral", bg: ["#fff7ed", "#fed7aa"], face: "#fff7ed", facet: "#fed7aa", ear: "#c2410c", accent: "#38bdf8", eyes: "wink", blush: true },
];

export function presetAvatarValue(presetId: string): string {
  return `preset:${presetId}`;
}

export function findPreset(presetId: string): AvatarPreset | undefined {
  return AVATAR_PRESETS.find((p) => p.id === presetId);
}

type Palette = Pick<AvatarPreset, "bg" | "face" | "facet" | "ear" | "accent" | "eyes" | "blush">;

function catSvg(p: Palette): string {
  const eyes =
    p.eyes === "open"
      ? `<circle cx="38" cy="56" r="3.4" fill="#1e1b33"/><circle cx="62" cy="56" r="3.4" fill="#1e1b33"/>`
      : p.eyes === "wink"
        ? `<path d="M32 56 q6 5 12 0" stroke="#1e1b33" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="62" cy="56" r="3.4" fill="#1e1b33"/>`
        : `<path d="M32 55 q6 6 12 0" stroke="#1e1b33" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M56 55 q6 6 12 0" stroke="#1e1b33" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  const blush = p.blush
    ? `<ellipse cx="30" cy="66" rx="6" ry="3.4" fill="#f9a8d4" opacity="0.75"/><ellipse cx="70" cy="66" rx="6" ry="3.4" fill="#f9a8d4" opacity="0.75"/>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${p.bg[0]}"/><stop offset="1" stop-color="${p.bg[1]}"/>` +
    `</linearGradient></defs>` +
    `<rect width="100" height="100" fill="url(#g)"/>` +
    // Origami ears (folded triangles) + inner-ear facets.
    `<polygon points="22,44 26,16 46,32" fill="${p.ear}"/>` +
    `<polygon points="78,44 74,16 54,32" fill="${p.ear}"/>` +
    `<polygon points="28,38 30,24 41,32" fill="${p.accent}" opacity="0.85"/>` +
    `<polygon points="72,38 70,24 59,32" fill="${p.accent}" opacity="0.85"/>` +
    // Faceted face: forehead diamond + cheek planes.
    `<polygon points="50,26 80,44 72,78 50,90 28,78 20,44" fill="${p.face}"/>` +
    `<polygon points="50,26 64,40 50,50 36,40" fill="${p.facet}"/>` +
    `<polygon points="20,44 36,40 34,72 28,78" fill="${p.facet}" opacity="0.55"/>` +
    `<polygon points="80,44 64,40 66,72 72,78" fill="${p.facet}" opacity="0.55"/>` +
    eyes +
    blush +
    `<polygon points="46,64 54,64 50,69" fill="${p.ear}"/>` +
    `<path d="M50 69 q0 4 -5 4 M50 69 q0 4 5 4" stroke="#1e1b33" stroke-width="2.2" fill="none" stroke-linecap="round"/>` +
    `<path d="M14 62 l14 2 M16 72 l13 -2 M86 62 l-14 2 M84 72 l-13 -2" stroke="${p.face}" stroke-width="2" stroke-linecap="round" opacity="0.8"/>` +
    `</svg>`
  );
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const presetUriCache = new Map<string, string>();

export function presetAvatarDataUri(preset: AvatarPreset): string {
  let uri = presetUriCache.get(preset.id);
  if (!uri) {
    uri = svgDataUri(catSvg(preset));
    presetUriCache.set(preset.id, uri);
  }
  return uri;
}

/**
 * Deterministic identicon cat for users without an avatar. The seed only
 * picks colours — it never appears in the generated image, so seeding
 * with an address does not leak the address into the DOM.
 */
export function fallbackAvatarDataUri(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  const eyes = (["closed", "open", "wink"] as const)[hash % 3];
  return svgDataUri(
    catSvg({
      bg: [`hsl(${hue} 90% 92%)`, `hsl(${hue} 85% 78%)`],
      face: `hsl(${hue} 80% 94%)`,
      facet: `hsl(${hue} 75% 80%)`,
      ear: `hsl(${hue} 75% 55%)`,
      accent: `hsl(${(hue + 150) % 360} 85% 60%)`,
      eyes,
      blush: hash % 2 === 0,
    }),
  );
}

const IPFS_GATEWAY = "https://gateway.pinata.cloud/ipfs/";

/** Turn an ipfs:// URI or bare CID into an https gateway URL. */
export function ipfsToHttps(value: string): string {
  const path = value.startsWith("ipfs://")
    ? value.slice("ipfs://".length).replace(/^ipfs\//, "")
    : value;
  return `${IPFS_GATEWAY}${path}`;
}

function looksLikeCid(value: string): boolean {
  return /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]{20,})(\/.*)?$/.test(value);
}

export type ParsedAvatar =
  | { kind: "preset"; preset: AvatarPreset }
  | { kind: "url"; url: string }
  | { kind: "none" };

export function parseAvatar(avatar?: string | null): ParsedAvatar {
  const value = (avatar ?? "").trim();
  if (!value) return { kind: "none" };
  if (value.startsWith("preset:")) {
    const preset = findPreset(value.slice("preset:".length));
    return preset ? { kind: "preset", preset } : { kind: "none" };
  }
  if (value.startsWith("https://")) return { kind: "url", url: value };
  if (value.startsWith("ipfs://") || looksLikeCid(value)) {
    return { kind: "url", url: ipfsToHttps(value) };
  }
  return { kind: "none" };
}

/**
 * Always returns a renderable <img> src for an avatar string: the preset
 * SVG, the https/ipfs photo, or the seed identicon when unset/invalid.
 */
export function avatarImageUrl(avatar: string | undefined | null, seed: string): string {
  const parsed = parseAvatar(avatar);
  if (parsed.kind === "preset") return presetAvatarDataUri(parsed.preset);
  if (parsed.kind === "url") return parsed.url;
  return fallbackAvatarDataUri(seed || "qimisyu");
}

/** Validation for a user-typed photo link, or null when acceptable. */
export function validateAvatarUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Paste an https:// or ipfs:// link, or pick a built-in avatar.";
  if (trimmed.length > 512) return "Link is too long (max 512 characters on-chain).";
  if (/\s/.test(trimmed)) return "The link cannot contain spaces.";
  if (trimmed.startsWith("https://")) {
    try {
      new URL(trimmed);
      return null;
    } catch {
      return "That does not look like a valid https:// link.";
    }
  }
  if (trimmed.startsWith("ipfs://") || looksLikeCid(trimmed)) return null;
  return "Use an https:// link or an ipfs:// link — plain http and file uploads are not stored.";
}

/* ------------------------------------------------------------------ */
/* Batched reads + module cache                                        */
/* ------------------------------------------------------------------ */

interface CacheEntry {
  profile: UserProfile;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const listeners = new Set<() => void>();
let multicallUsable: boolean | undefined;

function notify() {
  for (const listener of [...listeners]) listener();
}

function cachedProfile(key: string): UserProfile | undefined {
  const entry = cache.get(key);
  return entry && entry.expiresAt > Date.now() ? entry.profile : undefined;
}

async function readBatch(addresses: Address[]): Promise<Map<string, UserProfile>> {
  const registry = QIMISYU_CONTRACTS.profiles;
  const out = new Map<string, UserProfile>();
  if (!registry || addresses.length === 0) return out;

  if (multicallUsable !== false) {
    try {
      const results = await publicClient.multicall({
        multicallAddress: MULTICALL3,
        allowFailure: true,
        contracts: addresses.map((address) => ({
          address: registry,
          abi: qimisyuProfilesAbi,
          functionName: "getProfile" as const,
          args: [address] as const,
        })),
      });
      let successes = 0;
      results.forEach((result, i) => {
        if (result.status === "success") {
          successes++;
          const [name, avatar] = result.result as readonly [string, string];
          out.set(addresses[i].toLowerCase(), { name: name ?? "", avatar: avatar ?? "" });
        }
      });
      if (successes > 0) {
        multicallUsable = true;
        return out;
      }
      // Every call failed: multicall may be absent on this chain — fall
      // through to individual reads once, then stop trying multicall.
      multicallUsable = false;
    } catch {
      multicallUsable = false;
    }
  }

  let next = 0;
  async function worker() {
    while (next < addresses.length) {
      const address = addresses[next++];
      try {
        const [name, avatar] = await publicClient.readContract({
          address: registry,
          abi: qimisyuProfilesAbi,
          functionName: "getProfile",
          args: [address],
        });
        out.set(address.toLowerCase(), { name: name ?? "", avatar: avatar ?? "" });
      } catch {
        // Leave unset; caller caches a short-lived empty profile so the
        // UI falls back to the short address instead of hanging.
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(FALLBACK_CONCURRENCY, addresses.length) }, worker),
  );
  return out;
}

/* Micro-batching: requests made in the same tick share one batch read. */
const queued = new Map<string, { address: Address; resolvers: (() => void)[] }>();
let flushScheduled = false;

function flushQueue() {
  flushScheduled = false;
  const batch = [...queued.values()];
  queued.clear();
  if (batch.length === 0) return;
  void (async () => {
    const fetched = await readBatch(batch.map((b) => b.address));
    const now = Date.now();
    for (const { address } of batch) {
      const key = address.toLowerCase();
      const profile = fetched.get(key);
      cache.set(key, {
        profile: profile ?? EMPTY_PROFILE,
        expiresAt: now + (profile ? CACHE_TTL_MS : FAILURE_TTL_MS),
      });
    }
    notify();
    for (const { resolvers } of batch) for (const resolve of resolvers) resolve();
  })();
}

/**
 * Ensure profiles for `addresses` are in the cache (fetching the missing
 * ones in one batch). Resolves when the cache is populated; read the
 * result with `getCachedProfile` or the hooks below.
 */
export function requestProfiles(addresses: (string | undefined | null)[]): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const raw of addresses) {
    if (!isValidAddress(raw)) continue;
    const key = raw.toLowerCase();
    if (cachedProfile(key)) continue;
    let entry = queued.get(key);
    if (!entry) {
      entry = { address: raw, resolvers: [] };
      queued.set(key, entry);
    }
    waits.push(new Promise<void>((resolve) => entry!.resolvers.push(resolve)));
  }
  if (queued.size > 0 && !flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushQueue);
  }
  return Promise.all(waits).then(() => undefined);
}

export function getCachedProfile(address?: string | null): UserProfile | undefined {
  if (!isValidAddress(address)) return undefined;
  return cachedProfile(address.toLowerCase());
}

/** Drop one (or all) cached profiles and tell every hook to refetch. */
export function invalidateProfiles(address?: string) {
  if (address) cache.delete(address.toLowerCase());
  else cache.clear();
  notify();
}

/** Write a just-saved profile into the cache so the whole UI updates. */
export function setCachedProfile(address: string, profile: UserProfile) {
  cache.set(address.toLowerCase(), {
    profile,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  notify();
}

/** Force a fresh on-chain read for one address (after saving). */
export async function refreshProfile(address: string): Promise<UserProfile | undefined> {
  if (!isValidAddress(address)) return undefined;
  cache.delete(address.toLowerCase());
  await requestProfiles([address]);
  return getCachedProfile(address);
}

/** Resolve a username to its owner address (undefined = unclaimed). */
export async function resolveName(name: string): Promise<Address | undefined> {
  const registry = QIMISYU_CONTRACTS.profiles;
  if (!registry || validateUsername(name)) return undefined;
  const owner = await publicClient.readContract({
    address: registry,
    abi: qimisyuProfilesAbi,
    functionName: "resolveName",
    args: [name],
  });
  return isValidAddress(owner) ? owner : undefined;
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

function snapshotFor(keys: string[]): Map<string, UserProfile> {
  const map = new Map<string, UserProfile>();
  for (const key of keys) {
    const profile = cachedProfile(key);
    if (profile) map.set(key, profile);
  }
  return map;
}

function sameSnapshot(a: Map<string, UserProfile>, b: Map<string, UserProfile>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, profile] of a) {
    const other = b.get(key);
    if (!other || other.name !== profile.name || other.avatar !== profile.avatar) return false;
  }
  return true;
}

/**
 * Profiles for many addresses at once, keyed by lowercase address.
 * Addresses still loading (or invalid) are simply absent from the map;
 * a loaded user without a profile maps to `{ name: "", avatar: "" }`.
 */
export function useProfiles(
  addresses: (string | undefined | null)[],
): Map<string, UserProfile> {
  const keys = [
    ...new Set(
      addresses.filter(isValidAddress).map((a) => a.toLowerCase()),
    ),
  ].sort();
  const keyString = keys.join(",");
  const [map, setMap] = useState<Map<string, UserProfile>>(() => snapshotFor(keys));
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    const wanted = keyString ? keyString.split(",") : [];
    let alive = true;
    const sync = () => {
      if (!alive) return;
      const next = snapshotFor(wanted);
      if (!sameSnapshot(mapRef.current, next)) setMap(next);
      if (wanted.some((key) => !next.has(key))) {
        void requestProfiles(wanted).then(sync);
      }
    };
    sync();
    listeners.add(sync);
    return () => {
      alive = false;
      listeners.delete(sync);
    };
  }, [keyString]);

  return map;
}

/**
 * Profile for one address. `undefined` while loading (or no address);
 * `{ name: "", avatar: "" }` once loaded for a user without a profile.
 */
export function useProfile(address?: string | null): UserProfile | undefined {
  const profiles = useProfiles(address ? [address] : []);
  return address ? profiles.get(address.toLowerCase()) : undefined;
}
