/**
 * Local AMM verification (Hardhat in-process network, no real chain):
 *   npx hardhat run scripts/test-amm.ts
 * Deploys WQMS + tUSDC + tUSDT + AMM, then proves faucet, seeding
 * 2 QMS + 1 tUSDC, quote ≈ 0.5 tUSDC per QMS, swaps both ways,
 * token-token liquidity, and liquidity removal returning funds.
 */
import assert from "node:assert/strict";
import hre from "hardhat";
import { formatEther, formatUnits, parseEther, parseUnits, type Address } from "viem";

const { viem } = await hre.network.connect();
const [deployer, user] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient();
const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

const wqms = await viem.deployContract("QimisyuWQMS");
const tUsdc = await viem.deployContract("QimisyuTestToken", ["Qimisyu Test USDC", "tUSDC"]);
const tUsdt = await viem.deployContract("QimisyuTestToken", ["Qimisyu Test USDT", "tUSDT"]);
const amm = await viem.deployContract("QimisyuAMM", [wqms.address]);
console.log("deployed WQMS", wqms.address, "| tUSDC", tUsdc.address, "| tUSDT", tUsdt.address, "| AMM", amm.address);

// Faucet: 1,000 tUSDC + 1,000 tUSDT to deployer; cooldown blocks a 2nd claim.
await tUsdc.write.faucet();
await tUsdt.write.faucet();
assert.equal(await tUsdc.read.balanceOf([deployer.account.address]), parseUnits("1000", 6));
await assert.rejects(tUsdc.write.faucet(), /cooldown/);
console.log("faucet ok: 1000 tUSDC + 1000 tUSDT, second claim blocked by cooldown");

// Seed QMS/tUSDC pool: 2 QMS + 1 tUSDC (price 1 QMS = 0.5 tUSDC).
await tUsdc.write.approve([amm.address, parseUnits("1", 6)]);
await amm.write.addLiquidityETH(
  [tUsdc.address, parseUnits("1", 6), 0n, 0n, deployer.account.address, deadline],
  { value: parseEther("2") },
);
const [reserveQms, reserveUsdc] = await amm.read.getReserves([wqms.address, tUsdc.address]);
assert.equal(reserveQms, parseEther("2"));
assert.equal(reserveUsdc, parseUnits("1", 6));
const shares = await amm.read.sharesOf([wqms.address, tUsdc.address, deployer.account.address]);
console.log(
  `seeded pool: reserves ${formatEther(reserveQms)} QMS / ${formatUnits(reserveUsdc, 6)} tUSDC, LP shares ${shares}`,
);

// Quote 1 QMS -> tUSDC: spot 0.5, less 0.3% fee and price impact on a tiny pool.
const amounts = await amm.read.getAmountsOut([parseEther("1"), [wqms.address, tUsdc.address]]);
const quoted = amounts[1];
console.log(`quote 1 QMS -> ${formatUnits(quoted, 6)} tUSDC (spot 0.5 before fee/impact)`);
assert.ok(quoted < parseUnits("0.5", 6) && quoted > parseUnits("0.3", 6));

// Swap 0.1 QMS -> tUSDC as user; balance must increase by exactly the quote.
const userUsdcBefore = await tUsdc.read.balanceOf([user.account.address]);
const swapQuote = (await amm.read.getAmountsOut([parseEther("0.1"), [wqms.address, tUsdc.address]]))[1];
await amm.write.swapExactETHForTokens(
  [swapQuote, [wqms.address, tUsdc.address], user.account.address, deadline],
  { account: user.account, value: parseEther("0.1") },
);
const userUsdcAfter = await tUsdc.read.balanceOf([user.account.address]);
assert.equal(userUsdcAfter - userUsdcBefore, swapQuote);
console.log(`swap 0.1 QMS -> ${formatUnits(swapQuote, 6)} tUSDC received exactly`);

// Swap back half of it tUSDC -> QMS.
const backIn = swapQuote / 2n;
const backQuote = (await amm.read.getAmountsOut([backIn, [tUsdc.address, wqms.address]]))[1];
await tUsdc.write.approve([amm.address, backIn], { account: user.account });
const userQmsBefore = await publicClient.getBalance({ address: user.account.address });
const backHash = await amm.write.swapExactTokensForETH(
  [backIn, backQuote, [tUsdc.address, wqms.address], user.account.address, deadline],
  { account: user.account },
);
const backReceipt = await publicClient.waitForTransactionReceipt({ hash: backHash });
const userQmsAfter = await publicClient.getBalance({ address: user.account.address });
const gasCost = backReceipt.gasUsed * backReceipt.effectiveGasPrice;
assert.equal(userQmsAfter - userQmsBefore + gasCost, backQuote);
console.log(`swap back ${formatUnits(backIn, 6)} tUSDC -> ${formatEther(backQuote)} QMS received exactly (net of gas)`);

// Token-token pool: addLiquidity tUSDC/tUSDT 100 + 100, then multi-hop quote.
await tUsdc.write.approve([amm.address, parseUnits("100", 6)]);
await tUsdt.write.approve([amm.address, parseUnits("100", 6)]);
await amm.write.addLiquidity([
  tUsdc.address, tUsdt.address,
  parseUnits("100", 6), parseUnits("100", 6), 0n, 0n,
  deployer.account.address, deadline,
]);
const hopQuote = await amm.read.getAmountsOut([
  parseEther("0.1"),
  [wqms.address, tUsdc.address, tUsdt.address],
]);
console.log(`multi-hop quote 0.1 QMS -> tUSDC -> ${formatUnits(hopQuote[2], 6)} tUSDT`);
assert.ok(hopQuote[2] > 0n);

// Remove all QMS/tUSDC liquidity: funds come back (minus locked minimum + swap drift).
const lpShares = await amm.read.sharesOf([wqms.address, tUsdc.address, deployer.account.address]);
const deployerUsdcBefore = await tUsdc.read.balanceOf([deployer.account.address]);
const deployerQmsBefore = await publicClient.getBalance({ address: deployer.account.address });
const removeHash = await amm.write.removeLiquidityETH([
  tUsdc.address, lpShares, 0n, 0n, deployer.account.address, deadline,
]);
const removeReceipt = await publicClient.waitForTransactionReceipt({ hash: removeHash });
const usdcReturned = (await tUsdc.read.balanceOf([deployer.account.address])) - deployerUsdcBefore;
const qmsReturned =
  (await publicClient.getBalance({ address: deployer.account.address })) -
  deployerQmsBefore +
  removeReceipt.gasUsed * removeReceipt.effectiveGasPrice;
console.log(`removed liquidity: returned ${formatEther(qmsReturned)} QMS + ${formatUnits(usdcReturned, 6)} tUSDC`);
assert.ok(qmsReturned > parseEther("1.9") && usdcReturned > parseUnits("0.9", 6));
assert.equal(await amm.read.sharesOf([wqms.address, tUsdc.address, deployer.account.address]), 0n);

// Ownership transfer sanity (handover path used by Ignition).
await amm.write.transferOwnership([user.account.address]);
assert.equal((await amm.read.owner()).toLowerCase(), user.account.address.toLowerCase());
console.log("ownership transfer ok");

console.log("\nALL AMM CHECKS PASSED");
