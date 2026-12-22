"use client";

/**
 * Header notification bell.
 *
 * Notices are derived live from on-chain activity involving the
 * connected wallet (lib/notifications.ts): NFT sold, offer received,
 * offer accepted, purchases, mints, listings, cancellations, offers,
 * transfers and profile updates. There is no push backend — the list
 * refreshes on open and polls every 60s while the app is open, which
 * the panel footer states honestly.
 *
 * Read state lives in localStorage per wallet address. Opening the
 * panel clears the badge; items that were unread at open stay
 * highlighted for that viewing so new notices are easy to spot.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { relativeTime } from "@/components/ActivityFeed";
import { UserAvatar } from "@/components/UserBadge";
import { explorerTxUrl, shortAddress } from "@/lib/config";
import {
  fetchNotifications,
  NOTIFICATION_ICON,
  type AppNotification,
} from "@/lib/notifications";
import { useProfiles } from "@/lib/profiles";
import { useWallet } from "@/lib/wallet";

const POLL_MS = 60_000;
const storageKey = (address: string) =>
  `qimisyu-notifications-read:${address.toLowerCase()}`;

function loadReadIds(address: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey(address));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

function saveReadIds(address: string, ids: Set<string>) {
  try {
    // Keep the stored set bounded; ids are newest-first in the list.
    localStorage.setItem(storageKey(address), JSON.stringify([...ids].slice(0, 300)));
  } catch {
    // Private mode / quota: badge simply resets next visit.
  }
}

function BellIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function NotificationBell() {
  const { address, connecting, connect } = useWallet();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  /** Ids that were unread when the panel was opened (stay highlighted). */
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  openRef.current = open;

  // Counterparty names/avatars (never show an address when a name exists).
  const profiles = useProfiles((items ?? []).map((n) => n.counterparty));

  const refresh = useCallback(
    async (force: boolean) => {
      if (!address) return;
      setLoading(true);
      try {
        const next = await fetchNotifications(address, force);
        setItems(next);
        setError(false);
        if (openRef.current) {
          // Panel is open: new arrivals join the highlight set and are
          // marked read so the badge stays clear while viewing.
          setReadIds((prev) => {
            const merged = new Set(prev);
            let changed = false;
            for (const n of next) {
              if (!merged.has(n.id)) {
                merged.add(n.id);
                changed = true;
              }
            }
            if (changed) {
              saveReadIds(address, merged);
              setHighlightIds((h) => {
                const nextHighlight = new Set(h);
                for (const n of next) if (!prev.has(n.id)) nextHighlight.add(n.id);
                return nextHighlight;
              });
            }
            return merged;
          });
        }
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [address],
  );

  // Load read state + notifications whenever the wallet changes, then
  // poll once a minute while the app stays open.
  useEffect(() => {
    setOpen(false);
    setItems(undefined);
    setHighlightIds(new Set());
    if (!address) {
      setReadIds(new Set());
      return;
    }
    setReadIds(loadReadIds(address));
    void refresh(false);
    const timer = setInterval(() => void refresh(true), POLL_MS);
    return () => clearInterval(timer);
  }, [address, refresh]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  const unread = useMemo(
    () => (items ?? []).filter((n) => !readIds.has(n.id)),
    [items, readIds],
  );
  const unreadCount = address ? unread.length : 0;

  function togglePanel() {
    if (!open) {
      // Capture what is new, then mark everything read (badge clears)
      // while keeping those items highlighted for this viewing.
      setHighlightIds(new Set(unread.map((n) => n.id)));
      if (address && items && items.length > 0) {
        const merged = new Set(readIds);
        for (const n of items) merged.add(n.id);
        setReadIds(merged);
        saveReadIds(address, merged);
      }
      void refresh(true);
    }
    setOpen(!open);
  }

  function markAllRead() {
    if (!address || !items) return;
    const merged = new Set(readIds);
    for (const n of items) merged.add(n.id);
    setReadIds(merged);
    saveReadIds(address, merged);
    setHighlightIds(new Set());
  }

  function detailText(notification: AppNotification): string {
    if (!notification.detail.includes("{counterparty}")) return notification.detail;
    const counterparty = notification.counterparty;
    const profile = counterparty
      ? profiles.get(counterparty.toLowerCase())
      : undefined;
    const label = profile?.name || (counterparty ? shortAddress(counterparty) : "someone");
    return notification.detail.replace("{counterparty}", label);
  }

  return (
    <div className="bell-wrap" ref={rootRef}>
      <button
        type="button"
        className="bell-btn"
        onClick={togglePanel}
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-haspopup="true"
        aria-expanded={open}
      >
        <BellIcon />
        {unreadCount > 0 && (
          <span className="bell-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-panel-head">
            <strong>Notifications</strong>
            {address && items && items.length > 0 && (
              <button type="button" className="bell-mark-read" onClick={markAllRead}>
                Mark all read
              </button>
            )}
            <button
              type="button"
              className="bell-close"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
            >
              ×
            </button>
          </div>

          {!address ? (
            <div className="bell-empty">
              <p>Connect your wallet to see notices for your NFTs — sales, offers and more.</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void connect()}
                disabled={connecting}
              >
                {connecting ? "Connecting…" : "Connect Wallet"}
              </button>
            </div>
          ) : loading && items === undefined ? (
            <p className="bell-empty muted">Loading notifications…</p>
          ) : error && items === undefined ? (
            <div className="bell-empty">
              <p className="muted">Could not load notifications from QMSScan right now.</p>
              <button type="button" className="btn" onClick={() => void refresh(true)}>
                Try again
              </button>
            </div>
          ) : !items || items.length === 0 ? (
            <p className="bell-empty muted">
              No notifications yet. Sales, offers and other successful activity for your
              wallet will show up here.
            </p>
          ) : (
            <ul className="bell-list">
              {items.map((notification) => {
                const counterpartyProfile = notification.counterparty
                  ? profiles.get(notification.counterparty.toLowerCase())
                  : undefined;
                const isNew = highlightIds.has(notification.id);
                return (
                  <li
                    key={notification.id}
                    className={isNew ? "bell-item bell-item-new" : "bell-item"}
                  >
                    <span className="bell-item-icon" aria-hidden="true">
                      {NOTIFICATION_ICON[notification.kind]}
                    </span>
                    <div className="bell-item-body">
                      <Link
                        href={notification.href}
                        className="bell-item-main"
                        onClick={() => setOpen(false)}
                      >
                        <span className="bell-item-title">
                          {notification.title}
                          {isNew && <span className="bell-new-dot" aria-label="New" />}
                        </span>
                        <span className="bell-item-detail">
                          {notification.counterparty && (
                            <UserAvatar
                              avatar={counterpartyProfile?.avatar}
                              seed={counterpartyProfile?.name || notification.counterparty}
                              size={18}
                            />
                          )}
                          <span>{detailText(notification)}</span>
                        </span>
                      </Link>
                      <span className="bell-item-meta">
                        <span title={notification.timestamp.toLocaleString()}>
                          {relativeTime(notification.timestamp)}
                        </span>
                        {notification.txHash && (
                          <a
                            href={explorerTxUrl(notification.txHash)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            QMSScan ↗
                          </a>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="bell-panel-foot">
            Notices refresh while the app is open (checked every minute) — no push
            notifications when it is closed.
          </p>
        </div>
      )}
    </div>
  );
}
