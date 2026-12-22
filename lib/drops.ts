import type { Address } from "viem";
import { GENESIS, QIMISYU_CONTRACTS } from "./config";

/**
 * Drops shown on the home page ("/" is the Drops page).
 *
 * How to add a drop later: append an entry to LIVE_DROPS or
 * UPCOMING_DROPS below. Only the fields marked optional may be left out;
 * everything else is rendered as-is, so keep copy short and honest —
 * never list a drop here before it is real.
 *
 * Example upcoming entry (not a real drop, do not uncomment as-is):
 *
 *   {
 *     id: "my-collection",
 *     name: "My Collection",
 *     description: "One or two sentences about the collection.",
 *     artwork: { hue: 190, seed: 7 },
 *     startsAt: "2027-01-15T12:00:00Z", // ISO date, shown as the mint date
 *     collectionHref: "/collection/my-collection", // optional
 *     mintHref: "/launchpad", // optional, only once minting really opens
 *   }
 *
 * For a live drop, set `collectionAddress`: mint price, minted count,
 * max supply and mint phase are then read live from that contract
 * on-chain (never typed in by hand), and floor / top offer come from
 * the marketplace stats. A live entry without a collection address
 * still renders, but its price and progress show as unavailable.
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
  /** ISO date the mint opens (upcoming) or opened (live), if known. */
  startsAt?: string;
  /** Collection contract; enables live price / progress / floor reads. */
  collectionAddress?: Address;
  /** Where the Mint button goes. Omit to hide the button. */
  mintHref?: string;
  /** Where "View collection" goes. Omit to hide the button. */
  collectionHref?: string;
}

/** Drops whose mint is open now. Genesis is the live public mint. */
export const LIVE_DROPS: Drop[] = [
  {
    id: GENESIS.slug,
    name: GENESIS.name,
    symbol: GENESIS.symbol,
    description:
      "The first QIMISYU collection: 1,000 entangled quantum cores settling into finalized QMS blocks. Public mint is open.",
    artwork: { hue: 262, seed: 1 },
    collectionAddress: QIMISYU_CONTRACTS.genesisCollection,
    mintHref: "/launchpad",
    collectionHref: `/collection/${GENESIS.slug}`,
  },
];

/**
 * Announced drops that have not opened yet. Empty on purpose: the home
 * page shows an honest "No upcoming drops yet" state until a real drop
 * is added here.
 */
export const UPCOMING_DROPS: Drop[] = [];
