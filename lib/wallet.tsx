"use client";

/**
 * Wallet abstraction every page uses. Two backends, one interface:
 * - Privy (when NEXT_PUBLIC_PRIVY_APP_ID is set): email/Google login,
 *   embedded wallet for users without one, external wallets
 *   (MetaMask/Rabby/Coinbase/WalletConnect) via the Privy modal.
 *   The SDK is dynamic-imported only in that case (lib/privy-bridge).
 * - Injected EIP-1193 fallback (no App ID): MetaMask / Rabby / OKX,
 *   exactly the pre-Privy behavior, so a missing env never locks users out.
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
import dynamic from "next/dynamic";
import { erc20Abi } from "./abis";
import type { PrivyWalletState } from "./privy-bridge";
import { friendlyError } from "./errors";
import {
  PRIVY_ENABLED,
  QMS_CHAIN_ID,
  QMS_CHAIN_ID_HEX,
  QMS_EXPLORER_URL,
  QMS_RPC_URL,
  SWAP_TOKENS,
  publicClient,
  qmsTestnet,
} from "./config";

/** Injected provider, typed locally (Privy's types own Window.ethereum). */
function injectedProvider(): EIP1193Provider | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as { ethereum?: EIP1193Provider }).ethereum;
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
  /** Short, friendly, address-free message; the header shows it. */
  error?: string;
  balances?: Balances;
  walletClient?: WalletClient;
  /** False once we know no injected wallet exists; true until checked.
      Always true with Privy: email/Google login needs no extension. */
  hasWallet: boolean;
  /** True when Privy login (email/Google/wallet) is configured. */
  privyEnabled: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
  clearError: () => void;
  /** Never rejects: failures land in `error` for the header to show. */
  switchToQms: () => Promise<void>;
  refreshBalances: () => Promise<void>;
}

const WalletContext = createContext<WalletState | null>(null);

// Privy SDK loads only when an App ID is configured; otherwise this
// component is never rendered and the chunk is never fetched.
const PrivyBridge = dynamic(() => import("./privy-bridge"), { ssr: false });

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
  const [hasWallet, setHasWallet] = useState(true);
  const [privy, setPrivy] = useState<PrivyWalletState | undefined>();
  const privyRef = useRef<PrivyWalletState | undefined>(undefined);
  const onPrivyState = useCallback((next: PrivyWalletState) => {
    const prev = privyRef.current;
    privyRef.current = next;
    if (
      !prev ||
      prev.ready !== next.ready ||
      prev.authenticated !== next.authenticated ||
      prev.address !== next.address ||
      prev.chainId !== next.chainId ||
      prev.provider !== next.provider
    ) {
      setPrivy(next);
    }
  }, []);

  // With Privy configured it is the source of truth (embedded or
  // external wallet); without it, the injected wallet state below is.
  const effectiveAddress = PRIVY_ENABLED ? privy?.address : address;
  const effectiveChainId = PRIVY_ENABLED ? privy?.chainId : chainId;
  const addressRef = useRef<Address | undefined>(undefined);
  addressRef.current = effectiveAddress;
  const balanceSeqRef = useRef(0);

  const walletClient = useMemo<WalletClient | undefined>(() => {
    if (!effectiveAddress) return undefined;
    const provider = PRIVY_ENABLED ? privy?.provider : injectedProvider();
    if (!provider) return undefined;
    return createWalletClient({
      account: effectiveAddress,
      chain: qmsTestnet,
      transport: custom(provider),
    });
  }, [effectiveAddress, privy?.provider]);

  const refreshBalances = useCallback(async () => {
    const account = addressRef.current;
    if (!account) return;
    const seq = ++balanceSeqRef.current;
    try {
      const [qms, usdc, usdt] = await Promise.all([
        publicClient.getBalance({ address: account }),
        publicClient.readContract({
          address: SWAP_TOKENS.USDC.address!,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [account],
        }),
        publicClient.readContract({
          address: SWAP_TOKENS.USDT.address!,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [account],
        }),
      ]);
      // Race guard: the account may have switched (or disconnected)
      // while these reads were in flight — never show one wallet's
      // balances under another.
      if (seq !== balanceSeqRef.current) return;
      if (addressRef.current?.toLowerCase() !== account.toLowerCase()) return;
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
    // Never rejects: every caller is a button handler, and an unhandled
    // rejection would leave the user with no visible explanation.
    if (PRIVY_ENABLED) {
      setError(undefined);
      try {
        await privyRef.current?.switchToQms();
      } catch (err) {
        setError(friendlyError(err, "Could not switch to QMS Testnet. Please try again."));
      }
      return;
    }
    if (typeof window === "undefined" || !injectedProvider()) {
      setError("No wallet found. Install MetaMask, Rabby or OKX Wallet, then try again.");
      return;
    }
    setError(undefined);
    try {
      await injectedProvider()!.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: QMS_CHAIN_ID_HEX }],
      });
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code !== 4902) {
        setError(friendlyError(err, "Could not switch to QMS Testnet. Please try again."));
        return;
      }
      // Chain not added yet: add it (wallets switch to it on add).
      try {
        await injectedProvider()!.request({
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
      } catch (addErr) {
        setError(friendlyError(addErr, "Could not add QMS Testnet. Please try again."));
      }
    }
  }, []);

  const connect = useCallback(async () => {
    setError(undefined);
    if (PRIVY_ENABLED) {
      // Privy modal: email, Google, or an external wallet. Users
      // without a wallet get an embedded one on login.
      if (!privyRef.current?.ready) {
        setError("Login is still loading. Please try again in a moment.");
        return;
      }
      privyRef.current.login();
      return;
    }
    if (typeof window === "undefined" || !injectedProvider()) {
      setError("No EVM wallet found. Install MetaMask, Rabby or OKX Wallet, then reload.");
      return;
    }
    setConnecting(true);
    try {
      const accounts = (await injectedProvider()!.request({
        method: "eth_requestAccounts",
      })) as Address[];
      if (!accounts[0]) {
        setError("No account was shared by your wallet. Please try again.");
        return;
      }
      const chainHex = (await injectedProvider()!.request({ method: "eth_chainId" })) as string;
      setAddress(accounts[0]);
      setChainId(parseInt(chainHex, 16));
      if (parseInt(chainHex, 16) !== QMS_CHAIN_ID) {
        // Sets `error` itself if the switch is rejected; the header
        // shows it next to the Switch button.
        await switchToQms();
      }
    } catch (err) {
      setError(friendlyError(err, "Wallet connection failed. Please try again."));
    } finally {
      setConnecting(false);
    }
  }, [switchToQms]);

  const disconnect = useCallback(() => {
    if (PRIVY_ENABLED) {
      balanceSeqRef.current += 1;
      setBalances(undefined);
      setError(undefined);
      void privyRef.current?.logout().catch(() => undefined);
      return;
    }
    // Injected wallets cannot be force-disconnected from a web page.
    // Clear local state and best-effort revoke the account permission
    // (supported by MetaMask; ignored where unsupported), so a reload
    // does not silently reconnect where revoking works.
    balanceSeqRef.current += 1;
    setAddress(undefined);
    setBalances(undefined);
    setError(undefined);
    if (typeof window !== "undefined" && injectedProvider()) {
      injectedProvider()!
        .request({
          method: "wallet_revokePermissions",
          params: [{ eth_accounts: {} }],
        } as never)
        .catch(() => undefined);
    }
  }, []);

  const clearError = useCallback(() => setError(undefined), []);

  useEffect(() => {
    // Privy owns connection state when configured; do not also restore
    // an injected account behind its back.
    if (PRIVY_ENABLED) return;
    if (typeof window === "undefined") return;
    if (!injectedProvider()) {
      // Some wallets inject late; re-check once on the EIP-6963-ish
      // initialization event and after a short grace period.
      setHasWallet(false);
      const recheck = () => setHasWallet(Boolean(injectedProvider()));
      window.addEventListener("ethereum#initialized", recheck);
      const timer = setTimeout(recheck, 1_500);
      return () => {
        window.removeEventListener("ethereum#initialized", recheck);
        clearTimeout(timer);
      };
    }
    setHasWallet(true);
    const eth = injectedProvider()! as EIP1193Provider & {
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

    const onAccounts = (accounts: Address[]) => {
      balanceSeqRef.current += 1;
      setBalances(undefined);
      setError(undefined);
      setAddress(accounts[0]);
    };
    const onChain = (hex: string) => {
      const next = parseInt(hex, 16);
      setChainId(next);
      if (next === QMS_CHAIN_ID) setError(undefined);
    };
    eth.on?.("accountsChanged", onAccounts as never);
    eth.on?.("chainChanged", onChain as never);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts as never);
      eth.removeListener?.("chainChanged", onChain as never);
    };
  }, []);

  useEffect(() => {
    if (effectiveAddress) void refreshBalances();
    else setBalances(undefined);
  }, [effectiveAddress, effectiveChainId, refreshBalances]);

  const value: WalletState = {
    address: effectiveAddress,
    chainId: effectiveChainId,
    onQms: effectiveChainId === QMS_CHAIN_ID,
    connecting,
    error,
    balances,
    walletClient,
    hasWallet: PRIVY_ENABLED || hasWallet,
    privyEnabled: PRIVY_ENABLED,
    connect,
    disconnect,
    clearError,
    switchToQms,
    refreshBalances,
  };

  return (
    <WalletContext.Provider value={value}>
      {PRIVY_ENABLED ? <PrivyBridge onState={onPrivyState} /> : null}
      {children}
    </WalletContext.Provider>
  );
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
