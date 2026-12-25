/**
 * Turn wallet / RPC / contract errors into one short, friendly English
 * sentence for the UI. Raw addresses, transaction hashes, RPC URLs and
 * viem's multi-line dumps never reach the screen (Mad: no address clutter
 * in the UI) — known revert reasons from QimisyuRegistry /
 * QimisyuCollection / QimisyuMarketplace map to plain explanations, and
 * anything unrecognised collapses to the caller's fallback.
 */

const DEFAULT_FALLBACK = "Something went wrong. Please try again.";

/**
 * Revert reason (lowercase substring) -> friendly message. Order matters:
 * more specific reasons first ("not collection owner" before "not owner").
 * Strings checked against contracts/QimisyuRegistry.sol,
 * contracts/QimisyuCollection.sol and contracts/QimisyuMarketplace.sol.
 */
const REVERT_MESSAGES: readonly (readonly [string, string])[] = [
  // Registry
  ["already registered", "This collection is already registered."],
  ["collection not registered", "This collection is not registered yet."],
  ["not collection owner", "Only the collection owner can do this."],
  ["description too long", "The description is too long (max 512 characters)."],
  ["banneruri too long", "The banner link is too long (max 512 characters)."],
  ["collection is not a contract", "That collection could not be found on-chain."],
  ["collection has no owner", "That is not a QIMISYU collection."],
  ["collection owner is zero address", "That collection has no owner wallet."],
  // Collection
  ["mint is closed", "Minting is closed for this collection."],
  ["mint not started", "Mint has not started yet. Check the launch time on the collection page."],
  ["exceeds max supply", "This collection is sold out."],
  ["exceeds per-wallet limit", "That exceeds the per-wallet mint limit."],
  ["not on allowlist", "This wallet is not on the allowlist."],
  ["quantity is zero", "Choose at least 1 to mint."],
  ["nonexistent token", "That token does not exist."],
  ["nothing to withdraw", "There is nothing to withdraw yet."],
  ["royalty too high", "Royalty must be between 0% and 20%."],
  ["maxperwallet is zero", "Max per wallet must be at least 1."],
  ["maxsupply is zero", "Max supply must be at least 1."],
  ["receiver rejected", "The receiving wallet rejected the token."],
  ["approve to current owner", "That wallet already owns this token."],
  // Marketplace
  ["not listed", "This token is not listed for sale."],
  ["no active offer", "There is no active offer for this token."],
  ["not seller", "Only the seller can do this."],
  ["not token owner", "This wallet does not own that token."],
  ["seller cannot buy", "You cannot buy your own listing."],
  ["seller no longer owns token", "The seller no longer owns this token."],
  ["offer is zero", "Enter an offer amount above zero."],
  ["price is zero", "Enter a price above zero."],
  ["fee too high", "That fee is too high."],
  // Shared
  ["insufficient payment", "The payment is below the required amount."],
  ["not authorized", "This wallet is not authorized for that token."],
  ["from is not owner", "That token is not owned by this wallet."],
  ["index out of bounds", "That token could not be found."],
  ["native transfer failed", "The QMS transfer failed. Please try again."],
  ["reentrant call", "Please wait for the previous transaction to finish."],
  ["paused", "This is paused right now. Please try again later."],
  ["not owner", "Only the owner can do this."],
  ["zero address", "A required wallet address is missing."],
];

/** Collect message-ish strings from an error and its cause chain. */
function errorTexts(err: unknown): { texts: string[]; code?: number } {
  const texts: string[] = [];
  let code: number | undefined;
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current != null; depth++) {
    if (typeof current === "string") {
      texts.push(current);
      break;
    }
    if (typeof current !== "object") break;
    const obj = current as Record<string, unknown>;
    if (typeof obj.code === "number" && code === undefined) code = obj.code;
    for (const key of ["shortMessage", "reason", "details", "message"] as const) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) texts.push(value);
    }
    current = obj.cause;
  }
  return { texts, code };
}

/** Remove raw 0x… values (addresses/hashes), URLs and multi-line dumps. */
function sanitize(text: string): string {
  return text
    .split("\n")[0]
    .replace(/0x[0-9a-fA-F]{8,}/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

/**
 * Friendly one-liner for any thrown value. `fallback` is used when the
 * error is unrecognised or its message is too raw/long to show safely;
 * pass a context-specific one like "Mint failed. Please try again."
 */
export function friendlyError(err: unknown, fallback: string = DEFAULT_FALLBACK): string {
  const { texts, code } = errorTexts(err);
  const haystack = texts.join("\n").toLowerCase();

  if (
    code === 4001 ||
    /user rejected|user denied|rejected the request|denied transaction|request rejected/.test(haystack)
  ) {
    return "Transaction rejected in your wallet.";
  }
  if (/insufficient funds|exceeds the balance|insufficient balance|not enough.*balance/.test(haystack)) {
    return "Insufficient QMS balance for this transaction, including gas.";
  }
  if (/chain mismatch|wrong network|switch.*chain|unrecognized chain|chain.*not.*added/.test(haystack)) {
    return "Please switch your wallet to QMS Testnet and try again.";
  }
  if (/nonce too low|nonce too high|replacement transaction/.test(haystack)) {
    return "A previous transaction is still pending. Wait for it, then try again.";
  }

  for (const [reason, message] of REVERT_MESSAGES) {
    // Word boundaries so e.g. a failing setPaused() call mentioning
    // "paused" in the function name is not read as the "paused" revert.
    const pattern = new RegExp(`\\b${reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (pattern.test(haystack)) return message;
  }
  if (/execution reverted|transaction reverted|reverted/.test(haystack)) {
    return "The transaction was reverted on-chain.";
  }
  if (/failed to fetch|network|timeout|timed out|econn|socket|503|502|429/.test(haystack)) {
    return "Network problem — check your connection and try again.";
  }
  if (/gas required exceeds|out of gas|intrinsic gas/.test(haystack)) {
    return "Gas estimation failed. Please try again.";
  }

  // Unrecognised: only surface the original message if it already reads
  // like a short human sentence (our own thrown Errors do; viem dumps
  // don't). Otherwise the fallback, sanitized the same way.
  for (const text of texts) {
    const clean = sanitize(text);
    if (
      clean.length >= 8 &&
      clean.length <= 140 &&
      !/details:|contract call|request arguments|version:/i.test(text)
    ) {
      return clean;
    }
  }
  return sanitize(fallback) || DEFAULT_FALLBACK;
}
