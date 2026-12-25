"use client";

/**
 * App shell vs public landing page.
 *
 * "/" is the landing page: it renders bare (its own header/footer in
 * app/page.tsx), readable immediately, with no wallet provider and no
 * Turnstile gate. Every other route is the app: wallet provider,
 * security gate, header, bottom nav and footer as before.
 */
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { SecurityGate } from "@/components/SecurityGate";
import { WalletProvider } from "@/lib/wallet";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return (
    <WalletProvider>
      <SecurityGate>
        <Header />
        <main className="main">{children}</main>
        <footer className="footer">QIMISYU · QMS Testnet</footer>
      </SecurityGate>
    </WalletProvider>
  );
}
