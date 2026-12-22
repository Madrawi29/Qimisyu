/**
 * Local QimisyuProfiles verification (Hardhat in-process network, no real chain):
 *   npx hardhat run scripts/test-profiles.ts
 * Proves: set profile, duplicate name in different case rejected, rename
 * releases the old name (resolveName(old) == zero, someone else can claim
 * it), resolveName is case-insensitive, invalid names/avatar rejected,
 * same-name re-set only updates casing/avatar, pause blocks updates, and
 * ownership transfer.
 */
import assert from "node:assert/strict";
import hre from "hardhat";
import { getAddress, zeroAddress, type Address } from "viem";

const eqAddr = (a: Address, b: Address) => assert.equal(getAddress(a), getAddress(b));

const { viem } = await hre.network.connect();
const [deployer, alice, bob] = await viem.getWalletClients();

const profiles = await viem.deployContract("QimisyuProfiles");
console.log("deployed QimisyuProfiles", profiles.address);
eqAddr(await profiles.read.owner(), deployer.account.address);

// Empty state.
const [emptyName, emptyAvatar] = await profiles.read.getProfile([alice.account.address]);
assert.equal(emptyName, "");
assert.equal(emptyAvatar, "");
assert.equal(await profiles.read.hasProfile([alice.account.address]), false);
eqAddr(await profiles.read.resolveName(["nonexistent"]), zeroAddress);
console.log("empty state ok: blank profile, resolveName(nonexistent) = zero address");

// Alice claims "Mad_Cat" with an avatar.
await profiles.write.setProfile(["Mad_Cat", "ipfs://bafy-avatar"], { account: alice.account });
const [aliceName, aliceAvatar] = await profiles.read.getProfile([alice.account.address]);
assert.equal(aliceName, "Mad_Cat");
assert.equal(aliceAvatar, "ipfs://bafy-avatar");
assert.equal(await profiles.read.hasProfile([alice.account.address]), true);
assert.equal(await profiles.read.nameOf([alice.account.address]), "Mad_Cat");
eqAddr(await profiles.read.resolveName(["mad_cat"]), alice.account.address);
eqAddr(await profiles.read.resolveName(["MAD_CAT"]), alice.account.address);
console.log("set profile ok: Mad_Cat stored, resolveName case-insensitive");

// Bob cannot take the same name in any case.
await assert.rejects(
  profiles.write.setProfile(["mad_cat", ""], { account: bob.account }),
  /name taken/,
);
await assert.rejects(
  profiles.write.setProfile(["MAD_CAT", ""], { account: bob.account }),
  /name taken/,
);
console.log("duplicate name (different case) rejected");

// Invalid names and oversized avatar rejected.
for (const bad of ["ab", "a".repeat(21), "has space", "dash-name", "dot.name", "emoji🐱x", ""]) {
  await assert.rejects(
    profiles.write.setProfile([bad, ""], { account: bob.account }),
    /name (length|chars)/,
    `expected rejection for ${JSON.stringify(bad)}`,
  );
}
await assert.rejects(
  profiles.write.setProfile(["bob_ok", "x".repeat(513)], { account: bob.account }),
  /avatar too long/,
);
console.log("invalid names (short/long/space/dash/dot/emoji/empty) + avatar >512 rejected");

// Alice re-sets the same name with different casing + new avatar: allowed,
// display casing updates, ownership of the name is unchanged.
await profiles.write.setProfile(["MAD_cat", "https://example.com/a.png"], { account: alice.account });
const [recasedName, newAvatar] = await profiles.read.getProfile([alice.account.address]);
assert.equal(recasedName, "MAD_cat");
assert.equal(newAvatar, "https://example.com/a.png");
eqAddr(await profiles.read.resolveName(["mad_cat"]), alice.account.address);
console.log("same-name re-set ok: casing + avatar updated");

// Alice renames: old name is released and Bob can claim it.
await profiles.write.setProfile(["OrigamiCat", ""], { account: alice.account });
eqAddr(await profiles.read.resolveName(["mad_cat"]), zeroAddress);
eqAddr(await profiles.read.resolveName(["origamicat"]), alice.account.address);
await profiles.write.setProfile(["Mad_Cat", ""], { account: bob.account });
eqAddr(await profiles.read.resolveName(["MAD_CAT"]), bob.account.address);
console.log("rename ok: old name released, resolveName(old) empty, Bob claimed it");

// Pause blocks updates but not reads; only owner can pause/transfer.
await assert.rejects(profiles.write.setPaused([true], { account: alice.account }), /not owner/);
await profiles.write.setPaused([true]);
await assert.rejects(
  profiles.write.setProfile(["NewName", ""], { account: alice.account }),
  /paused/,
);
assert.equal(await profiles.read.nameOf([alice.account.address]), "OrigamiCat");
await profiles.write.setPaused([false]);
await profiles.write.setProfile(["OrigamiCat", "ipfs://back"], { account: alice.account });
console.log("pause ok: updates blocked while paused, reads unaffected");

await assert.rejects(profiles.write.transferOwnership([zeroAddress]), /zero address/);
await profiles.write.transferOwnership([alice.account.address]);
eqAddr(await profiles.read.owner(), alice.account.address);
await assert.rejects(profiles.write.setPaused([true]), /not owner/);
console.log("transferOwnership ok: owner moved, old owner locked out");

console.log("ALL QimisyuProfiles LOCAL TESTS PASSED");
