import { formatUnits, parseUnits } from "viem";
import { qimisyuAmmAbi } from "./abis";
import { AMM_CONTRACTS, AMM_DEPLOYED, SWAP_TOKENS, publicClient, type SwapTokenSymbol } from "./config";
import type { Address } from "viem";

/** AMM path for a pair. Native QMS routes through WQMS; tUSDC<->tUSDT hops via WQMS. */
export function swapPath(from: SwapTokenSymbol, to: SwapTokenSymbol): Address[] {
  const a = SWAP_TOKENS[from].pathAddress;
  const b = SWAP_TOKENS[to].pathAddress;
  if (!a || !b || !AMM_CONTRACTS.wqms) throw new Error("AMM deploying");
  if (from === "QMS" || to === "QMS") return [a, b];
  return [a, AMM_CONTRACTS.wqms, b];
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
  if (!AMM_DEPLOYED) throw new Error("AMM deploying");
  const fromToken = SWAP_TOKENS[from];
  const toToken = SWAP_TOKENS[to];
  const amountIn = parseUnits(amountInHuman, fromToken.decimals);
  if (amountIn <= 0n) throw new Error("Amount must be greater than zero.");
  const path = swapPath(from, to);

  const amounts = await publicClient.readContract({
    address: AMM_CONTRACTS.amm!,
    abi: qimisyuAmmAbi,
    functionName: "getAmountsOut",
    args: [amountIn, path],
  });
  const amountOut = amounts[amounts.length - 1];

  // Price impact: compare effective rate against a tiny reference trade.
  let priceImpactPct = 0;
  try {
    const refIn = parseUnits("0.001", fromToken.decimals);
    const refAmounts = await publicClient.readContract({
      address: AMM_CONTRACTS.amm!,
      abi: qimisyuAmmAbi,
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

/** Live QMS price in tUSDC from the QIMISYU AMM (read-only). Throws until deployed+seeded. */
export async function getQmsPriceUsdc(): Promise<number> {
  const quote = await getQuote("QMS", "tUSDC", "1");
  return quote.rate;
}

export function applySlippage(amountOut: bigint, slippagePct: number): bigint {
  const bps = BigInt(Math.round(slippagePct * 100));
  return (amountOut * (10_000n - bps)) / 10_000n;
}
