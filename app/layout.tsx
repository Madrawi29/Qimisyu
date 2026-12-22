import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { SecurityGate } from "@/components/SecurityGate";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://qimisyu.vercel.app"),
  title: "QIMISYU — The quantum-ready NFT marketplace on QMS",
  description:
    "Launch, mint, buy and sell NFTs on QMS Testnet, with token swap powered by QWAP. Quantum-ready: post-quantum consensus and finality, honest about what is live today.",
  openGraph: {
    title: "QIMISYU — The quantum-ready NFT marketplace on QMS",
    description:
      "Launch, mint, buy and sell NFTs on QMS Testnet, with token swap powered by QWAP.",
    url: "https://qimisyu.vercel.app",
    siteName: "QIMISYU",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "QIMISYU — The quantum-ready NFT marketplace on QMS",
    description:
      "Launch, mint, buy and sell NFTs on QMS Testnet, with token swap powered by QWAP.",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>
          <SecurityGate>
          <Header />
          <main className="main">{children}</main>
          <footer className="footer">
            QIMISYU on QMS Testnet · The quantum-ready NFT marketplace on QMS.
            <br />
            QMS consensus and finality are post-quantum; wallet accounts still use standard
            Ethereum signatures today, so we never claim your wallet is quantum-proof yet.
            <br />
            Testnet only — test QMS, USDC and USDT have no monetary value. Swap powered by{" "}
            <a href="https://testnet.qwap.xyz/" target="_blank" rel="noreferrer">
              QWAP
            </a>
            .
          </footer>
          </SecurityGate>
        </WalletProvider>
      </body>
    </html>
  );
}
