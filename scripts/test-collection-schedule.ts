/**
 * Local scheduled-launch verification (Hardhat in-process network):
 *   npx hardhat run scripts/test-collection-schedule.ts
 * Proves: a future mintStartsAt blocks mint even in Public phase, mint
 * opens automatically once chain time reaches it, the owner can
 * reschedule/clear, and non-owners cannot touch the schedule.
 */
import assert from "node:assert/strict";
import hre from "hardhat";
import { parseEther } from "viem";

const { viem } = await hre.network.connect();
const [alice, bob] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient();

const collection = await viem.deployContract(
  "QimisyuCollection",
  ["Scheduled Cats", "SCAT", 100n, parseEther("0.5"), 10n, alice.account.address, 500n, alice.account.address],
  { account: alice.account },
);
assert.equal(await collection.read.mintStartsAt(), 0n);
await collection.write.setPhase([2], { account: alice.account }); // Public

const now = Number((await publicClient.getBlock()).timestamp);
const startsAt = BigInt(now + 4);
await collection.write.setMintStartsAt([startsAt], { account: alice.account });
assert.equal(await collection.read.mintStartsAt(), startsAt);
console.log("schedule set ok: mintStartsAt =", startsAt.toString());

// Non-owner cannot reschedule.
await assert.rejects(
  collection.write.setMintStartsAt([0n], { account: bob.account }),
  /not owner/,
);
console.log("non-owner reschedule rejected");

// Mint before the scheduled time reverts even though phase is Public.
await assert.rejects(
  collection.write.mint([1n, []], { account: bob.account, value: parseEther("0.5") }),
  /mint not started/,
);
assert.equal(await collection.read.totalSupply(), 0n);
console.log("mint before schedule rejected: mint not started");

// Wait for chain time to reach the schedule; no owner action needed.
await new Promise((resolve) => setTimeout(resolve, 4500));
await collection.write.mint([1n, []], { account: bob.account, value: parseEther("0.5") });
assert.equal(await collection.read.totalSupply(), 1n);
console.log("mint after schedule ok: opened automatically");

// Owner can push a new future schedule (mint blocks again) and clear it.
const later = BigInt(Number((await publicClient.getBlock()).timestamp) + 3600);
await collection.write.setMintStartsAt([later], { account: alice.account });
await assert.rejects(
  collection.write.mint([1n, []], { account: bob.account, value: parseEther("0.5") }),
  /mint not started/,
);
await collection.write.setMintStartsAt([0n], { account: alice.account });
assert.equal(await collection.read.mintStartsAt(), 0n);
await collection.write.mint([1n, []], { account: bob.account, value: parseEther("0.5") });
assert.equal(await collection.read.totalSupply(), 2n);
console.log("reschedule + clear ok");

console.log("ALL QimisyuCollection SCHEDULE LOCAL TESTS PASSED");
