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

function envAddress(value: string | undefined): Address | undefined {
  return value && /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as Address) : undefined;
}

/**
 * QIMISYU AMM — QIMISYU's own constant-product AMM (contracts/QimisyuAMM.sol)
 * with its own WQMS and clearly-labelled test stablecoins. QMS docs define
 * no official swap, so QIMISYU runs its own pools instead of routing
 * through a third-party DEX.
 *
 * Live on QMS Testnet since 2026-12-22, pools seeded at the reference
 * spot price. Env can override after a testnet reset.
 */
export const AMM_CONTRACTS = {
  amm: envAddress(process.env.NEXT_PUBLIC_QIMISYU_AMM) ?? ("0xADb55eE3FbD96c302d2D4Be1109cEBa238BC5A61" as Address),
  wqms: envAddress(process.env.NEXT_PUBLIC_QIMISYU_WQMS) ?? ("0xcf6888b9351A8e5DC865086043C25413Fdaf2143" as Address),
  tUsdc: envAddress(process.env.NEXT_PUBLIC_QIMISYU_TUSDC) ?? ("0x3243Ba4AedD15BdA54E9265CA72c786FE2e8c872" as Address),
  tUsdt: envAddress(process.env.NEXT_PUBLIC_QIMISYU_TUSDT) ?? ("0x7C7CDa0088dBDCd0bA0250e72A2229E09b9033B3" as Address),
};

export const AMM_DEPLOYED = Boolean(
  AMM_CONTRACTS.amm && AMM_CONTRACTS.wqms && AMM_CONTRACTS.tUsdc && AMM_CONTRACTS.tUsdt,
);

export type SwapTokenSymbol = "QMS" | "tUSDC" | "tUSDT";

export interface SwapToken {
  symbol: SwapTokenSymbol;
  name: string;
  decimals: number;
  /** ERC-20 address; undefined for native QMS (and until the AMM deploys). */
  address?: Address;
  /** Address used inside AMM paths (WQMS for native QMS). */
  pathAddress?: Address;
}

export const SWAP_TOKENS: Record<SwapTokenSymbol, SwapToken> = {
  QMS: {
    symbol: "QMS",
    name: "QMS (native)",
    decimals: 18,
    pathAddress: AMM_CONTRACTS.wqms,
  },
  tUSDC: {
    symbol: "tUSDC",
    name: "Qimisyu Test USDC",
    decimals: 6,
    address: AMM_CONTRACTS.tUsdc,
    pathAddress: AMM_CONTRACTS.tUsdc,
  },
  tUSDT: {
    symbol: "tUSDT",
    name: "Qimisyu Test USDT",
    decimals: 6,
    address: AMM_CONTRACTS.tUsdt,
    pathAddress: AMM_CONTRACTS.tUsdt,
  },
};

/**
 * QIMISYU's own NFT contracts, live on QMS Testnet since 2026-12-21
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
