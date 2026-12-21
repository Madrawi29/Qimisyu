// Replace tUSDC/tUSDT with no-faucet fixed-supply tokens (Mad, 2026-12-22):
// pull liquidity from old pools, deploy new tokens, seed new pools at the
// reference spot price, hand ownership to Mad. Users get tUSDC/tUSDT only
// by swapping QMS, like a regular DEX.
import { createPublicClient, createWalletClient, http, parseEther, formatUnits, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import artifact from "../artifacts/contracts/QimisyuTestToken.sol/QimisyuTestToken.json" with { type: "json" };

const RPC = "https://rpc.testnet.qms.finance";
const chain = { id: 19480, name: "QMS Testnet", nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const AMM = "0xADb55eE3FbD96c302d2D4Be1109cEBa238BC5A61" as const;
const WQMS = "0xcf6888b9351A8e5DC865086043C25413Fdaf2143" as const;
const OWNER = "0x8cf56406f36024d1e52e6bc74cc099e68bfced00" as const;
const OLD = [
  { name: "tUSDC", token: "0x3243Ba4AedD15BdA54E9265CA72c786FE2e8c872" as const, refPair: "0x4b27678442acd1c273dba99e250efdc6feebdb10" as const },
  { name: "tUSDT", token: "0x7C7CDa0088dBDCd0bA0250e72A2229E09b9033B3" as const, refPair: "0x9e8529d158e1fccf8fb4187c1c732e7aaf01ae98" as const },
];
const REF_WQMS = "0x9aa510295aC664A3d5A3182a3eFe959DE2B12c34";

const pairAbi = [
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [], outputs: [{ type: "uint112" }, { type: "uint112" }, { type: "uint32" }] },
] as const;
const erc20Abi = [
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "transferOwnership", stateMutability: "nonpayable", inputs: [{ type: "address" }], outputs: [] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;
const ammAbi = [
  { type: "function", name: "sharesOf", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "removeLiquidityETH", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "addLiquidityETH", stateMutability: "payable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "getReserves", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }, { type: "uint256" }] },
  { type: "function", name: "getAmountsOut", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address[]" }], outputs: [{ type: "uint256[]" }] },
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
  return receipt;
}

for (const pool of OLD) {
  const shares = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "sharesOf", args: [WQMS, pool.token, account.address] });
  console.log("old", pool.name, "LP shares", shares.toString());
  if (shares > 0n) {
    await send("remove old " + pool.name, () =>
      wallet.writeContract({ address: AMM, abi: ammAbi, functionName: "removeLiquidityETH", args: [pool.token, shares, 0n, 0n, account.address, deadline()] }),
    );
  }
}
console.log("deployer QMS after pull", formatEther(await pub.getBalance({ address: account.address })));

const SEED_QMS = parseEther("4");
for (const pool of OLD) {
  const label = pool.name === "tUSDC" ? "Qimisyu Test USDC" : "Qimisyu Test USDT";
  const hash = await wallet.deployContract({ abi: artifact.abi as never, bytecode: artifact.bytecode as `0x${string}`, args: [label, pool.name] as never });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  const token = receipt.contractAddress!;
  console.log("NEW", pool.name, token, "deploy tx", hash);

  const [token0, reserves] = await Promise.all([
    pub.readContract({ address: pool.refPair, abi: pairAbi, functionName: "token0" }),
    pub.readContract({ address: pool.refPair, abi: pairAbi, functionName: "getReserves" }),
  ]);
  const wqmsIs0 = token0.toLowerCase() === REF_WQMS.toLowerCase();
  const reserveWqms = wqmsIs0 ? reserves[0] : reserves[1];
  const reserveStable = wqmsIs0 ? reserves[1] : reserves[0];
  const seedStable = (SEED_QMS * reserveStable) / reserveWqms;
  console.log(pool.name, "ref spot 1 QMS =", formatUnits((parseEther("1") * reserveStable) / reserveWqms, 6), "| seed 4 QMS +", formatUnits(seedStable, 6));

  await send(pool.name + " approve", () => wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [AMM, seedStable] }));
  await send(pool.name + " seed", () =>
    wallet.writeContract({ address: AMM, abi: ammAbi, functionName: "addLiquidityETH", args: [token, seedStable, 0n, 0n, account.address, deadline()], value: SEED_QMS }),
  );
  await send(pool.name + " ownership to Mad", () => wallet.writeContract({ address: token, abi: erc20Abi, functionName: "transferOwnership", args: [OWNER] }));

  const [rW, rS] = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getReserves", args: [WQMS, token] });
  const quote = await pub.readContract({ address: AMM, abi: ammAbi, functionName: "getAmountsOut", args: [parseEther("0.1"), [WQMS, token]] });
  console.log(pool.name, "reserves", formatEther(rW), "QMS /", formatUnits(rS, 6), "| spot 1 QMS =", formatUnits((parseEther("1") * rS) / rW, 6), "| quote 0.1 QMS =", formatUnits(quote[1], 6), "| owner", await pub.readContract({ address: token, abi: erc20Abi, functionName: "owner" }), "| supply", formatUnits(await pub.readContract({ address: token, abi: erc20Abi, functionName: "totalSupply" }), 6));
}
console.log("deployer QMS left", formatEther(await pub.getBalance({ address: account.address })));
