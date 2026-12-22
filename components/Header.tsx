"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/NotificationBell";
import { UserBadge } from "@/components/UserBadge";
import { NFT_CONTRACTS_DEPLOYED, QMS_FAUCET_URL } from "@/lib/config";
import { useWallet } from "@/lib/wallet";

const NAV = [
  { href: "/", label: "Drops" },
  { href: "/launchpad", label: "Launchpad" },
  { href: "/launch", label: "Launch" },
  { href: "/marketplace", label: "Marketplace", shortLabel: "Market" },
  { href: "/swap", label: "Swap" },
  { href: "/profile", label: "Profile" },
];

export function Header() {
  const pathname = usePathname();
  const { address, onQms, connecting, connect, switchToQms, balances } = useWallet();

  return (
    <>
      <div className="topbar">
        <span>
          QMS Testnet · test tokens have no value
          {!NFT_CONTRACTS_DEPLOYED && " · NFT data is a labelled demo until contracts are deployed"}
          {" · swap & balances are live via QWAP"}
        </span>
      </div>
      <header className="header">
        <Link href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="brand-logo" width={38} height={38} />
          QIMISYU
        </Link>
        <nav className="nav">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={pathname === item.href ? "nav-link active" : "nav-link"}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          <a className="btn btn-ghost faucet-btn" href={QMS_FAUCET_URL} target="_blank" rel="noreferrer">
            <span className="faucet-full">Get Test QMS</span>
            <span className="faucet-short">Faucet</span>
          </a>
          <NotificationBell />
          {address ? (
            onQms ? (
              <Link href="/profile" className="wallet-chip" aria-label="Your profile">
                <UserBadge address={address} size={22} link={false} youLabel={false} />
                {balances && <span className="wallet-balance">{Number(balances.qms).toFixed(3)} QMS</span>}
              </Link>
            ) : (
              <button className="btn btn-warn" onClick={() => void switchToQms()}>
                Switch to QMS Testnet
              </button>
            )
          ) : (
            <button className="btn btn-primary" onClick={() => void connect()} disabled={connecting}>
              {connecting ? "Connecting…" : "Connect Wallet"}
            </button>
          )}
        </div>
      </header>
      <nav className="bottom-nav" aria-label="Primary">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={pathname === item.href ? "bottom-nav-link active" : "bottom-nav-link"}
          >
            {"shortLabel" in item ? item.shortLabel : item.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
