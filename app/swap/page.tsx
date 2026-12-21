"use client";

import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { erc20Abi, qimisyuAmmAbi, qimisyuTestTokenAbi } from "@/lib/abis";
import { applySlippage, getQuote, swapPath, type Quote } from "@/lib/amm";
import {
  AMM_CONTRACTS,
  AMM_DEPLOYED,
  SWAP_TOKENS,
  explorerAddressUrl,
  publicClient,
  type SwapTokenSymbol,
} from "@/lib/config";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";

const SYMBOLS: SwapTokenSymbol[] = ["QMS", "tUSDC", "tUSDT"];
const LP_PAIRS: Array<{ token: "tUSDC" | "tUSDT"; label: string }> = [
  { token: "tUSDC", label: "QMS / tUSDC" },
  { token: "tUSDT", label: "QMS / tUSDT" },
];

function deadline20m(): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
}

export default function SwapPage() {
  const { address, onQms, balances, walletClient, connect, switchToQms, refreshBalances } =
    useWallet();
  const [from, setFrom] = useState<SwapTokenSymbol>("QMS");
  const [to, setTo] = useState<SwapTokenSymbol>("tUSDC");
  const [amountIn, setAmountIn] = useState("1");
  const [slippage, setSlippage] = useState("1");
  const [quote, setQuote] = useState<Quote | undefined>();
  const [quoteError, setQuoteError] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const [lpToken, setLpToken] = useState<"tUSDC" | "tUSDT">("tUSDC");
  const [lpQmsAmount, setLpQmsAmount] = useState("2");
  const [lpTokenAmount, setLpTokenAmount] = useState("1");
  const [lpShares, setLpShares] = useState<Record<string, bigint>>({});

  const refreshQuote = useCallback(async () => {
    if (!AMM_DEPLOYED || !amountIn || Number(amountIn) <= 0 || from === to) {
      setQuote(undefined);
      return;
    }
    try {
      setQuote(await getQuote(from, to, amountIn));
      setQuoteError(undefined);
    } catch {
      setQuote(undefined);
      setQuoteError("No quote for this pair/amount yet (pool not seeded or RPC error).");
    }
  }, [from, to, amountIn]);

  useEffect(() => {
    const timer = setTimeout(() => void refreshQuote(), 350);
    return () => clearTimeout(timer);
  }, [refreshQuote]);

  const refreshShares = useCallback(async () => {
    if (!AMM_DEPLOYED || !address || !AMM_CONTRACTS.amm || !AMM_CONTRACTS.wqms) return;
    try {
      const entries = await Promise.all(
        LP_PAIRS.map(async ({ token }) => {
          const shares = await publicClient.readContract({
            address: AMM_CONTRACTS.amm!,
            abi: qimisyuAmmAbi,
            functionName: "sharesOf",
            args: [AMM_CONTRACTS.wqms!, SWAP_TOKENS[token].address!, address],
          });
          return [token, shares] as const;
        }),
      );
      setLpShares(Object.fromEntries(entries) as Record<string, bigint>);
    } catch {
      // RPC hiccup: keep previous shares display.
    }
  }, [address]);

  useEffect(() => {
    void refreshShares();
  }, [refreshShares]);

  const balanceOf = useMemo(() => {
    if (!balances) return undefined;
    return from === "QMS" ? balances.qms : from === "tUSDC" ? balances.usdc : balances.usdt;
  }, [balances, from]);

  function flip() {
    setFrom(to);
    setTo(from);
    setAmountIn(quote ? Number(quote.amountOutFormatted).toFixed(6) : amountIn);
  }

  async function ensureAllowance(tokenAddress: Address, amount: bigint, label: string) {
    if (!walletClient || !address || !AMM_CONTRACTS.amm) return;
    const allowance = await publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "allowance",
      args: [address, AMM_CONTRACTS.amm],
    });
    if (allowance < amount) {
      setStatus(`Approving ${label} for the QIMISYU AMM…`);
      const approveHash = await writeWithGasBuffer(walletClient, {
        address: tokenAddress,
        abi: erc20Abi as never,
        functionName: "approve",
        args: [AMM_CONTRACTS.amm, amount],
      } as never);
      setTxs((prev) => [...prev, { label: `Approve ${label}`, hash: approveHash }]);
      await publicClient.waitForTransactionReceipt({ hash: approveHash });
    }
  }

  async function finishTx(hash: `0x${string}`, doneLabel: string) {
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    setStatus(`${doneLabel} confirmed in block ${receipt.blockNumber}. Waiting for PQ finality…`);
    const finalized = await waitForFinalized(receipt.blockNumber);
    setStatus(finalized ? `${doneLabel} finalized ✓` : `${doneLabel} confirmed.`);
    await refreshBalances();
    await refreshQuote();
    await refreshShares();
  }

  async function executeSwap() {
    if (!walletClient || !address || !quote || !AMM_CONTRACTS.amm) return;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      const fresh = await getQuote(from, to, amountIn);
      const amountOutMin = applySlippage(fresh.amountOut, Number(slippage) || 0);
      const path = swapPath(from, to);
      const fromToken = SWAP_TOKENS[from];
      if (from !== "QMS" && fromToken.address) {
        await ensureAllowance(fromToken.address, fresh.amountIn, from);
      }
      setStatus("Confirm the swap in your wallet…");
      let hash: `0x${string}`;
      if (from === "QMS") {
        hash = await writeWithGasBuffer(walletClient, {
          address: AMM_CONTRACTS.amm,
          abi: qimisyuAmmAbi as never,
          functionName: "swapExactETHForTokens",
          args: [amountOutMin, path, address, deadline20m()],
          value: fresh.amountIn,
        } as never);
      } else if (to === "QMS") {
        hash = await writeWithGasBuffer(walletClient, {
          address: AMM_CONTRACTS.amm,
          abi: qimisyuAmmAbi as never,
          functionName: "swapExactTokensForETH",
          args: [fresh.amountIn, amountOutMin, path, address, deadline20m()],
        } as never);
      } else {
        hash = await writeWithGasBuffer(walletClient, {
          address: AMM_CONTRACTS.amm,
          abi: qimisyuAmmAbi as never,
          functionName: "swapExactTokensForTokens",
          args: [fresh.amountIn, amountOutMin, path, address, deadline20m()],
        } as never);
      }
      setTxs((prev) => [...prev, { label: "Swap transaction", hash }]);
      setStatus("Swap submitted — waiting for confirmation…");
      await finishTx(hash, "Swap");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function claimTestTokens(symbol: "tUSDC" | "tUSDT") {
    if (!walletClient || !address) return;
    const tokenAddress = SWAP_TOKENS[symbol].address;
    if (!tokenAddress) return;
    setBusy(true);
    setError(undefined);
    try {
      setStatus(`Claiming 1,000 ${symbol} from the test faucet…`);
      const hash = await writeWithGasBuffer(walletClient, {
        address: tokenAddress,
        abi: qimisyuTestTokenAbi as never,
        functionName: "faucet",
        args: [],
      } as never);
      setTxs((prev) => [...prev, { label: `Get test tokens (${symbol})`, hash }]);
      await finishTx(hash, `Faucet ${symbol}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (faucet allows one claim per address per hour)`
          : "Faucet claim failed.",
      );
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function addLiquidity() {
    if (!walletClient || !address || !AMM_CONTRACTS.amm) return;
    const tokenAddress = SWAP_TOKENS[lpToken].address;
    if (!tokenAddress) return;
    setBusy(true);
    setError(undefined);
    try {
      const amountToken = parseUnits(lpTokenAmount || "0", 6);
      const amountQms = parseUnits(lpQmsAmount || "0", 18);
      if (amountToken <= 0n || amountQms <= 0n) throw new Error("Enter both amounts.");
      await ensureAllowance(tokenAddress, amountToken, lpToken);
      setStatus("Confirm adding liquidity in your wallet…");
      const hash = await writeWithGasBuffer(walletClient, {
        address: AMM_CONTRACTS.amm,
        abi: qimisyuAmmAbi as never,
        functionName: "addLiquidityETH",
        args: [
          tokenAddress,
          amountToken,
          (amountToken * 99n) / 100n,
          (amountQms * 99n) / 100n,
          address,
          deadline20m(),
        ],
        value: amountQms,
      } as never);
      setTxs((prev) => [...prev, { label: `Add liquidity QMS/${lpToken}`, hash }]);
      await finishTx(hash, "Add liquidity");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Add liquidity failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function removeLiquidity(token: "tUSDC" | "tUSDT") {
    if (!walletClient || !address || !AMM_CONTRACTS.amm) return;
    const tokenAddress = SWAP_TOKENS[token].address;
    const shares = lpShares[token] ?? 0n;
    if (!tokenAddress || shares === 0n) return;
    setBusy(true);
    setError(undefined);
    try {
      setStatus("Confirm removing liquidity in your wallet…");
      const hash = await writeWithGasBuffer(walletClient, {
        address: AMM_CONTRACTS.amm,
        abi: qimisyuAmmAbi as never,
        functionName: "removeLiquidityETH",
        args: [tokenAddress, shares, 0n, 0n, address, deadline20m()],
      } as never);
      setTxs((prev) => [...prev, { label: `Remove liquidity QMS/${token}`, hash }]);
      await finishTx(hash, "Remove liquidity");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove liquidity failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  const insufficient =
    balanceOf !== undefined && amountIn !== "" && Number(amountIn) > Number(balanceOf);

  const walletGate = (action: ReactNode) =>
    !address ? (
      <button className="btn btn-primary full" onClick={() => void connect()}>
        Connect Wallet
      </button>
    ) : !onQms ? (
      <button className="btn btn-warn full" onClick={() => void switchToQms()}>
        Switch to QMS Testnet
      </button>
    ) : (
      action
    );

  return (
    <div className="swap-wrap">
      <section className="hero" style={{ textAlign: "center", margin: "0 auto" }}>
        <p className="eyebrow">QIMISYU AMM</p>
        <h1>Swap</h1>
        <p>
          Trade QMS, Qimisyu Test USDC (tUSDC) and Qimisyu Test USDT (tUSDT) in QIMISYU&apos;s own
          pools on QMS Testnet. The 0.3% fee stays in the pool for liquidity providers. Test
          tokens have no monetary value.
        </p>
      </section>

      {!AMM_DEPLOYED ? (
        <div className="swap-box">
          <p className="notice" style={{ margin: 0 }}>
            🛠️ AMM deploying — QIMISYU&apos;s own swap pools are being deployed to QMS Testnet.
            Swap, the test-token faucet and liquidity will appear here as soon as the contracts
            are live and seeded.
          </p>
        </div>
      ) : (
        <>
          <div className="swap-box">
            <label className="muted small" htmlFor="amount-in">
              You pay {balanceOf !== undefined && `· balance ${Number(balanceOf).toFixed(6)} ${from}`}
            </label>
            <div className="swap-row">
              <input
                id="amount-in"
                inputMode="decimal"
                value={amountIn}
                onChange={(e) => setAmountIn(e.target.value)}
                placeholder="0.0"
              />
              <select
                aria-label="Token you pay"
                value={from}
                onChange={(e) => {
                  const next = e.target.value as SwapTokenSymbol;
                  setFrom(next);
                  if (next === to) setTo(from);
                }}
              >
                {SYMBOLS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="swap-flip">
              <button className="btn btn-ghost" onClick={flip} aria-label="Flip tokens">
                ⇅
              </button>
            </div>

            <label className="muted small" htmlFor="amount-out">
              You receive (estimated)
            </label>
            <div className="swap-row">
              <input
                id="amount-out"
                readOnly
                value={quote ? Number(quote.amountOutFormatted).toFixed(6) : ""}
                placeholder="0.0"
              />
              <select
                aria-label="Token you receive"
                value={to}
                onChange={(e) => {
                  const next = e.target.value as SwapTokenSymbol;
                  setTo(next);
                  if (next === from) setFrom(to);
                }}
              >
                {SYMBOLS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="swap-meta">
              <div className="row">
                <span>Rate</span>
                <strong>{quote ? `1 ${from} ≈ ${quote.rate.toFixed(6)} ${to}` : "—"}</strong>
              </div>
              <div className="row">
                <span>Price impact (est.)</span>
                <strong>{quote ? `${quote.priceImpactPct.toFixed(2)}%` : "—"}</strong>
              </div>
              <div className="row">
                <span>Minimum received</span>
                <strong>
                  {quote
                    ? `${formatUnits(
                        applySlippage(quote.amountOut, Number(slippage) || 0),
                        SWAP_TOKENS[to].decimals,
                      )} ${to}`
                    : "—"}
                </strong>
              </div>
              <div className="row">
                <span>Route</span>
                <strong>
                  {from === "QMS" || to === "QMS" ? `${from} → ${to}` : `${from} → QMS → ${to}`}
                </strong>
              </div>
              <div className="row">
                <label htmlFor="slippage">Slippage tolerance %</label>
                <input
                  id="slippage"
                  style={{ width: 90 }}
                  inputMode="decimal"
                  value={slippage}
                  onChange={(e) => setSlippage(e.target.value)}
                />
              </div>
            </div>

            {quoteError && <p className="notice notice-error">{quoteError}</p>}
            {insufficient && (
              <p className="notice">
                Insufficient {from} balance. Get test QMS from the faucet, or claim test tokens
                below.
              </p>
            )}

            {walletGate(
              <button
                className="btn btn-primary full"
                disabled={busy || !quote || insufficient}
                onClick={() => void executeSwap()}
              >
                {busy ? "Working…" : `Swap ${from} → ${to}`}
              </button>,
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
              <button
                className="btn btn-ghost"
                style={{ flex: 1 }}
                disabled={busy || !address || !onQms}
                onClick={() => void claimTestTokens("tUSDC")}
              >
                Get test tokens · 1,000 tUSDC
              </button>
              <button
                className="btn btn-ghost"
                style={{ flex: 1 }}
                disabled={busy || !address || !onQms}
                onClick={() => void claimTestTokens("tUSDT")}
              >
                Get test tokens · 1,000 tUSDT
              </button>
            </div>
            <p className="muted small" style={{ marginTop: 8 }}>
              Test-token faucet: one claim per address per hour, per token.
            </p>
          </div>

          <div className="swap-box" style={{ marginTop: 18 }}>
            <h2 style={{ marginTop: 0 }}>Add liquidity</h2>
            <p className="muted small">
              Provide QMS + a test stablecoin to a QIMISYU pool and earn the 0.3% swap fee.
              Amounts are matched to the pool ratio; any excess QMS is refunded.
            </p>
            <label className="muted small" htmlFor="lp-pair">
              Pool
            </label>
            <div className="swap-row" style={{ marginBottom: 10 }}>
              <select
                id="lp-pair"
                aria-label="Liquidity pool"
                value={lpToken}
                onChange={(e) => setLpToken(e.target.value as "tUSDC" | "tUSDT")}
                style={{ flex: 1 }}
              >
                {LP_PAIRS.map((p) => (
                  <option key={p.token} value={p.token}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="launch-grid">
              <label className="muted small">
                QMS amount
                <input
                  inputMode="decimal"
                  value={lpQmsAmount}
                  onChange={(e) => setLpQmsAmount(e.target.value)}
                  placeholder="0.0"
                />
              </label>
              <label className="muted small">
                {lpToken} amount
                <input
                  inputMode="decimal"
                  value={lpTokenAmount}
                  onChange={(e) => setLpTokenAmount(e.target.value)}
                  placeholder="0.0"
                />
              </label>
            </div>
            <div style={{ marginTop: 14 }}>
              {walletGate(
                <button
                  className="btn btn-primary full"
                  disabled={busy}
                  onClick={() => void addLiquidity()}
                >
                  {busy ? "Working…" : `Add liquidity QMS / ${lpToken}`}
                </button>,
              )}
            </div>

            <div className="swap-meta" style={{ marginTop: 18 }}>
              {LP_PAIRS.map(({ token, label }) => (
                <div className="row" key={token}>
                  <span>
                    Your {label} LP shares: <strong>{(lpShares[token] ?? 0n).toString()}</strong>
                  </span>
                  <button
                    className="btn btn-ghost"
                    style={{ padding: "4px 12px" }}
                    disabled={busy || !address || !onQms || (lpShares[token] ?? 0n) === 0n}
                    onClick={() => void removeLiquidity(token)}
                  >
                    Remove all
                  </button>
                </div>
              ))}
            </div>
          </div>

          {status && (
            <p className="notice notice-ok" style={{ marginTop: 14 }}>
              {status}
            </p>
          )}
          <TxLinks txs={txs} />
          {error && (
            <p className="notice notice-error" style={{ marginTop: 14 }}>
              {error}
            </p>
          )}

          <p className="muted small" style={{ marginTop: 18, lineHeight: 1.7 }}>
            QIMISYU AMM:{" "}
            <a href={explorerAddressUrl(AMM_CONTRACTS.amm!)} target="_blank" rel="noreferrer">
              <code>{AMM_CONTRACTS.amm}</code>
            </a>
            <br />
            WQMS:{" "}
            <a href={explorerAddressUrl(AMM_CONTRACTS.wqms!)} target="_blank" rel="noreferrer">
              <code>{AMM_CONTRACTS.wqms}</code>
            </a>{" "}
            · tUSDC:{" "}
            <a href={explorerAddressUrl(AMM_CONTRACTS.tUsdc!)} target="_blank" rel="noreferrer">
              <code>{AMM_CONTRACTS.tUsdc}</code>
            </a>{" "}
            · tUSDT:{" "}
            <a href={explorerAddressUrl(AMM_CONTRACTS.tUsdt!)} target="_blank" rel="noreferrer">
              <code>{AMM_CONTRACTS.tUsdt}</code>
            </a>
          </p>
        </>
      )}
    </div>
  );
}
