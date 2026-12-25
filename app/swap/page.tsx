"use client";

import { TxLinks, type TxEntry } from "@/components/TxLinks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits } from "viem";
import { erc20Abi, qwapRouterAbi } from "@/lib/abis";
import { QWAP, SWAP_TOKENS, publicClient, type SwapTokenSymbol } from "@/lib/config";
import { friendlyError } from "@/lib/errors";
import {
  AMOUNT_PATTERN,
  MAX_SLIPPAGE_PCT,
  applySlippage,
  getQuote,
  isValidSlippage,
  parseAmount,
  swapPath,
  type Quote,
} from "@/lib/qwap";
import { useWallet, waitForFinalized, writeWithGasBuffer } from "@/lib/wallet";

const SYMBOLS: SwapTokenSymbol[] = ["QMS", "USDC", "USDT"];
/** Native QMS kept back on Max so the swap itself can still pay gas. */
const GAS_RESERVE_QMS = "0.01";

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
  const quoteSeqRef = useRef(0);

  const fromToken = SWAP_TOKENS[from];

  /** Parsed amount in base units, or the validation message to show. */
  const amountCheck = useMemo((): { value?: bigint; message?: string } => {
    if (amountIn.trim() === "") return { message: "Enter an amount." };
    try {
      return { value: parseAmount(amountIn, fromToken.decimals) };
    } catch (err) {
      return { message: err instanceof Error ? err.message : "Enter a valid amount." };
    }
  }, [amountIn, fromToken.decimals]);

  const slippagePct = Number(slippage);
  const slippageValid = slippage.trim() !== "" && isValidSlippage(slippagePct);
  const slippageMessage = slippageValid
    ? undefined
    : `Slippage must be between 0% and ${MAX_SLIPPAGE_PCT}%.`;

  const refreshQuote = useCallback(async () => {
    const seq = ++quoteSeqRef.current;
    if (amountCheck.value === undefined || from === to) {
      setQuote(undefined);
      setQuoteError(undefined);
      return;
    }
    try {
      const next = await getQuote(from, to, amountIn);
      // Race guard: a slower earlier request must not overwrite the
      // quote for the amount/pair currently on screen.
      if (seq !== quoteSeqRef.current) return;
      setQuote(next);
      setQuoteError(undefined);
    } catch {
      if (seq !== quoteSeqRef.current) return;
      setQuote(undefined);
      setQuoteError("No quote for this pair or amount right now.");
    }
  }, [from, to, amountIn, amountCheck.value]);

  useEffect(() => {
    // Drop the stale quote the moment inputs change so Swap can never
    // execute against numbers for a different amount.
    setQuote(undefined);
    const timer = setTimeout(() => void refreshQuote(), 350);
    return () => clearTimeout(timer);
  }, [refreshQuote]);

  const balanceOf = useMemo(() => {
    if (!balances) return undefined;
    return from === "QMS" ? balances.qms : from === "USDC" ? balances.usdc : balances.usdt;
  }, [balances, from]);

  const insufficient = useMemo(() => {
    if (balanceOf === undefined || amountCheck.value === undefined) return false;
    try {
      return amountCheck.value > parseUnits(balanceOf, fromToken.decimals);
    } catch {
      return false;
    }
  }, [balanceOf, amountCheck.value, fromToken.decimals]);

  function setMax() {
    if (balanceOf === undefined) return;
    try {
      let max = parseUnits(balanceOf, fromToken.decimals);
      if (from === "QMS") max -= parseUnits(GAS_RESERVE_QMS, fromToken.decimals);
      if (max <= 0n) {
        setError(
          from === "QMS"
            ? `Balance too low — Max keeps ${GAS_RESERVE_QMS} QMS for gas.`
            : `No ${from} balance to swap.`,
        );
        return;
      }
      setError(undefined);
      setAmountIn(formatUnits(max, fromToken.decimals));
    } catch {
      setError("Balance unavailable right now. Please try again.");
    }
  }

  function flip() {
    setFrom(to);
    setTo(from);
    if (quote) {
      const flipped = Number(quote.amountOutFormatted);
      if (Number.isFinite(flipped) && flipped > 0) {
        const text = flipped
          .toFixed(Math.min(SWAP_TOKENS[to].decimals, 8))
          .replace(/\.?0+$/, "");
        if (text !== "" && text !== "0") setAmountIn(text);
      }
    }
  }

  async function executeSwap() {
    if (!walletClient || !address || !quote) return;
    if (amountCheck.value === undefined) {
      setError(amountCheck.message ?? "Enter a valid amount.");
      return;
    }
    if (!slippageValid) {
      setError(slippageMessage);
      return;
    }
    if (insufficient) {
      setError(`Insufficient ${from} balance.`);
      return;
    }
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      // Fresh quote right before sending; QMS blocks are ~10s and prices move.
      const fresh = await getQuote(from, to, amountIn);
      const amountOutMin = applySlippage(fresh.amountOut, slippagePct);
      const path = swapPath(from, to);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60);

      if (from !== "QMS" && fromToken.address) {
        const allowance = await publicClient.readContract({
          address: fromToken.address,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, QWAP.router],
        });
        if (allowance < fresh.amountIn) {
          setStatus(`Approving ${from}…`);
          // Approve exactly the swap amount, never an unlimited allowance.
          const approveHash = await writeWithGasBuffer(walletClient, {
            address: fromToken.address,
            abi: erc20Abi as never,
            functionName: "approve",
            args: [QWAP.router, fresh.amountIn],
          } as never);
          setTxs((prev) => [...prev, { label: `Approve ${from}`, hash: approveHash }]);
          const approveReceipt = await publicClient.waitForTransactionReceipt({
            hash: approveHash,
          });
          if (approveReceipt.status !== "success") {
            throw new Error("Approval failed on-chain. Please try again.");
          }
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
      if (receipt.status !== "success") {
        throw new Error("Swap failed on-chain. Please try again.");
      }
      setStatus("Swap confirmed. Waiting for finality…");
      const finalized = await waitForFinalized(receipt.blockNumber);
      setStatus(finalized ? "Swap finalized ✓" : "Swap confirmed.");
      await refreshBalances();
      await refreshQuote();
    } catch (err) {
      setError(friendlyError(err, "Swap failed. Please try again."));
      setStatus(undefined);
    } finally {
      setBusy(false);
    }
  }

  const swapDisabled =
    busy || !quote || insufficient || amountCheck.value === undefined || !slippageValid;

  return (
    <div className="swap-wrap">
      <section className="hero" style={{ textAlign: "center", margin: "0 auto" }}>
        <h1>Swap</h1>
      </section>

      <div className="swap-box">
        <div className="swap-label-row">
          <label className="swap-label" htmlFor="amount-in">
            You pay {balanceOf !== undefined && `· balance ${Number(balanceOf).toFixed(6)} ${from}`}
          </label>
          {address && balanceOf !== undefined && (
            <button type="button" className="swap-max" onClick={setMax}>
              Max
            </button>
          )}
        </div>
        <div className="swap-row">
          <input
            id="amount-in"
            inputMode="decimal"
            autoComplete="off"
            value={amountIn}
            aria-invalid={amountCheck.message !== undefined}
            onChange={(e) => {
              // Plain decimals only: no sign, exponent or thousands separators.
              if (AMOUNT_PATTERN.test(e.target.value)) setAmountIn(e.target.value);
            }}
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
        {amountCheck.message && amountIn.trim() !== "" && (
          <p className="notice notice-error" role="alert" style={{ marginTop: 12 }}>
            {amountCheck.message}
          </p>
        )}

        <div className="swap-flip">
          <button type="button" className="btn btn-ghost" onClick={flip} aria-label="Flip tokens">
            ⇅
          </button>
        </div>

        <label className="swap-label" htmlFor="amount-out">
          You receive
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
            <span>Price impact</span>
            <strong>
              {quote && quote.priceImpactPct !== null
                ? `${quote.priceImpactPct.toFixed(2)}%`
                : "—"}
            </strong>
          </div>
          <div className="row">
            <span>Minimum received</span>
            <strong>
              {quote && slippageValid
                ? `${formatUnits(
                    applySlippage(quote.amountOut, slippagePct),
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
              autoComplete="off"
              value={slippage}
              aria-invalid={!slippageValid}
              onChange={(e) => {
                if (AMOUNT_PATTERN.test(e.target.value)) setSlippage(e.target.value);
              }}
            />
          </div>
        </div>

        {slippageMessage && (
          <p className="notice notice-error" role="alert">
            {slippageMessage}
          </p>
        )}
        {quoteError && <p className="notice notice-error">{quoteError}</p>}
        {insufficient && <p className="notice">Insufficient {from} balance.</p>}

        {!address ? (
          <button type="button" className="btn btn-primary full" onClick={() => void connect()}>
            Connect Wallet
          </button>
        ) : !onQms ? (
          <button type="button" className="btn btn-warn full" onClick={() => void switchToQms()}>
            Switch to QMS Testnet
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary full"
            disabled={swapDisabled}
            onClick={() => void executeSwap()}
          >
            {busy ? "Swapping…" : `Swap ${from} → ${to}`}
          </button>
        )}

        {status && <p className="notice notice-ok" style={{ marginTop: 14 }}>{status}</p>}
        <TxLinks txs={txs} />
        {error && (
          <p className="notice notice-error" role="alert" style={{ marginTop: 14 }}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
