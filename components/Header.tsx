"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/NotificationBell";
import { UserBadge } from "@/components/UserBadge";
import { QMS_FAUCET_URL } from "@/lib/config";
import { useWallet } from "@/lib/wallet";

const NAV = [
  { href: "/", label: "Drops", icon: "M12 3c4 5 6 8 6 11a6 6 0 1 1-12 0c0-3 2-6 6-11Z" },
  { href: "/launchpad", label: "Launchpad", icon: "M5 19c5 0 9-2 11-6l3-8-8 3c-4 2-6 6-6 11Zm0 0-2 2" },
  { href: "/launch", label: "Launch", icon: "M12 5v14M5 12h14" },
  { href: "/marketplace", label: "Marketplace", shortLabel: "Market", icon: "M4 4h16v16H4zM12 4v16M4 12h16" },
  { href: "/swap", label: "Swap", icon: "M7 7h11l-3-3M17 17H6l3 3" },
  { href: "/profile", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c1-3 4-5 7-5s6 2 7 5" },
];

/** Nested pages light up their parent section. */
function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  if (href === "/marketplace") {
    return pathname === href || pathname.startsWith("/collection/");
  }
  if (href === "/profile") {
    return pathname === href || pathname.startsWith("/user/");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header() {
  const pathname = usePathname();
  const {
    address,
    onQms,
    connecting,
    connect,
    disconnect,
    switchToQms,
    balances,
    error,
    clearError,
    hasWallet,
    privyEnabled,
  } = useWallet();

  return (
    <>
      <header className="header">
        <Link href="/" className="brand" aria-label="QIMISYU home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="brand-logo" width={38} height={38} />
          QIMISYU
        </Link>
        <nav className="nav" aria-label="Primary">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={isActive(pathname, item.href) ? "nav-link active" : "nav-link"}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          <a className="btn btn-ghost faucet-btn" href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">
            Get Test QMS
          </a>
          {/* Bell carries its own aria-label incl. unread count. */}
          <NotificationBell />
          {address ? (
            <>
              {onQms ? (
                <Link href="/profile" className="wallet-chip" aria-label="Your profile">
                  <UserBadge address={address} size={22} link={false} youLabel={false} fallbackLabel="Profile" />
                  {balances && <span className="wallet-balance">{Number(balances.qms).toFixed(3)} QMS</span>}
                </Link>
              ) : (
                <button type="button" className="btn btn-warn" onClick={() => void switchToQms()}>
                  Switch to QMS Testnet
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={disconnect}
                aria-label="Disconnect wallet"
                title="Disconnect wallet"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 3v8" />
                  <path d="M6.3 6.5a8 8 0 1 0 11.4 0" />
                </svg>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void connect()}
              disabled={connecting}
              title={hasWallet ? undefined : "No wallet detected in this browser"}
            >
              {connecting ? "Connecting…" : privyEnabled ? "Log in" : hasWallet ? "Connect Wallet" : "Install Wallet"}
            </button>
          )}
        </div>
      </header>
      {error && (
        <div className="header-error" role="alert">
          <span>{error}</span>
          <button type="button" className="header-error-close" onClick={clearError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      <nav className="bottom-nav" aria-label="Primary">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={isActive(pathname, item.href) ? "bottom-nav-link active" : "bottom-nav-link"}
            aria-current={isActive(pathname, item.href) ? "page" : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={item.icon} />
            </svg>
            <span>{"shortLabel" in item ? item.shortLabel : item.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
