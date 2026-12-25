"use client";

/**
 * Privy bridge — loaded lazily (next/dynamic, ssr:false) from lib/wallet
 * only when NEXT_PUBLIC_PRIVY_APP_ID is set, so the Privy SDK never
 * enters the bundle of a deployment without an App ID and the injected
 * wallet path keeps working exactly as before.
 *
 * The bridge owns the PrivyProvider and reports the active wallet up to
 * WalletProvider, which stays the single abstraction every page uses:
 * address / chainId / walletClient (viem over the Privy EIP-1193
 * provider) / connect / disconnect / switchToQms.
 */
import { useEffect, useRef } from "react";
import {
  PrivyProvider,
  useLogin,
  usePrivy,
  useWallets,
  type ConnectedWallet,
} from "@privy-io/react-auth";
import type { Address, EIP1193Provider } from "viem";
import { PRIVY_APP_ID, qmsTestnet } from "./config";

export interface PrivyWalletState {
  ready: boolean;
  authenticated: boolean;
  address?: Address;
  /** Numeric chain id parsed from the wallet's CAIP-2 chainId. */
  chainId?: number;
  /** EIP-1193 provider of the active wallet, refreshed on switch. */
  provider?: EIP1193Provider;
  login: () => void;
  logout: () => Promise<void>;
  switchToQms: () => Promise<void>;
}

function parseChainId(caip2: string | undefined): number | undefined {
  if (!caip2) return undefined;
  const tail = caip2.split(":").pop();
  const parsed = tail ? parseInt(tail, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function PrivyReporter({ onState }: { onState: (state: PrivyWalletState) => void }) {
  const { ready, authenticated, user, logout } = usePrivy();
  const { wallets } = useWallets();
  const { login } = useLogin();
  const providerRef = useRef<{ key: string; provider: EIP1193Provider } | undefined>(
    undefined,
  );

  // Active wallet: the one Privy considers the user's primary wallet,
  // else the first connected Ethereum wallet (embedded or external).
  const ethereumWallets = wallets.filter(
    (w): w is ConnectedWallet => w.type === "ethereum",
  );
  const primaryAddress = user?.wallet?.address?.toLowerCase();
  const active =
    ethereumWallets.find((w) => w.address.toLowerCase() === primaryAddress) ??
    ethereumWallets[0];

  const activeKey = active
    ? `${active.address.toLowerCase()}:${active.chainId}`
    : undefined;

  // Fetch (and refresh after chain switches) the EIP-1193 provider.
  // Privy docs: switchChain does not update existing provider instances,
  // so re-request whenever address or chain changes.
  useEffect(() => {
    if (!active || !activeKey) {
      providerRef.current = undefined;
      return;
    }
    if (providerRef.current?.key === activeKey) return;
    let cancelled = false;
    active
      .getEthereumProvider()
      .then((provider) => {
        if (cancelled) return;
        providerRef.current = { key: activeKey, provider: provider as unknown as EIP1193Provider };
        onStateRef.current(buildState());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  const buildState = (): PrivyWalletState => ({
    ready,
    authenticated,
    address: authenticated && active ? (active.address as Address) : undefined,
    chainId: authenticated && active ? parseChainId(active.chainId) : undefined,
    provider:
      authenticated && active && providerRef.current?.key === activeKey
        ? providerRef.current?.provider
        : undefined,
    login: () => login(),
    logout: async () => {
      try {
        active?.disconnect();
      } catch {
        // External wallets may not support programmatic disconnect.
      }
      await logout();
    },
    switchToQms: async () => {
      if (!active) throw new Error("No wallet connected.");
      await active.switchChain(qmsTestnet.id);
    },
  });

  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  const stateRef = useRef<PrivyWalletState | undefined>(undefined);

  useEffect(() => {
    const next = buildState();
    const prev = stateRef.current;
    stateRef.current = next;
    // Only report material changes; login/logout closures are refreshed
    // through the same object the parent keeps in a ref.
    if (
      !prev ||
      prev.ready !== next.ready ||
      prev.authenticated !== next.authenticated ||
      prev.address !== next.address ||
      prev.chainId !== next.chainId ||
      prev.provider !== next.provider
    ) {
      onState(next);
    } else {
      // Keep fresh closures without triggering a parent re-render loop.
      onState(next);
    }
  });

  // Renders nothing: the Privy modal portals itself, and keeping the
  // app tree outside this lazy chunk preserves SSR/first paint.
  return null;
}

export default function PrivyBridge({
  onState,
}: {
  onState: (state: PrivyWalletState) => void;
}) {
  if (!PRIVY_APP_ID) return null;
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        appearance: {
          theme: "light",
          accentColor: "#2727e6",
          // Origami sleeping cat, same mark as the header/favicon.
          logo: "/logo.svg",
          landingHeader: "Log in to QIMISYU",
          showWalletLoginFirst: false,
          walletChainType: "ethereum-only",
          walletList: [
            "detected_ethereum_wallets",
            "metamask",
            "coinbase_wallet",
            "okx_wallet",
            "wallet_connect",
          ],
        },
        loginMethods: ["email", "google", "wallet"],
        embeddedWallets: {
          ethereum: { createOnLogin: "users-without-wallets" },
        },
        defaultChain: qmsTestnet,
        supportedChains: [qmsTestnet],
      }}
    >
      <PrivyReporter onState={onState} />
    </PrivyProvider>
  );
}
