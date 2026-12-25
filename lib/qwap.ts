import { formatUnits, parseUnits, type Address } from "viem";
import { qwapRouterAbi } from "./abis";
import { QWAP, SWAP_TOKENS, publicClient, type SwapTokenSymbol } from "./config";

/** QWAP path for a pair. Native QMS routes through WQMS. */
export function swapPath(from: SwapTokenSymbol, to: SwapTokenSymbol): Address[] {
  const a = SWAP_TOKENS[from].pathAddress;
  const b = SWAP_TOKENS[to].pathAddress;
  if (from === "QMS" || to === "QMS") return [a, b];
  return [a, QWAP.wqms, b];
}

export interface Quote {
  amountIn: bigint;
  amountOut: bigint;
  /** Human-readable output amount. */
  amountOutFormatted: string;
  /** Effective rate: 1 unit of `from` = rate units of `to`. */
  rate: number;
  /**
   * Estimated price impact in percent (vs a tiny reference trade), or
   * null when it could not be calculated — the UI shows "—", never a
   * fabricated 0%.
   */
  priceImpactPct: number | null;
}

/** Plain decimal amount: digits with at most one dot, no sign/exponent. */
export const AMOUNT_PATTERN = /^\d*(\.\d*)?$/;

export function parseAmount(amountInHuman: string, decimals: number): bigint {
  const value = amountInHuman.trim();
  if (!AMOUNT_PATTERN.test(value) || value === "" || value === ".") {
    throw new Error("Enter a valid amount, for example 1.5");
  }
  const fraction = value.split(".")[1] ?? "";
  if (fraction.length > decimals) {
    throw new Error(`Too many decimal places (max ${decimals}).`);
  }
  const parsed = parseUnits(value, decimals);
  if (parsed <= 0n) throw new Error("Amount must be greater than zero.");
  return parsed;
}

export async function getQuote(
  from: SwapTokenSymbol,
  to: SwapTokenSymbol,
  amountInHuman: string,
): Promise<Quote> {
  const fromToken = SWAP_TOKENS[from];
  const toToken = SWAP_TOKENS[to];
  const amountIn = parseAmount(amountInHuman, fromToken.decimals);
  const path = swapPath(from, to);

  const amounts = await publicClient.readContract({
    address: QWAP.router,
    abi: qwapRouterAbi,
    functionName: "getAmountsOut",
    args: [amountIn, path],
  });
  const amountOut = amounts[amounts.length - 1];
  if (amountOut <= 0n) throw new Error("No liquidity for this pair or amount right now.");

  const rate =
    Number(formatUnits(amountOut, toToken.decimals)) /
    Number(formatUnits(amountIn, fromToken.decimals));

  // Price impact: compare effective rate against a tiny reference trade.
  let priceImpactPct: number | null = null;
  try {
    const refIn = parseUnits("0.001", fromToken.decimals);
    const refAmounts = await publicClient.readContract({
      address: QWAP.router,
      abi: qwapRouterAbi,
      functionName: "getAmountsOut",
      args: [refIn, path],
    });
    const refOut = refAmounts[refAmounts.length - 1];
    const refRate =
      Number(formatUnits(refOut, toToken.decimals)) / Number(formatUnits(refIn, fromToken.decimals));
    if (refRate > 0 && Number.isFinite(refRate) && Number.isFinite(rate)) {
      priceImpactPct = Math.max(0, (1 - rate / refRate) * 100);
    }
  } catch {
    priceImpactPct = null;
  }

  return {
    amountIn,
    amountOut,
    amountOutFormatted: formatUnits(amountOut, toToken.decimals),
    rate,
    priceImpactPct,
  };
}

/** Live QMS price in test USDC from QWAP (read-only, no wallet needed). */
export async function getQmsPriceUsdc(): Promise<number> {
  const quote = await getQuote("QMS", "USDC", "1");
  return quote.rate;
}

export const MAX_SLIPPAGE_PCT = 50;

/** Slippage must be a finite number between 0% and 50%. */
export function isValidSlippage(slippagePct: number): boolean {
  return Number.isFinite(slippagePct) && slippagePct >= 0 && slippagePct <= MAX_SLIPPAGE_PCT;
}

export function applySlippage(amountOut: bigint, slippagePct: number): bigint {
  if (!isValidSlippage(slippagePct)) {
    throw new Error(`Slippage must be between 0% and ${MAX_SLIPPAGE_PCT}%.`);
  }
  const bps = BigInt(Math.round(slippagePct * 100));
  return (amountOut * (10_000n - bps)) / 10_000n;
}
