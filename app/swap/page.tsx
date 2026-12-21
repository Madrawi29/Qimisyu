"use client";

import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, parseUnits } from "viem";
import { erc20Abi, qwapRouterAbi } from "@/lib/abis";
import {
  QWAP,
  QWAP_APP_URL,
  SWAP_TOKENS,
  explorerAddressUrl,
  publicClient,
  type SwapTokenSymbol,
} from "@/lib/config";
import { applySlippage, getQuote, swapPath, type Quote } from "@/lib/qwap";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";

const SYMBOLS: SwapTokenSymbol[] = ["QMS", "USDC", "USDT"];

export default function SwapPage() {
  const { address, onQms, balances, walletClient, connect, switchToQms, refreshBalances } =
    useWallet();
  const [from, setFrom] = useState<SwapTokenSymbol>("QMS");
  const [to, setTo] = useState<SwapTokenSymbol>("USDC");
  const [amountIn, setAmountIn] = useState("1");
  const [slippage, setSlippage] = useState("1");
  const [quote, setQuote] = useState<Quote | undefined>();
  const [quoteError, setQuoteError] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [txs, setTxs] = useState<TxEntry[]>([]);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const refreshQuote = useCallback(async () => {
    if (!amountIn || Number(amountIn) <= 0 || from === to) {
      setQuote(undefined);
      return;
    }
    try {
      setQuote(await getQuote(from, to, amountIn));
      setQuoteError(undefined);
    } catch {
      setQuote(undefined);
      setQuoteError("No QWAP quote for this pair/amount (insufficient liquidity or RPC error).");
    }
  }, [from, to, amountIn]);

  useEffect(() => {
    const timer = setTimeout(() => void refreshQuote(), 350);
    return () => clearTimeout(timer);
  }, [refreshQuote]);

  const balanceOf = useMemo(() => {
    if (!balances) return undefined;
    return from === "QMS" ? balances.qms : from === "USDC" ? balances.usdc : balances.usdt;
  }, [balances, from]);

  function flip() {
    setFrom(to);
    setTo(from);
    setAmountIn(quote ? Number(quote.amountOutFormatted).toFixed(6) : amountIn);
  }

  async function executeSwap() {
    if (!walletClient || !address || !quote) return;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      // Fresh quote right before sending; QMS blocks are ~10s and prices move.
      const fresh = await getQuote(from, to, amountIn);
      const amountOutMin = applySlippage(fresh.amountOut, Number(slippage) || 0);
      const path = swapPath(from, to);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
      const fromToken = SWAP_TOKENS[from];

      if (from !== "QMS" && fromToken.address) {
        const allowance = await publicClient.readContract({
          address: fromToken.address,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, QWAP.router],
        });
        if (allowance < fresh.amountIn) {
          setStatus(`Approving ${from} for the QWAP router…`);
          const approveHash = await writeWithGasBuffer(walletClient, {
            address: fromToken.address,
            abi: erc20Abi as never,
            functionName: "approve",
            args: [QWAP.router, fresh.amountIn],
          } as never);
          setTxs((prev) => [...prev, { label: `Approve ${from}`, hash: approveHash }]);
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
      }

      setStatus("Confirm the swap in your wallet…");
      let hash: `0x${string}`;
      if (from === "QMS") {
        // QwapRouter keeps Uniswap V2 ETH naming: swapExactETHForTokens.
        hash = await writeWithGasBuffer(walletClient, {
          address: QWAP.router,
          abi: qwapRouterAbi as never,
          functionName: "swapExactETHForTokens",
          args: [amountOutMin, path, address, deadline],
          value: fresh.amountIn,
        } as never);
      } else if (to === "QMS") {
        hash = await writeWithGasBuffer(walletClient, {
          address: QWAP.router,
          abi: qwapRouterAbi as never,
          functionName: "swapExactTokensForETH",
          args: [fresh.amountIn, amountOutMin, path, address, deadline],
        } as never);
      } else {
        hash = await writeWithGasBuffer(walletClient, {
          address: QWAP.router,
          abi: qwapRouterAbi as never,
          functionName: "swapExactTokensForTokens",
          args: [fresh.amountIn, amountOutMin, path, address, deadline],
        } as never);
      }

      setTxs((prev) => [...prev, { label: "Swap transaction", hash }]);
      setStatus("Swap submitted — waiting for confirmation…");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      setStatus(`Swap confirmed in block ${receipt.blockNumber}. Waiting for PQ finality…`);
      const finalized = await waitForFinalized(receipt.blockNumber);
      setStatus(
        finalized
          ? "Swap finalized ✓"
          : "Swap confirmed.",
      );
      await refreshBalances();
      await refreshQuote();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed.");
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  const insufficient =
    balanceOf !== undefined && amountIn !== "" && Number(amountIn) > Number(balanceOf);

  return (
    <div className="swap-wrap">
      <section className="hero" style={{ textAlign: "center", margin: "0 auto" }}>
        <p className="eyebrow">Powered by QWAP</p>
        <h1>Swap</h1>
        <p>
          Trade QMS, test USDC and test USDT through the live QWAP router on QMS Testnet. Quotes are
          read on-chain; no QIMISYU contract sits in the middle.
        </p>
      </section>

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
            <strong>
              {quote ? `1 ${from} ≈ ${quote.rate.toFixed(6)} ${to}` : "—"}
            </strong>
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
            <strong>{swapPath(from, to).length === 2 ? `${from} → ${to}` : `${from} → WQMS → ${to}`}</strong>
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
            Insufficient {from} balance. Get test QMS from the faucet, then swap a little into USDC/USDT.
          </p>
        )}

        {!address ? (
          <button className="btn btn-primary full" onClick={() => void connect()}>
            Connect Wallet
          </button>
        ) : !onQms ? (
          <button className="btn btn-warn full" onClick={() => void switchToQms()}>
            Switch to QMS Testnet
          </button>
        ) : (
          <button
            className="btn btn-primary full"
            disabled={busy || !quote || insufficient}
            onClick={() => void executeSwap()}
          >
            {busy ? "Swapping…" : `Swap ${from} → ${to}`}
          </button>
        )}

        {status && <p className="notice notice-ok" style={{ marginTop: 14 }}>{status}</p>}
        <TxLinks txs={txs} />
        {error && <p className="notice notice-error" style={{ marginTop: 14 }}>{error}</p>}
      </div>

      <p className="muted small" style={{ marginTop: 18, lineHeight: 1.7 }}>
        QWAP Router:{" "}
        <a href={explorerAddressUrl(QWAP.router)} target="_blank" rel="noreferrer">
          <code>{QWAP.router}</code>
        </a>
        <br />
        Liquidity pools and LP positions live on{" "}
        <a href={QWAP_APP_URL} target="_blank" rel="noreferrer">
          QWAP
        </a>{" "}
        — QIMISYU routes swaps there instead of fragmenting liquidity. Amounts use{" "}
        {parseUnits("1", SWAP_TOKENS[from].decimals).toString()} base units per {from}; test tokens
        have no monetary value.
      </p>
    </div>
  );
}
