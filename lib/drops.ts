import type { CollectionInfo } from "./collections";

/**
 * Drops in the app ("/drops"; "/" is the public landing page).
 *
 * Both sections are derived from lib/collections.ts `fetchCollections()`
 * and the collection contract itself — nothing is curated by hand:
 *
 * - Live: public phase, not paused, supply left, and the scheduled
 *   mint start (`mintStartsAt`, when set) has been reached.
 * - Upcoming: public phase, not paused, supply left, and
 *   `mintStartsAt` is still in the future. The contract rejects mint
 *   before that time, so an upcoming drop becomes live automatically
 *   when chain time reaches the schedule; the creator does not need
 *   to come back and open anything.
 *
 * A creator schedules a drop in Launch (or later in the Launch
 * dashboard) by setting the date/time; registering the collection
 * makes it visible to everyone. Closed, allowlist-only, paused and
 * sold-out collections are in neither section.
 */

function hasSupplyLeft(collection: CollectionInfo): boolean {
  return collection.maxSupply > 0 && collection.totalSupply < collection.maxSupply;
}

function isPublicAndUnpaused(collection: CollectionInfo): boolean {
  return collection.phase === 2 && !collection.paused && hasSupplyLeft(collection);
}

/** Scheduled start in Unix seconds, or 0 when there is no schedule. */
export function mintStartsAt(collection: CollectionInfo): number {
  return collection.mintStartsAt ?? 0;
}

export function isLiveDrop(
  collection: CollectionInfo,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  return isPublicAndUnpaused(collection) && mintStartsAt(collection) <= nowSeconds;
}

export function isUpcomingDrop(
  collection: CollectionInfo,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  return isPublicAndUnpaused(collection) && mintStartsAt(collection) > nowSeconds;
}

/** Soonest first, so the next launch is always at the top. */
export function sortUpcomingDrops(collections: CollectionInfo[]): CollectionInfo[] {
  return [...collections].sort((a, b) => mintStartsAt(a) - mintStartsAt(b));
}

/** "25 Dec 2026, 20:00" in the viewer's own timezone. */
export function formatMintStart(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Short human countdown: "in 3d 4h", "in 2h 15m", "in 12m", "starting…". */
export function formatCountdown(
  unixSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const diff = unixSeconds - nowSeconds;
  if (diff <= 0) return "starting…";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const minutes = Math.floor((diff % 3_600) / 60);
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${minutes}m`;
  if (minutes > 0) return `in ${minutes}m`;
  return "in under a minute";
}

/**
 * Value for an <input type="datetime-local"> from Unix seconds, in the
 * viewer's local timezone (the input has no timezone of its own).
 */
export function toDateTimeLocalValue(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}
