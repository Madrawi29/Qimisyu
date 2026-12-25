import { createPublicClient, defineChain, http, type Address } from "viem";

/**
 * Central QIMISYU configuration.
 * QMS Testnet facts verified 2026-12-21 (docs.qms.finance + on-chain checks).
 * Contract addresses live here / in env so a testnet reset only needs a
 * config change, not a code change.
 */

export const QMS_CHAIN_ID = 19480;
export const QMS_CHAIN_ID_HEX = "0x4c18";
export const QMS_RPC_URL =
  process.env.NEXT_PUBLIC_QMS_RPC_URL ?? "https://rpc.testnet.qms.finance";
export const QMS_EXPLORER_URL = "https://testnet.qmsscan.io";
export const QMS_FAUCET_URL = "https://faucet.testnet.qms.finance";
export const QWAP_APP_URL = "https://testnet.qwap.xyz/";

/**
 * Privy App ID (public identifier, safe in the frontend — the Privy app
 * secret must NEVER be added here or anywhere client-side). Mad's app
 * is the default, same pattern as the contract addresses below, so no
 * Vercel env is needed; NEXT_PUBLIC_PRIVY_APP_ID still overrides it.
 * Dashboard setup Mad still owns: enable Email/Google/Wallet login,
 * embedded Ethereum wallets, and allowed origins
 * https://qimisyu.vercel.app + http://localhost:3000 (see PUBLISHING.md).
 */
export const PRIVY_APP_ID =
  process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() || "cmy2xnaqo00ub0glbiw9bwuu5";
export const PRIVY_ENABLED = Boolean(PRIVY_APP_ID);

export const qmsTestnet = defineChain({
  id: QMS_CHAIN_ID,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: [QMS_RPC_URL] } },
  blockExplorers: { default: { name: "QMSScan", url: QMS_EXPLORER_URL } },
  testnet: true,
});

export const publicClient = createPublicClient({
  chain: qmsTestnet,
  transport: http(QMS_RPC_URL),
});

/**
 * QWAP — the existing DEX on QMS (AMM, Uniswap V2 style).
 * Verified on-chain 2026-12-21: router.factory() and router.WQMS() match the
 * addresses below, factory had 191 pairs, getAmountsOut(1 WQMS -> USDC) ≈ 0.498.
 * WARNING: pre-reset (Testnet 1) QWAP addresses are dead. Re-verify before use
 * after any future testnet reset.
 */
export const QWAP = {
  router: "0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1" as Address,
  factory: "0x2654735749D263ae355565a448d75c7D4184646b" as Address,
  wqms: "0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34" as Address,
} as const;

export type SwapTokenSymbol = "QMS" | "USDC" | "USDT";

export interface SwapToken {
  symbol: SwapTokenSymbol;
  name: string;
  decimals: number;
  /** ERC-20 address; undefined for native QMS. */
  address?: Address;
  /** Address used inside QWAP paths (WQMS for native QMS). */
  pathAddress: Address;
}

export const SWAP_TOKENS: Record<SwapTokenSymbol, SwapToken> = {
  QMS: {
    symbol: "QMS",
    name: "QMS (native)",
    decimals: 18,
    pathAddress: QWAP.wqms,
  },
  USDC: {
    symbol: "USDC",
    name: "Test USDC",
    decimals: 6,
    address: "0xDd4D61DF875cc613E1372c78827a5F4C2741bf11",
    pathAddress: "0xDd4D61DF875cc613E1372c78827a5F4C2741bf11",
  },
  USDT: {
    symbol: "USDT",
    name: "Test USDT",
    decimals: 6,
    address: "0x5d1386fc130143f92511bc2d18124d3e414ed429",
    pathAddress: "0x5d1386fc130143f92511bc2d18124d3e414ed429",
  },
};

function envAddress(value: string | undefined): Address | undefined {
  return value && /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as Address) : undefined;
}

/**
 * QIMISYU's own contracts, live on QMS Testnet since 2026-12-21
 * (Hardhat Ignition deploy; ownership, fees, royalties and treasury
 * transferred to the project owner wallet).
 *
 * The live addresses are the defaults on purpose: they are public, and a
 * fresh clone or a Vercel preview must read the real contracts instead of
 * silently falling back to demo mode just because .env.local (git-ignored)
 * is absent. The env vars still override them after a future testnet
 * reset + redeploy.
 */
export const QIMISYU_CONTRACTS = {
  marketplace:
    envAddress(process.env.NEXT_PUBLIC_QIMISYU_MARKETPLACE) ??
    ("0x566d3b67BfFc8503E53EA849f971c08f30C2f314" as Address),
  genesisCollection:
    envAddress(process.env.NEXT_PUBLIC_QIMISYU_GENESIS_COLLECTION) ??
    ("0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e" as Address),
  /** Username + avatar registry (QimisyuProfiles), live since 2026-12-23. */
  profiles:
    envAddress(process.env.NEXT_PUBLIC_QIMISYU_PROFILES) ??
    ("0x59a6b53869041f27949edddcdff281ea1e8e82b7" as Address),
  /**
   * Collection directory (QimisyuRegistry), deployed 2026-12-25
   * (tx 0x0f53435bcaef336b94c46781fc022e12c1590b4848061e3f5c5eb85f2fb0ecee; owner is Mad's wallet from the constructor).
   * The data layer falls back to Genesis + local collections if the
   * registry is ever unreadable.
   */
  registry:
    envAddress(process.env.NEXT_PUBLIC_QIMISYU_REGISTRY) ??
    ("0xE7515114fCA1d4f3EDeB65eE07EaA06699563ECB" as Address),
};

export const NFT_CONTRACTS_DEPLOYED = Boolean(
  QIMISYU_CONTRACTS.marketplace && QIMISYU_CONTRACTS.genesisCollection,
);

export const GENESIS = {
  name: "Qimisyu Genesis",
  slug: "qimisyu-genesis",
  symbol: "QGEN",
  maxSupply: 1000,
  mintPriceQms: "0.5",
  maxPerWallet: 5,
  royaltyBps: 500,
  marketplaceFeeBps: 200,
} as const;

export function explorerAddressUrl(address: string): string {
  return `${QMS_EXPLORER_URL}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${QMS_EXPLORER_URL}/tx/${hash}`;
}

export function shortAddress(address?: string): string {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
