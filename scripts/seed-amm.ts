// Seed QIMISYU AMM pools at the same spot price as the reference DEX pools.
// Reads reference pair reserves on-chain, then seeds 4 QMS per pool.
import { createPublicClient, createWalletClient, http, parseEther, formatUnits, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = "https://rpc.testnet.qms.finance";
const chain = { id: 19480, name: "QMS Testnet", nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;

const AMM = "0xADb55eE3FbD96c302d2D4Be1109cEBa238BC5A61" as const;
const WQMS = "0xcf6888b9351A8e5DC865086043C25413Fdaf2143" as const;
const OWNER = "0x8cf56406f36024d1e52e6bc74cc099e68bfced00" as const;

const POOLS = [
  { name: "tUSDC", token: "0x3243Ba4AedD15BdA54E9265CA72c786FE2e8c872" as const, refPair: "0x4b27678442acd1c273dba99e250efdc6feebdb10" as const, refWqms: "0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34" },
  { name: "tUSDT", token: "0x7C7CDa0088dBDCd0bA0250e72A2229E09b9033B3" as const, refPair: "0x9e8529d158e1fccf8fb4187c1c732e7aaf01ae98" as const, refWqms: "0x9AA510295aC664A3d5A3182a3eFe959DE2B12c34" },
];

const pairAbi = [
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [], outputs: [{ type: "uint112" }, { type: "uint112" }, { type: "uint32" }] },
] as const;
const erc20Abi = [
  { type: "function", name: "faucet", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;
const ammAbi = [
  { type: "function", name: "addLiquidityETH", stateMutability: "payable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "getAmountsOut", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address[]" }], outputs: [{ type: "uint256[]" }] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

const pk = process.env.PRIVATE_KEY;
if (!pk) throw new Error("PRIVATE_KEY missing (run via run-with-deploy-env)");
const account = privateKeyToAccount(pk.startsWith("0x") ? (pk as `0x${string}`) : (`0x${pk}` as `0x${string}`));
const pub = createPublicClient({ chain, transport: http(RPC) });
const wallet = createWalletClient({ account, chain, transport: http(RPC) });

async function send(label: string, fn: () => Promise<`0x${string}`>) {
  const hash = await fn();
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(label, hash, receipt.status);
  if (receipt.status !== "success") throw new Error(label + " reverted");
  return hash;
}

const SEED_QMS = parseEther("4");
for (const pool of POOLS) {
  const [token0, reserves] = await Promise.all([
    pub.readContract({ address: pool.refPair, abi: pairAbi, functionName: "token0" }),
    pub.readContract({ address: pool.refPair, abi: pairAbi, functionName: "getReserves" }),
  ]);
  const wqmsIs0 = token0.toLowerCase() === pool.refWqms.toLowerCase();
  const reserveWqms = wqmsIs0 ? reserves[0] : reserves[1];
  const reserveStable = wqmsIs0 ? reserves[1] : reserves[0];
  // spot price stable per 1 QMS, scaled: seedStable = SEED_QMS * reserveStable / reserveWqms
  const seedStable = (SEED_QMS * reserveStable) / reserveWqms;
  console.log(pool.name, "ref spot 1 QMS =", formatUnits((parseEther("1") * reserveStable) / reserveWqms, 6), "| seed", formatEther(SEED_QMS), "QMS +", formatUnits(seedStable, 6), pool.name);

  await send(pool.name + " faucet", () => wallet.writeContract({ address: pool.token, abi: erc20Abi, functionName: "faucet" }));
  await send(pool.name + " approve", () => wallet.writeContract({ address: pool.token, abi: erc20Abi, functionName: "approve", args: [AMM, seedStable] }));
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  await send(pool.name + " addLiquidityETH", () =>
    wallet.writeContract({ address: AMM, abi: ammAbi, functionName: "addLiquidityETH", args: [pool.token, seedStable, 0n, 0n, account.address, deadline], value: SEED_QMS }),
  );
  const [rW, rS] = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getReserves", args: [WQMS, pool.token] });
  const quote = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getAmountsOut", args: [parseEther("1"), [WQMS, pool.token]] });
  console.log(pool.name, "pool reserves WQMS", formatEther(rW), pool.name, formatUnits(rS, 6), "| spot 1 QMS =", formatUnits((parseEther("1") * rS) / rW, 6), "| quote sell 1 QMS =", formatUnits(quote[1], 6));
}

console.log("AMM owner", await pub.readContract({ address: AMM, abi: ammAbi, functionName: "owner" }), "expected", OWNER);
for (const pool of POOLS) {
  console.log(pool.name, "owner", await pub.readContract({ address: pool.token, abi: erc20Abi, functionName: "owner" }));
}
console.log("deployer QMS left", formatEther(await pub.getBalance({ address: account.address })));
