import type { Address } from "viem";
import type { CollectionInfo } from "./collections";

/**
 * Drops on the home page ("/" is the Drops page).
 *
 * Live drops are NOT curated here: they are derived from
 * lib/collections.ts `fetchCollections()` — every collection whose mint
 * is public, unpaused and not sold out (Genesis, registry collections
 * and this browser's launched collections alike). Hardcoding Genesis
 * here would keep showing it as "live" even if its mint closed, and
 * would hide user collections, so there is deliberately no LIVE_DROPS
 * list anymore.
 *
 * Upcoming drops have no on-chain source yet (a collection contract has
 * no scheduled-open time), so they stay an honest, manually curated
 * list. Only add a real, announced drop; never invent one.
 *
 * Example upcoming entry (not a real drop, do not uncomment as-is):
 *
 *   {
 *     id: "my-collection",
 *     name: "My Collection",
 *     symbol: "MYC",
 *     description: "One or two sentences about the collection.",
 *     artwork: { hue: 190, seed: 7 },
 *     startsAt: "2027-01-15T12:00:00Z", // ISO date, shown as the mint date
 *     collectionHref: "/collection/0x…", // optional
 *     mintHref: "/launchpad", // optional, only once minting really opens
 *   }
 */
export interface Drop {
  /** Stable unique id, e.g. the collection slug. */
  id: string;
  name: string;
  /** Optional ticker shown next to the name, e.g. "QGEN". */
  symbol?: string;
  description: string;
  /** Generated artwork: hue 0-359 plus a seed token id for the pattern. */
  artwork: { hue: number; seed: number };
  /** ISO date the mint opens (upcoming), if known. */
  startsAt?: string;
  /** Collection contract, when the drop already has one. */
  collectionAddress?: Address;
  /** Where the Mint button goes. Omit to hide the button. */
  mintHref?: string;
  /** Where "View collection" goes. Omit to hide the button. */
  collectionHref?: string;
}

/**
 * A collection is a live drop when anyone can mint right now: public
 * phase, not paused, supply left. Allowlist-only, closed, paused and
 * sold-out collections are not live drops (the Launchpad lists those
 * with honest status labels instead).
 */
export function isLiveDrop(collection: CollectionInfo): boolean {
  return (
    collection.phase === 2 &&
    !collection.paused &&
    collection.maxSupply > 0 &&
    collection.totalSupply < collection.maxSupply
  );
}

/**
 * Announced drops that have not opened yet. Empty on purpose: the home
 * page shows an honest "No upcoming drops yet" state until a real drop
 * is added here.
 */
export const UPCOMING_DROPS: Drop[] = [];
