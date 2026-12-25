/**
 * Generic collection directory data layer.
 *
 * Sources, merged and deduped by address:
 *   1. QimisyuRegistry on-chain (once deployed + NEXT_PUBLIC_QIMISYU_REGISTRY
 *      is set) — every registered collection, with its description, banner
 *      and curated `featured` flag. Registration is not an endorsement.
 *   2. Qimisyu Genesis — always present. Until it is registered on-chain it
 *      is synthesised here as featured; once registered, the registry
 *      entry governs (source "registry") like any other collection.
 *   3. Collections this browser launched via /launch (localStorage) that
 *      are not in the registry yet — only visible in this browser, which
 *      the UI should say honestly instead of implying a global listing.
 *
 * Name/symbol/supply/price/phase always come from the collection contract
 * itself (the registry deliberately does not store them, so they cannot be
 * faked). A collection whose reads fail does not take the whole list down:
 * individual fields fall back to neutral values, and a collection with no
 * readable name (and no known fallback name) is dropped from the list
 * rather than shown with invented data. Genesis is the one exception — it
 * is always returned, falling back to the known GENESIS config values if
 * the RPC is unreachable.
 *
 * Addresses live in this data layer only; the UI shows names, not
 * addresses (collectionHref is the one place an address enters a URL).
 */
import { parseEther, type Address } from "viem";
import { qimisyuCollectionAbi, qimisyuRegistryAbi } from "./abis";
import { GENESIS, QIMISYU_CONTRACTS, publicClient } from "./config";
import { resolveIpfsUrl } from "./metadata";

/**
 * Where a CollectionInfo came from. "direct" only occurs from
 * fetchCollection() for a readable collection that is neither Genesis, in
 * the registry, nor launched in this browser (e.g. a shared
 * /collection/<address> link) — fetchCollections() never returns it.
 */
export type CollectionSource = "registry" | "genesis" | "local" | "direct";

export interface CollectionInfo {
  address: Address;
  name: string;
  symbol: string;
  /** Registry description; "" when none is known. */
  description: string;
  /** Banner image as a loadable https URL, when the registry has one. */
  bannerUrl?: string;
  featured: boolean;
  /**
   * Collection contract owner. The zero address means "could not be read"
   * (never matches a connected wallet, so owner-only UI stays hidden).
   */
  owner: Address;
  totalSupply: number;
  maxSupply: number;
  mintPriceWei: bigint;
  maxPerWallet: number;
  /** Mint phase: 0 Closed, 1 Allowlist, 2 Public. */
  phase: number;
  paused: boolean;
  /**
   * Scheduled mint start (Unix seconds) from the collection contract.
   * 0 = no schedule. Undefined = older collection contract without
   * mintStartsAt (e.g. Genesis), so scheduling is not supported there.
   */
  mintStartsAt?: number;
  /** On-chain metadata base URI; "" when unset (Genesis today). */
  baseURI: string;
  source: CollectionSource;
  /** Unix seconds: registry registration time, or local launch time. */
  registeredAt?: number;
}

export const LAUNCHED_COLLECTIONS_STORAGE_KEY = "qimisyu-launched-collections";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const REGISTRY_PAGE_SIZE = 50n;
/** Hard cap so a spam-filled registry cannot make the directory unbounded. */
const MAX_REGISTRY_COLLECTIONS = 500;
const HYDRATE_CONCURRENCY = 4;
const CACHE_TTL_MS = 60_000;

export function isGenesis(address?: string | null): boolean {
  return Boolean(
    address &&
      QIMISYU_CONTRACTS.genesisCollection &&
      address.toLowerCase() === QIMISYU_CONTRACTS.genesisCollection.toLowerCase(),
  );
}

/**
 * Route for a collection page. Genesis keeps its pretty slug; every other
 * collection is addressed by contract address (lowercase). Accepts a
 * CollectionInfo or a bare address string.
 */
export function collectionHref(info: CollectionInfo | string): string {
  const address = typeof info === "string" ? info : info.address;
  return isGenesis(address)
    ? `/collection/${GENESIS.slug}`
    : `/collection/${address.toLowerCase()}`;
}

/* ------------------------------------------------------------------ */
/* Seeds: what we know before reading the collection contract          */
/* ------------------------------------------------------------------ */

interface CollectionSeed {
  address: Address;
  source: CollectionSource;
  description: string;
  bannerURI?: string;
  featured: boolean;
  registeredAt?: number;
  /** Known-good values used only when the matching on-chain read fails. */
  fallbackName?: string;
  fallbackSymbol?: string;
  fallbackOwner?: Address;
  fallbackMaxSupply?: number;
  fallbackMintPriceWei?: bigint;
  fallbackMaxPerWallet?: number;
}

function genesisSeed(): CollectionSeed | undefined {
  const address = QIMISYU_CONTRACTS.genesisCollection;
  if (!address) return undefined;
  return {
    address,
    source: "genesis",
    description: "",
    featured: true,
    fallbackName: GENESIS.name,
    fallbackSymbol: GENESIS.symbol,
    fallbackMaxSupply: GENESIS.maxSupply,
    fallbackMintPriceWei: parseEther(GENESIS.mintPriceQms),
    fallbackMaxPerWallet: GENESIS.maxPerWallet,
  };
}

/** Attach Genesis fallbacks to a seed that turned out to be Genesis. */
function withGenesisFallbacks(seed: CollectionSeed): CollectionSeed {
  const genesis = genesisSeed();
  if (!genesis || !isGenesis(seed.address)) return seed;
  return {
    ...genesis,
    ...seed,
    fallbackName: genesis.fallbackName,
    fallbackSymbol: genesis.fallbackSymbol,
    fallbackMaxSupply: genesis.fallbackMaxSupply,
    fallbackMintPriceWei: genesis.fallbackMintPriceWei,
    fallbackMaxPerWallet: genesis.fallbackMaxPerWallet,
  };
}

export interface LocalCollection {
  address: Address;
  name?: string;
  symbol?: string;
  owner?: Address;
  /** ISO launch time recorded by /launch, when present. */
  at?: string;
}

/** Collections this browser launched, as stored by /launch. */
export function readLocalCollections(): LocalCollection[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(LAUNCHED_COLLECTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: LocalCollection[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const { name, symbol, address, owner, at } = entry as Record<string, unknown>;
      if (typeof address !== "string" || !ADDRESS_PATTERN.test(address)) continue;
      out.push({
        address: address as Address,
        name: typeof name === "string" && name.trim() ? name : undefined,
        symbol: typeof symbol === "string" && symbol.trim() ? symbol : undefined,
        owner:
          typeof owner === "string" && ADDRESS_PATTERN.test(owner)
            ? (owner as Address)
            : undefined,
        at: typeof at === "string" ? at : undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function localSeed(local: LocalCollection): CollectionSeed {
  const launchedAt = local.at ? Date.parse(local.at) : NaN;
  return {
    address: local.address,
    source: "local",
    description: "",
    featured: false,
    registeredAt: Number.isFinite(launchedAt) ? Math.floor(launchedAt / 1000) : undefined,
    fallbackName: local.name,
    fallbackSymbol: local.symbol,
    fallbackOwner: local.owner,
  };
}

interface RegistryEntry {
  collection: Address;
  registrant: Address;
  description: string;
  bannerURI: string;
  featured: boolean;
  registeredAt: bigint;
}

function registrySeed(entry: RegistryEntry): CollectionSeed {
  return withGenesisFallbacks({
    address: entry.collection,
    source: "registry",
    description: entry.description ?? "",
    bannerURI: entry.bannerURI || undefined,
    featured: entry.featured,
    registeredAt: Number(entry.registeredAt) || undefined,
  });
}

/**
 * All registry entries, paginated. Returns [] when the registry is not
 * configured (not deployed yet) or unreadable — callers fall back to
 * Genesis + local collections instead of failing the whole directory.
 */
async function fetchRegistryEntries(): Promise<RegistryEntry[]> {
  const registry = QIMISYU_CONTRACTS.registry;
  if (!registry) return [];
  try {
    const total = Number(
      await publicClient.readContract({
        address: registry,
        abi: qimisyuRegistryAbi,
        functionName: "totalCollections",
      }),
    );
    const wanted = Math.min(total, MAX_REGISTRY_COLLECTIONS);
    const entries: RegistryEntry[] = [];
    for (let offset = 0; offset < wanted; offset += Number(REGISTRY_PAGE_SIZE)) {
      try {
        const page = await publicClient.readContract({
          address: registry,
          abi: qimisyuRegistryAbi,
          functionName: "getCollections",
          args: [BigInt(offset), REGISTRY_PAGE_SIZE],
        });
        if (page.length === 0) break;
        entries.push(...(page as readonly RegistryEntry[]));
      } catch {
        break; // keep the pages already read; a later refresh can retry
      }
    }
    return entries.filter(
      (entry) => entry.collection && entry.collection.toLowerCase() !== ZERO_ADDRESS,
    );
  } catch {
    return [];
  }
}

/** Single registry entry, or undefined when unregistered/unconfigured. */
async function fetchRegistryEntry(address: Address): Promise<RegistryEntry | undefined> {
  const registry = QIMISYU_CONTRACTS.registry;
  if (!registry) return undefined;
  try {
    const entry = (await publicClient.readContract({
      address: registry,
      abi: qimisyuRegistryAbi,
      functionName: "getCollection",
      args: [address],
    })) as RegistryEntry;
    return entry.collection && entry.collection.toLowerCase() !== ZERO_ADDRESS
      ? entry
      : undefined;
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Hydration: read the collection contract itself                      */
/* ------------------------------------------------------------------ */

function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}

/**
 * Read one collection's on-chain state. Returns undefined when the
 * contract has no readable name and no fallback name is known — such an
 * entry is dropped rather than displayed with invented data. Every other
 * field tolerates failure individually with a neutral fallback.
 */
async function hydrateCollection(seed: CollectionSeed): Promise<CollectionInfo | undefined> {
  const { address } = seed;
  const read = <T extends "name" | "symbol" | "owner" | "totalSupply" | "maxSupply" | "mintPrice" | "maxPerWallet" | "phase" | "paused" | "mintStartsAt" | "baseURI">(
    functionName: T,
  ) =>
    publicClient.readContract({ address, abi: qimisyuCollectionAbi, functionName });

  const [name, symbol, owner, totalSupply, maxSupply, mintPrice, maxPerWallet, phase, paused, mintStartsAt, baseURI] =
    await Promise.allSettled([
      read("name"),
      read("symbol"),
      read("owner"),
      read("totalSupply"),
      read("maxSupply"),
      read("mintPrice"),
      read("maxPerWallet"),
      read("phase"),
      read("paused"),
      read("mintStartsAt"),
      read("baseURI"),
    ]);

  const resolvedName = settled(name, "").trim() || seed.fallbackName;
  if (!resolvedName) return undefined;

  const bannerUrl = seed.bannerURI ? resolveIpfsUrl(seed.bannerURI) : "";
  return {
    address,
    name: resolvedName,
    symbol: settled(symbol, "").trim() || seed.fallbackSymbol || "",
    description: seed.description,
    bannerUrl: bannerUrl || undefined,
    featured: seed.featured,
    owner: settled(owner, seed.fallbackOwner ?? ZERO_ADDRESS),
    totalSupply: Number(settled(totalSupply, 0n)),
    maxSupply: Number(settled(maxSupply, BigInt(seed.fallbackMaxSupply ?? 0))),
    mintPriceWei: settled(mintPrice, seed.fallbackMintPriceWei ?? 0n),
    maxPerWallet: Number(settled(maxPerWallet, BigInt(seed.fallbackMaxPerWallet ?? 0))),
    phase: Number(settled(phase, 0)),
    paused: settled(paused, false),
    mintStartsAt:
      mintStartsAt.status === "fulfilled" ? Number(mintStartsAt.value) : undefined,
    baseURI: settled(baseURI, ""),
    source: seed.source,
    registeredAt: seed.registeredAt,
  };
}

async function hydrateAll(seeds: CollectionSeed[]): Promise<CollectionInfo[]> {
  const out: (CollectionInfo | undefined)[] = new Array(seeds.length);
  let next = 0;
  async function worker() {
    while (next < seeds.length) {
      const index = next++;
      out[index] = await hydrateCollection(seeds[index]).catch(() => undefined);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(HYDRATE_CONCURRENCY, seeds.length) }, worker),
  );
  return out.filter((info): info is CollectionInfo => Boolean(info));
}

/** Featured first (Genesis ahead of other featured), then oldest first. */
function sortCollections(collections: CollectionInfo[]): CollectionInfo[] {
  return [...collections].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const aGenesis = isGenesis(a.address);
    const bGenesis = isGenesis(b.address);
    if (aGenesis !== bGenesis) return aGenesis ? -1 : 1;
    const aAt = a.registeredAt ?? Number.MAX_SAFE_INTEGER;
    const bAt = b.registeredAt ?? Number.MAX_SAFE_INTEGER;
    if (aAt !== bAt) return aAt - bAt;
    return a.name.localeCompare(b.name);
  });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

let cache: { promise: Promise<CollectionInfo[]>; expiresAt: number } | null = null;

async function loadCollections(): Promise<CollectionInfo[]> {
  const seeds = new Map<string, CollectionSeed>();

  for (const entry of await fetchRegistryEntries()) {
    seeds.set(entry.collection.toLowerCase(), registrySeed(entry));
  }

  const genesis = genesisSeed();
  if (genesis && !seeds.has(genesis.address.toLowerCase())) {
    seeds.set(genesis.address.toLowerCase(), genesis);
  }

  for (const local of readLocalCollections()) {
    const key = local.address.toLowerCase();
    if (!seeds.has(key)) seeds.set(key, withGenesisFallbacks(localSeed(local)));
  }

  return sortCollections(await hydrateAll([...seeds.values()]));
}

/**
 * The full directory: registry collections (when the registry is live),
 * always Genesis, plus this browser's launched collections — deduped by
 * address, featured first. Cached module-wide for 60s; concurrent callers
 * share one load. Never throws: on total RPC failure it still returns
 * Genesis with its known config values.
 */
export function fetchCollections(options?: { force?: boolean }): Promise<CollectionInfo[]> {
  if (!options?.force && cache && cache.expiresAt > Date.now()) {
    return cache.promise;
  }
  const promise = loadCollections().catch(() => {
    // loadCollections is built not to throw; if it ever does, keep the
    // directory honest-but-alive with Genesis alone and drop the cache
    // so the next call retries instead of pinning the failure.
    cache = null;
    const genesis = genesisSeed();
    return genesis
      ? hydrateCollection(genesis).then((info) => (info ? [info] : []))
      : Promise.resolve([]);
  });
  cache = { promise, expiresAt: Date.now() + CACHE_TTL_MS };
  return promise;
}

/** Bypass the cache and reload the directory (e.g. after Launch/register). */
export function refreshCollections(): Promise<CollectionInfo[]> {
  return fetchCollections({ force: true });
}

/**
 * One collection by address, for /collection/<address> pages. Resolves
 * Genesis, registry and local metadata when known; a readable collection
 * known to none of them still resolves with source "direct". Returns
 * undefined for a malformed address or a contract with no readable name.
 * Reuses the directory cache when it is fresh.
 */
export async function fetchCollection(
  address: string,
): Promise<CollectionInfo | undefined> {
  if (!address || !ADDRESS_PATTERN.test(address)) return undefined;
  const target = address as Address;
  const key = target.toLowerCase();

  if (cache && cache.expiresAt > Date.now()) {
    const cached = (await cache.promise.catch(() => [])).find(
      (info) => info.address.toLowerCase() === key,
    );
    if (cached) return cached;
  }

  const entry = await fetchRegistryEntry(target);
  if (entry) return hydrateCollection(registrySeed(entry));

  if (isGenesis(target)) {
    const genesis = genesisSeed();
    return genesis ? hydrateCollection(genesis) : undefined;
  }

  const local = readLocalCollections().find(
    (candidate) => candidate.address.toLowerCase() === key,
  );
  if (local) return hydrateCollection(withGenesisFallbacks(localSeed(local)));

  return hydrateCollection({
    address: target,
    source: "direct",
    description: "",
    featured: false,
  });
}
