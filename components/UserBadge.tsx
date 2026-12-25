"use client";

/**
 * Avatar + name for a wallet address, resolved from the on-chain
 * QimisyuProfiles registry.
 *
 * Mad's display rule: addresses are never shown. A user who set a name
 * is shown by name (linking to /user/<name>); without a name they read
 * "Collector" (or `fallbackLabel`, e.g. "Profile" in the header chip).
 * The connected wallet without a name reads "You" unless disabled with
 * `youLabel={false}`.
 */
import Link from "next/link";
import { useState } from "react";
import {
  avatarImageUrl,
  fallbackAvatarDataUri,
  useProfile,
  type UserProfile,
} from "@/lib/profiles";
import { useWallet } from "@/lib/wallet";

/** Round avatar image for a profile/avatar string, with identicon fallback. */
export function UserAvatar({
  avatar,
  seed,
  size = 28,
  alt = "",
}: {
  /** Raw on-chain avatar string (preset:/https/ipfs), if any. */
  avatar?: string | null;
  /** Seed for the identicon fallback (name or address; never rendered). */
  seed: string;
  size?: number;
  alt?: string;
}) {
  const src = avatarImageUrl(avatar, seed);
  const [failedSrc, setFailedSrc] = useState<string>();
  const shown = failedSrc === src ? fallbackAvatarDataUri(seed || "qimisyu") : src;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={shown}
      alt={alt}
      width={size}
      height={size}
      className="user-avatar"
      style={{ width: size, height: size }}
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  );
}

export function UserBadge({
  address,
  profile: profileOverride,
  size = 24,
  showAvatar = true,
  link = true,
  label,
  youLabel = true,
  fallbackLabel = "Collector",
  className,
}: {
  address?: string | null;
  /** Skip the registry lookup when the caller already has the profile. */
  profile?: UserProfile;
  size?: number;
  showAvatar?: boolean;
  /** Link to /user/<name> when the user has a name. */
  link?: boolean;
  /** Force the text label (avatar still resolves from the profile). */
  label?: string;
  /** Show "You" for the connected wallet when it has no name yet. */
  youLabel?: boolean;
  /** Label for a user without a profile name (never an address). */
  fallbackLabel?: string;
  className?: string;
}) {
  const { address: connected } = useWallet();
  const resolved = useProfile(profileOverride ? undefined : address);
  const profile = profileOverride ?? resolved;

  if (!address) return <span className="muted">—</span>;

  const isSelf = Boolean(connected && connected.toLowerCase() === address.toLowerCase());
  const name = profile?.name ?? "";
  // While the registry read is in flight, show a neutral placeholder
  // instead of flashing a fallback for a user who may have a name.
  const loading = profile === undefined && label === undefined;
  const text =
    label ??
    (name || (isSelf && youLabel ? "You" : fallbackLabel));

  const body = (
    <>
      {showAvatar && (
        <UserAvatar avatar={profile?.avatar} seed={name || address} size={size} />
      )}
      <span className="user-badge-name">{loading ? "…" : text}</span>
    </>
  );

  const classes = `user-badge${className ? ` ${className}` : ""}`;
  if (link && name) {
    return (
      <Link href={`/user/${encodeURIComponent(name)}`} className={classes}>
        {body}
      </Link>
    );
  }
  return <span className={classes}>{body}</span>;
}
