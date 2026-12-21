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
  /** Estimated price impact in percent (vs a tiny reference trade). */
  priceImpactPct: number;
}

export async function getQuote(
  from: SwapTokenSymbol,
  to: SwapTokenSymbol,
  amountInHuman: string,
): Promise<Quote> {
  const fromToken = SWAP_TOKENS[from];
  const toToken = SWAP_TOKENS[to];
  const amountIn = parseUnits(amountInHuman, fromToken.decimals);
  if (amountIn <= 0n) throw new Error("Amount must be greater than zero.");
  const path = swapPath(from, to);

  const amounts = await publicClient.readContract({
    address: QWAP.router,
    abi: qwapRouterAbi,
    functionName: "getAmountsOut",
    args: [amountIn, path],
  });
  const amountOut = amounts[amounts.length - 1];

  // Price impact: compare effective rate against a tiny reference trade.
  let priceImpactPct = 0;
  try {
    const refIn = parseUnits("0.001", fromToken.decimals);
    const refAmounts = await publicClient.readContract({
      address: QWAP.router,
      abi: qwapRouterAbi,
      functionName: "getAmountsOut",
      args: [refIn, path],
    });
    const refOut = refAmounts[refAmounts.length - 1];
    const rate = Number(formatUnits(amountOut, toToken.decimals)) / Number(amountInHuman);
    const refRate =
      Number(formatUnits(refOut, toToken.decimals)) / Number(formatUnits(refIn, fromToken.decimals));
    if (refRate > 0) priceImpactPct = Math.max(0, (1 - rate / refRate) * 100);
  } catch {
    priceImpactPct = 0;
  }

  return {
    amountIn,
    amountOut,
    amountOutFormatted: formatUnits(amountOut, toToken.decimals),
    rate: Number(formatUnits(amountOut, toToken.decimals)) / Number(amountInHuman),
    priceImpactPct,
  };
}

/** Live QMS price in test USDC from QWAP (read-only, no wallet needed). */
export async function getQmsPriceUsdc(): Promise<number> {
  const quote = await getQuote("QMS", "USDC", "1");
  return quote.rate;
}

export function applySlippage(amountOut: bigint, slippagePct: number): bigint {
  const bps = BigInt(Math.round(slippagePct * 100));
  return (amountOut * (10_000n - bps)) / 10_000n;
}
