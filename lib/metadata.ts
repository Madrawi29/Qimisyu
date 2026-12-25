/**
 * Off-chain NFT metadata (OpenSea-style JSON) for user collections.
 *
 * A collection's on-chain baseURI points at a folder of per-token files —
 * tokenURI(id) is `{baseURI}{id}.json`, ids start at 1 — typically
 * `ipfs://<CID>/` with `attributes` in each file. Genesis has no baseURI
 * on-chain yet (its art/traits come from lib/demo.ts), so an empty baseURI
 * here honestly resolves to "no metadata", never invented data.
 *
 * Everything in this module is failure-tolerant: fetchers return
 * `undefined` instead of throwing, so the UI can fall back to a plain
 * placeholder tile. Results are cached module-wide (successes longer than
 * failures) and concurrent requests for the same token share one fetch.
 */

/**
 * Public IPFS gateways, fastest/most reliable first. ipfs.io rate-limits
 * (HTTP 429) under collection grids, so Pinata's public gateway leads and
 * the others are fallbacks for image loading.
 */
export const IPFS_GATEWAYS = [
  "https://gateway.pinata.cloud/ipfs/",
  "https://dweb.link/ipfs/",
  "https://ipfs.io/ipfs/",
] as const;
export const IPFS_GATEWAY = IPFS_GATEWAYS[0];

/** Alternate gateway URLs for an ipfs gateway URL, for <img> onError retry. */
export function ipfsGatewayFallbacks(url: string): string[] {
  for (const gateway of IPFS_GATEWAYS) {
    if (url.startsWith(gateway)) {
      const path = url.slice(gateway.length);
      return IPFS_GATEWAYS.filter((g) => g !== gateway).map((g) => `${g}${path}`);
    }
  }
  return [];
}

const FETCH_TIMEOUT_MS = 8_000;
const PROBE_TIMEOUT_MS = 12_000; // a cold gateway can be slow on first hit
const SUCCESS_TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS = 30_000;
const BATCH_CONCURRENCY = 6;

export interface NftAttribute {
  trait_type: string;
  value: string | number;
}

export interface NftMetadata {
  name?: string;
  description?: string;
  /** Raw `image` value from the JSON (often an ipfs:// URI). */
  image?: string;
  /** `image` resolved to an https URL the browser can load. */
  imageUrl?: string;
  attributes: NftAttribute[];
}

/** Same bare-CID shape lib/profiles.ts accepts for avatar strings. */
function looksLikeCid(value: string): boolean {
  return /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]{20,})(\/.*)?$/.test(value);
}

/**
 * Resolve a stored URI to a browser-loadable URL:
 *   ipfs://<CID>/path      -> https://ipfs.io/ipfs/<CID>/path
 *   ipfs://ipfs/<CID>/path -> same (redundant prefix stripped)
 *   <CID>/path (bare)      -> gateway URL, like profile avatars
 *   http(s)://… / data:…   -> returned as-is
 * Anything else is returned trimmed and unchanged; empty stays "".
 */
export function resolveIpfsUrl(uri?: string | null): string {
  const value = (uri ?? "").trim();
  if (!value) return "";
  if (value.startsWith("ipfs://")) {
    const path = value.slice("ipfs://".length).replace(/^ipfs\//, "");
    return path ? `${IPFS_GATEWAY}${path}` : "";
  }
  if (/^(https?|data):/i.test(value)) return value;
  if (looksLikeCid(value)) return `${IPFS_GATEWAY}${value}`;
  return value;
}

/* ------------------------------------------------------------------ */
/* Validation (Launch form)                                            */
/* ------------------------------------------------------------------ */

export interface BaseUriValidation {
  ok: boolean;
  /** Human-readable problem when `ok` is false. */
  error?: string;
  /**
   * Cleaned URI to store on-chain when `ok`: trimmed, redundant
   * `ipfs://ipfs/` collapsed, trailing slash guaranteed.
   */
  normalized?: string;
}

/**
 * Shape-check a metadata base URI a creator pastes into Launch. Accepts
 * only ipfs:// or https:// folder URIs (plain http is rejected, matching
 * profile-avatar validation); a missing trailing slash is added and
 * reported via `normalized` rather than treated as an error. This checks
 * shape only — use probeMetadata() to check the files actually load.
 */
export function validateMetadataBaseUri(uri: string): BaseUriValidation {
  const value = (uri ?? "").trim();
  if (!value) {
    return { ok: false, error: "Enter a metadata base URI, e.g. ipfs://<CID>/" };
  }
  if (/\s/.test(value)) {
    return { ok: false, error: "The URI cannot contain spaces." };
  }
  if (/replace/i.test(value) || /[<>]/.test(value)) {
    return {
      ok: false,
      error: "That still contains a placeholder — paste your real CID or folder URL.",
    };
  }
  if (/\.json$/i.test(value)) {
    return {
      ok: false,
      error:
        "That points to a single .json file. Enter the folder URI ending with / so token files like 1.json can be found.",
    };
  }

  if (value.startsWith("ipfs://")) {
    const path = value.slice("ipfs://".length).replace(/^ipfs\//, "");
    const cid = path.split("/")[0] ?? "";
    if (!cid) {
      return { ok: false, error: "Enter a metadata base URI, e.g. ipfs://<CID>/" };
    }
    if (!looksLikeCid(cid) && !/^[a-zA-Z0-9]{32,}$/.test(cid)) {
      return {
        ok: false,
        error: "That does not look like an IPFS CID. Expected ipfs://<CID>/ with the folder CID.",
      };
    }
    const normalized = `ipfs://${path.endsWith("/") ? path : `${path}/`}`;
    return { ok: true, normalized };
  }

  if (value.startsWith("https://")) {
    try {
      const url = new URL(value);
      if (!url.hostname.includes(".")) throw new Error("no host");
    } catch {
      return { ok: false, error: "That does not look like a valid https:// link." };
    }
    return { ok: true, normalized: value.endsWith("/") ? value : `${value}/` };
  }

  if (value.startsWith("http://")) {
    return { ok: false, error: "Use ipfs:// or https:// — plain http is not accepted." };
  }
  return { ok: false, error: "Use an ipfs://<CID>/ or https:// folder URI." };
}

/* ------------------------------------------------------------------ */
/* Fetching                                                            */
/* ------------------------------------------------------------------ */

interface CacheEntry {
  value: NftMetadata | undefined;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<NftMetadata | undefined>>();

/** Drop cached metadata (e.g. after a creator updates their baseURI). */
export function clearMetadataCache(): void {
  cache.clear();
}

function parseMetadata(raw: unknown): NftMetadata | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const text = (v: unknown): string | undefined =>
    typeof v === "string" && v.trim() ? v : undefined;

  const attributes: NftAttribute[] = [];
  if (Array.isArray(obj.attributes)) {
    for (const entry of obj.attributes) {
      if (!entry || typeof entry !== "object") continue;
      const { trait_type, value } = entry as Record<string, unknown>;
      if (typeof trait_type !== "string" || !trait_type.trim()) continue;
      if (typeof value === "string" || typeof value === "number") {
        attributes.push({ trait_type, value });
      } else if (typeof value === "boolean") {
        attributes.push({ trait_type, value: String(value) });
      }
    }
  }

  const image = text(obj.image);
  return {
    name: text(obj.name),
    description: text(obj.description),
    image,
    imageUrl: image ? resolveIpfsUrl(image) || undefined : undefined,
    attributes,
  };
}

interface FetchOutcome {
  metadata?: NftMetadata;
  /** Short diagnostic for probeMetadata; never shown raw addresses/hashes. */
  error?: string;
}

async function fetchMetadataJson(url: string, timeoutMs: number): Promise<FetchOutcome> {
  if (typeof fetch !== "function") return { error: "Fetching is unavailable here." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { error: `The metadata file returned HTTP ${res.status}.` };
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      return { error: "The metadata file is not valid JSON." };
    }
    const metadata = parseMetadata(raw);
    if (!metadata) return { error: "The metadata file is not a JSON object." };
    return { metadata };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return {
      error: aborted
        ? "Timed out loading metadata — the IPFS gateway may still be warming up. Try again."
        : "Could not reach the metadata file. Check the URI and your connection.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function tokenMetadataUrl(baseURI: string, tokenId: number | bigint): string {
  const base = baseURI.trim();
  const folder = base.endsWith("/") ? base : `${base}/`;
  return `${resolveIpfsUrl(folder)}${tokenId.toString()}.json`;
}

export interface FetchMetadataOptions {
  /** Per-request timeout; defaults to 8s. */
  timeoutMs?: number;
  /** Bypass the cache (still stores the fresh result). */
  fresh?: boolean;
}

/**
 * Metadata for one token: GET `{baseURI}{tokenId}.json` through the IPFS
 * gateway when needed. Returns `undefined` on any failure — empty baseURI
 * (Genesis today), HTTP error, timeout, malformed JSON — never throws.
 */
export async function fetchTokenMetadata(
  baseURI: string,
  tokenId: number | bigint,
  options?: FetchMetadataOptions,
): Promise<NftMetadata | undefined> {
  if (!baseURI?.trim()) return undefined;
  const key = `${baseURI.trim()}|${tokenId.toString()}`;

  if (!options?.fresh) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value;
    const pending = inFlight.get(key);
    if (pending) return pending;
  }

  const request = (async () => {
    const { metadata } = await fetchMetadataJson(
      tokenMetadataUrl(baseURI, tokenId),
      options?.timeoutMs ?? FETCH_TIMEOUT_MS,
    );
    cache.set(key, {
      value: metadata,
      expiresAt: Date.now() + (metadata ? SUCCESS_TTL_MS : FAILURE_TTL_MS),
    });
    return metadata;
  })();

  inFlight.set(key, request);
  try {
    return await request;
  } finally {
    if (inFlight.get(key) === request) inFlight.delete(key);
  }
}

/**
 * Metadata for many tokens of one collection, concurrency-capped.
 * Returns a Map keyed by token id containing only the tokens whose
 * metadata loaded — missing keys mean "no metadata", not an error.
 */
export async function fetchCollectionMetadata(
  baseURI: string,
  tokenIds: readonly (number | bigint)[],
): Promise<Map<number, NftMetadata>> {
  const out = new Map<number, NftMetadata>();
  if (!baseURI?.trim() || tokenIds.length === 0) return out;

  const unique = [...new Set(tokenIds.map((id) => Number(id)))].filter(
    (id) => Number.isInteger(id) && id >= 0,
  );
  let next = 0;
  async function worker() {
    while (next < unique.length) {
      const tokenId = unique[next++];
      const metadata = await fetchTokenMetadata(baseURI, tokenId);
      if (metadata) out.set(tokenId, metadata);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(BATCH_CONCURRENCY, unique.length) }, worker),
  );
  return out;
}

export interface MetadataProbe {
  ok: boolean;
  /** The loaded 1.json, when it could be read (even if `ok` is false). */
  sample?: NftMetadata;
  /** Why the probe failed, ready to show in the Launch form. */
  error?: string;
}

/**
 * Launch preview check: validate the base URI, then actually load
 * `1.json` (ids start at 1) fresh — bypassing the failure cache so fixing
 * an upload and re-checking works immediately — and require an image.
 */
export async function probeMetadata(baseUri: string): Promise<MetadataProbe> {
  const validation = validateMetadataBaseUri(baseUri);
  if (!validation.ok || !validation.normalized) {
    return { ok: false, error: validation.error ?? "Invalid metadata base URI." };
  }
  const { metadata, error } = await fetchMetadataJson(
    tokenMetadataUrl(validation.normalized, 1),
    PROBE_TIMEOUT_MS,
  );
  if (!metadata) {
    return {
      ok: false,
      error:
        error ??
        "Could not load 1.json from that URI. Check the folder contains 1.json, 2.json, …",
    };
  }
  if (!metadata.imageUrl) {
    return {
      ok: false,
      sample: metadata,
      error: "1.json loaded but has no image field. Each token file needs an \"image\" URI.",
    };
  }
  return { ok: true, sample: metadata };
}
