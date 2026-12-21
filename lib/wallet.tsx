"use client";

/**
 * Minimal injected-wallet (EIP-1193) integration via viem.
 * Deliberately no Privy / wagmi dependency for MVP 1: fewer env failure
 * modes, works with MetaMask / Rabby / OKX on QMS Testnet.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createWalletClient,
  custom,
  formatEther,
  formatUnits,
  type Address,
  type EIP1193Provider,
  type WalletClient,
} from "viem";
import { erc20Abi } from "./abis";
import {
  QMS_CHAIN_ID,
  QMS_CHAIN_ID_HEX,
  QMS_EXPLORER_URL,
  QMS_RPC_URL,
  SWAP_TOKENS,
  publicClient,
  qmsTestnet,
} from "./config";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export interface Balances {
  qms: string;
  usdc: string;
  usdt: string;
}

interface WalletState {
  address?: Address;
  chainId?: number;
  onQms: boolean;
  connecting: boolean;
  error?: string;
  balances?: Balances;
  walletClient?: WalletClient;
  connect: () => Promise<void>;
  switchToQms: () => Promise<void>;
  refreshBalances: () => Promise<void>;
}

const WalletContext = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address | undefined>();
  const [chainId, setChainId] = useState<number | undefined>();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [balances, setBalances] = useState<Balances | undefined>();
  const addressRef = useRef<Address | undefined>(undefined);
  addressRef.current = address;

  const walletClient = useMemo<WalletClient | undefined>(() => {
    if (typeof window === "undefined" || !window.ethereum || !address) return undefined;
    return createWalletClient({
      account: address,
      chain: qmsTestnet,
      transport: custom(window.ethereum),
    });
  }, [address]);

  const refreshBalances = useCallback(async () => {
    const account = addressRef.current;
    if (!account) return;
    try {
      // tUSDC/tUSDT addresses exist only after the AMM stack deploys;
      // until then their balances read as 0 instead of throwing.
      const tokenBalance = (address?: Address) =>
        address
          ? publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [account],
            })
          : Promise.resolve(0n);
      const [qms, usdc, usdt] = await Promise.all([
        publicClient.getBalance({ address: account }),
        tokenBalance(SWAP_TOKENS.tUSDC.address),
        tokenBalance(SWAP_TOKENS.tUSDT.address),
      ]);
      setBalances({
        qms: formatEther(qms),
        usdc: formatUnits(usdc, 6),
        usdt: formatUnits(usdt, 6),
      });
    } catch {
      // RPC hiccup: keep previous balances, UI stays honest via labels.
    }
  }, []);

  const switchToQms = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: QMS_CHAIN_ID_HEX }],
      });
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: QMS_CHAIN_ID_HEX,
              chainName: "QMS Testnet",
              nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
              rpcUrls: [QMS_RPC_URL],
              blockExplorerUrls: [QMS_EXPLORER_URL],
            },
          ],
        });
      } else {
        throw err;
      }
    }
  }, []);

  const connect = useCallback(async () => {
    setError(undefined);
    if (typeof window === "undefined" || !window.ethereum) {
      setError("No EVM wallet found. Install MetaMask, Rabby or OKX Wallet, then reload.");
      return;
    }
    setConnecting(true);
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as Address[];
      const chainHex = (await window.ethereum.request({ method: "eth_chainId" })) as string;
      setAddress(accounts[0]);
      setChainId(parseInt(chainHex, 16));
      if (parseInt(chainHex, 16) !== QMS_CHAIN_ID) {
        await switchToQms().catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection failed.");
    } finally {
      setConnecting(false);
    }
  }, [switchToQms]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.ethereum) return;
    const eth = window.ethereum as EIP1193Provider & {
      on?: (event: string, handler: (...args: never[]) => void) => void;
      removeListener?: (event: string, handler: (...args: never[]) => void) => void;
    };
    // Restore an already-authorized account without prompting.
    eth
      .request({ method: "eth_accounts" })
      .then((accounts) => {
        const list = accounts as Address[];
        if (list[0]) setAddress(list[0]);
      })
      .catch(() => undefined);
    eth
      .request({ method: "eth_chainId" })
      .then((hex) => setChainId(parseInt(hex as string, 16)))
      .catch(() => undefined);

    const onAccounts = (accounts: Address[]) => setAddress(accounts[0]);
    const onChain = (hex: string) => setChainId(parseInt(hex, 16));
    eth.on?.("accountsChanged", onAccounts as never);
    eth.on?.("chainChanged", onChain as never);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts as never);
      eth.removeListener?.("chainChanged", onChain as never);
    };
  }, []);

  useEffect(() => {
    if (address) void refreshBalances();
    else setBalances(undefined);
  }, [address, chainId, refreshBalances]);

  const value: WalletState = {
    address,
    chainId,
    onQms: chainId === QMS_CHAIN_ID,
    connecting,
    error,
    balances,
    walletClient,
    connect,
    switchToQms,
    refreshBalances,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

/**
 * Estimate gas and add the 20% buffer QMS docs recommend for busy-network
 * conditions, then execute. Falls back to wallet estimation if the RPC
 * estimate fails.
 */
export async function writeWithGasBuffer<T extends Record<string, unknown>>(
  walletClient: WalletClient,
  params: T & { address: Address; abi: never; functionName: string },
): Promise<`0x${string}`> {
  let gas: bigint | undefined;
  try {
    const estimate = await publicClient.estimateContractGas({
      account: walletClient.account,
      ...params,
    } as never);
    gas = (estimate * 120n) / 100n;
  } catch {
    gas = undefined;
  }
  return walletClient.writeContract({ ...params, gas } as never);
}

/** Poll until QMS marks the block containing `blockNumber` as finalized. */
export async function waitForFinalized(
  blockNumber: bigint,
  timeoutMs = 90_000,
): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const finalized = await publicClient.getBlock({ blockTag: "finalized" });
      if (finalized.number !== null && finalized.number >= blockNumber) return true;
    } catch {
      // finalized tag may lag; keep polling until timeout.
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  return false;
}
