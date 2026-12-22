// Restore QIMISYU tUSDC pool spot to the reference spot (Mad, 2026-12-22),
// then deepen both pools with the deployer's remaining QMS.
import { createPublicClient, createWalletClient, http, parseEther, formatUnits, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = "https://rpc.testnet.qms.finance";
const chain = { id: 19480, name: "QMS Testnet", nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const AMM = "0xADb55eE3FbD96c302d2D4Be1109cEBa238BC5A61" as const;
const WQMS = "0xcf6888b9351A8e5DC865086043C25413Fdaf2143" as const;
const POOLS = [
  { name: "tUSDC", token: "0xd2205e6bbbd26d5c0159ff5ff17fb981605359ea" as const, refPair: "0x4b27678442acd1c273dba99e250efdc6feebdb10" as const },
  { name: "tUSDT", token: "0x79575a8a7791f6e93c37f767bf54965c26e716af" as const, refPair: "0x9e8529d158e1fccf8fb4187c1c732e7aaf01ae98" as const },
];
const REF_WQMS = "0x9aa510295aC664A3d5A3182a3eFe959DE2B12c34";

const pairAbi = [
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [], outputs: [{ type: "uint112" }, { type: "uint112" }, { type: "uint32" }] },
] as const;
const erc20Abi = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;
const ammAbi = [
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "getAmountsOut", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address[]" }], outputs: [{ type: "uint256[]" }] },
  { type: "function", name: "swapExactTokensForETH", stateMutability: "nonpayable", inputs: [{ type: "uint256" }, { type: "uint256" }, { type: "address[]" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256[]" }] },
  { type: "function", name: "addLiquidityETH", stateMutability: "payable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }] },
] as const;

const pk = process.env.PRIVATE_KEY;
if (!pk) throw new Error("PRIVATE_KEY missing");
const account = privateKeyToAccount(pk.startsWith("0x") ? (pk as `0x${string}`) : (`0x${pk}` as `0x${string}`));
const pub = createPublicClient({ chain, transport: http(RPC) });
const wallet = createWalletClient({ account, chain, transport: http(RPC) });
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

async function send(label: string, fn: () => Promise<`0x${string}`>) {
  const hash = await fn();
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(label, hash, receipt.status);
  if (receipt.status !== "success") throw new Error(label + " reverted");
}

async function refSpot(refPair: `0x${string}`): Promise<number> {
  const [token0, reserves] = await Promise.all([
    pub.readContract({ address: refPair, abi: pairAbi, functionName: "token0" }),
    pub.readContract({ address: refPair, abi: pairAbi, functionName: "getReserves" }),
  ]);
  const wqmsIs0 = token0.toLowerCase() === REF_WQMS.toLowerCase();
  const rW = Number(formatEther(wqmsIs0 ? reserves[0] : reserves[1]));
  const rS = Number(formatUnits(wqmsIs0 ? reserves[1] : reserves[0], 6));
  return rS / rW;
}

async function poolState(token: `0x${string}`) {
  const [rW, rS] = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getReserves", args: [WQMS, token] });
  return { rW, rS, qms: Number(formatEther(rW)), stable: Number(formatUnits(rS, 6)) };
}

// 1) Restore tUSDC spot via swap tUSDC -> QMS from deployer.
const usdc = POOLS[0];
const target = await refSpot(usdc.refPair);
let st = await poolState(usdc.token);
console.log("tUSDC pool before", st.qms, "QMS /", st.stable, "tUSDC | spot", (st.stable / st.qms).toFixed(6), "| ref spot", target.toFixed(6));
// Solve amountIn x (tUSDC): out y = Q*0.997x/(S+0.997x); want (S+x)/(Q-y) = target. Binary search.
let lo = 0, hi = 10;
for (let i = 0; i < 80; i++) {
  const x = (lo + hi) / 2;
  const y = (st.qms * 0.997 * x) / (st.stable + 0.997 * x);
  const spot = (st.stable + x) / (st.qms - y);
  if (spot < target) lo = x; else hi = x;
}
const amountIn = BigInt(Math.round(((lo + hi) / 2) * 1e6));
console.log("swap in", formatUnits(amountIn, 6), "tUSDC -> QMS");
await send("approve tUSDC", () => wallet.writeContract({ address: usdc.token, abi: erc20Abi, functionName: "approve", args: [AMM, amountIn] }));
await send("restore swap", () =>
  wallet.writeContract({ address: AMM, abi: ammAbi, functionName: "swapExactTokensForETH", args: [amountIn, 0n, [usdc.token, WQMS], account.address, deadline()] }),
);
st = await poolState(usdc.token);
console.log("tUSDC pool after restore", st.qms, "QMS /", st.stable, "tUSDC | spot", (st.stable / st.qms).toFixed(6));

// 2) Deepen both pools with deployer QMS, matched to current ratio.
const balance = await pub.getBalance({ address: account.address });
console.log("deployer QMS", formatEther(balance));
const perPool = parseEther("1.5");
for (const pool of POOLS) {
  const s = await poolState(pool.token);
  const tokenAmt = BigInt(Math.round(1.5 * (s.stable / s.qms) * 1e6));
  console.log("deepen", pool.name, "1.5 QMS +", formatUnits(tokenAmt, 6), pool.name);
  await send("approve " + pool.name, () => wallet.writeContract({ address: pool.token, abi: erc20Abi, functionName: "approve", args: [AMM, tokenAmt] }));
  await send("addLiquidity " + pool.name, () =>
    wallet.writeContract({ address: AMM, abi: ammAbi, functionName: "addLiquidityETH", args: [pool.token, tokenAmt, 0n, 0n, account.address, deadline()], value: perPool }),
  );
  const after = await poolState(pool.token);
  const quote = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getAmountsOut", args: [parseEther("0.1"), [WQMS, pool.token]] });
  console.log(pool.name, "final reserves", after.qms, "QMS /", after.stable, pool.name, "| spot 1 QMS =", (after.stable / after.qms).toFixed(6), "| quote 0.1 QMS =", formatUnits(quote[1], 6));
}
console.log("deployer QMS left", formatEther(await pub.getBalance({ address: account.address })));
