/**
 * Local QimisyuRegistry verification (Hardhat in-process network, no real chain):
 *   npx hardhat run scripts/test-registry.ts
 * Proves: constructor owner is independent of the deployer (throwaway
 * deployer -> Mad pattern), register only by the collection's owner()
 * (registry owner included — no privileged path), duplicate/EOA/no-owner()/
 * oversized metadata rejected, updateMetadata follows current collection
 * ownership, featured only by registry owner, pagination clamping, registry
 * ownership transfer, and the full launch -> register -> mint -> list ->
 * buy -> offer flow with QimisyuCollection + QimisyuMarketplace.
 */
import assert from "node:assert/strict";
import hre from "hardhat";
import { getAddress, parseEther, zeroAddress, type Address } from "viem";

const eqAddr = (a: Address, b: Address) => assert.equal(getAddress(a), getAddress(b));

const { viem } = await hre.network.connect();
const [deployer, alice, bob, carol] = await viem.getWalletClients();

// Registry deployed by carol (throwaway) but owned by deployer (Mad role):
// ownership comes from the constructor arg, never from the deployer.
const registry = await viem.deployContract("QimisyuRegistry", [deployer.account.address], {
  account: carol.account,
});
console.log("deployed QimisyuRegistry", registry.address, "(deployer carol, owner deployer)");
eqAddr(await registry.read.owner(), deployer.account.address);

// Empty state.
assert.equal(await registry.read.totalCollections(), 0n);
assert.deepEqual(await registry.read.getCollections([0n, 10n]), []);
assert.equal(await registry.read.isRegistered([alice.account.address]), false);
const emptyEntry = await registry.read.getCollection([alice.account.address]);
eqAddr(emptyEntry.collection, zeroAddress);
assert.equal(emptyEntry.description, "");
console.log("empty state ok: total 0, page [], unregistered entry is zero struct");

// Alice launches a collection (she is its owner()).
const launch = (name: string, symbol: string, account: typeof alice.account) =>
  viem.deployContract(
    "QimisyuCollection",
    [name, symbol, 100n, parseEther("0.5"), 10n, account.address, 500n, account.address],
    { account },
  );
const cats = await launch("Origami Cats", "OCAT", alice.account);
eqAddr(await cats.read.owner(), alice.account.address);
console.log("launched Origami Cats", cats.address, "owner alice");

// Only the collection owner can register — not bob, and not even the
// registry owner (no privileged/genesis registration path exists).
await assert.rejects(
  registry.write.register([cats.address, "cats", ""], { account: bob.account }),
  /not collection owner/,
);
await assert.rejects(registry.write.register([cats.address, "cats", ""]), /not collection owner/);
console.log("register by non-owner and by registry owner both rejected");

// Invalid targets: zero address, EOA, contract without owner() (WQMS).
await assert.rejects(
  registry.write.register([zeroAddress, "", ""], { account: alice.account }),
  /zero address/,
);
await assert.rejects(
  registry.write.register([bob.account.address, "", ""], { account: bob.account }),
  /collection is not a contract/,
);
const wqms = await viem.deployContract("QimisyuWQMS", [], { account: alice.account });
await assert.rejects(
  registry.write.register([wqms.address, "", ""], { account: alice.account }),
  /collection has no owner\(\)/,
);
console.log("zero address / EOA / contract without owner() rejected with clear reasons");

// Oversized metadata rejected (512-byte caps).
await assert.rejects(
  registry.write.register([cats.address, "x".repeat(513), ""], { account: alice.account }),
  /description too long/,
);
await assert.rejects(
  registry.write.register([cats.address, "", "x".repeat(513)], { account: alice.account }),
  /bannerURI too long/,
);
console.log("description/bannerURI over 512 bytes rejected");

// Alice registers her collection: entry stored, never featured by default.
await registry.write.register([cats.address, "Sleeping origami cats", "ipfs://banner-cats"], {
  account: alice.account,
});
assert.equal(await registry.read.totalCollections(), 1n);
assert.equal(await registry.read.isRegistered([cats.address]), true);
const catsEntry = await registry.read.getCollection([cats.address]);
eqAddr(catsEntry.collection, cats.address);
eqAddr(catsEntry.registrant, alice.account.address);
assert.equal(catsEntry.description, "Sleeping origami cats");
assert.equal(catsEntry.bannerURI, "ipfs://banner-cats");
assert.equal(catsEntry.featured, false);
assert.ok(catsEntry.registeredAt > 0n);
const registeredEvents = await registry.getEvents.CollectionRegistered();
assert.equal(registeredEvents.length, 1);
eqAddr(registeredEvents[0].args.collection!, cats.address);
console.log("register ok: entry stored, featured=false, CollectionRegistered emitted");

// Duplicates rejected for owner and stranger alike.
await assert.rejects(
  registry.write.register([cats.address, "again", ""], { account: alice.account }),
  /already registered/,
);
await assert.rejects(
  registry.write.register([cats.address, "squat", ""], { account: bob.account }),
  /already registered/,
);
console.log("duplicate registration rejected");

// updateMetadata: only collection owner; unregistered collection rejected.
const dogs = await launch("Paper Dogs", "PDOG", bob.account);
await assert.rejects(
  registry.write.updateMetadata([dogs.address, "dogs", ""], { account: bob.account }),
  /collection not registered/,
);
await assert.rejects(
  registry.write.updateMetadata([cats.address, "hijack", ""], { account: bob.account }),
  /not collection owner/,
);
await registry.write.updateMetadata([cats.address, "Origami cats, updated", "ipfs://banner-v2"], {
  account: alice.account,
});
const updatedEntry = await registry.read.getCollection([cats.address]);
assert.equal(updatedEntry.description, "Origami cats, updated");
assert.equal(updatedEntry.bannerURI, "ipfs://banner-v2");
assert.equal(updatedEntry.registeredAt, catsEntry.registeredAt);
console.log("updateMetadata ok: owner-only, registeredAt unchanged");

// Featured is curation by the registry owner only — creators cannot
// feature themselves, and unregistered collections cannot be featured.
await assert.rejects(
  registry.write.setFeatured([cats.address, true], { account: alice.account }),
  /not owner/,
);
await assert.rejects(registry.write.setFeatured([dogs.address, true]), /collection not registered/);
await registry.write.setFeatured([cats.address, true]);
assert.equal((await registry.read.getCollection([cats.address])).featured, true);
console.log("setFeatured ok: registry owner only, featured=true");

// More registrations (bob, carol, alice again) for pagination.
await registry.write.register([dogs.address, "Paper dogs", ""], { account: bob.account });
const birds = await launch("Folded Birds", "FBIRD", carol.account);
await registry.write.register([birds.address, "Folded birds", ""], { account: carol.account });
const frogs = await launch("Jumping Frogs", "JFROG", alice.account);
await registry.write.register([frogs.address, "Jumping frogs", ""], { account: alice.account });
assert.equal(await registry.read.totalCollections(), 4n);

const page1 = await registry.read.getCollections([0n, 2n]);
const page2 = await registry.read.getCollections([2n, 2n]);
assert.deepEqual(
  [...page1, ...page2].map((e) => getAddress(e.collection)),
  [cats, dogs, birds, frogs].map((c) => getAddress(c.address)),
);
const tail = await registry.read.getCollections([3n, 10n]); // limit clamped
assert.equal(tail.length, 1);
eqAddr(tail[0].collection, frogs.address);
assert.deepEqual(await registry.read.getCollections([4n, 10n]), []); // offset at end
assert.deepEqual(await registry.read.getCollections([100n, 5n]), []); // offset past end
assert.deepEqual(await registry.read.getCollections([0n, 0n]), []); // zero limit
const all = await registry.read.getCollections([0n, await registry.read.totalCollections()]);
assert.equal(all.length, 4);
assert.equal(all[0].featured, true);
assert.equal(all[1].featured, false);
console.log("pagination ok: [0,2)+[2,2) in order, tail clamped, empty pages for bad offset/limit");

// Metadata rights follow CURRENT collection ownership: alice hands Frogs to
// bob, then alice can no longer update it but bob can (registrant stays alice).
await frogs.write.transferOwnership([bob.account.address], { account: alice.account });
await assert.rejects(
  registry.write.updateMetadata([frogs.address, "alice again", ""], { account: alice.account }),
  /not collection owner/,
);
await registry.write.updateMetadata([frogs.address, "Frogs, now bob's", ""], { account: bob.account });
const frogsEntry = await registry.read.getCollection([frogs.address]);
assert.equal(frogsEntry.description, "Frogs, now bob's");
eqAddr(frogsEntry.registrant, alice.account.address);
console.log("collection ownership transfer ok: update rights move, registrant is historical");

// Full flow on the registered Cats collection: mint -> list -> buy -> offer.
const marketplace = await viem.deployContract("QimisyuMarketplace", [deployer.account.address]);
await cats.write.setPhase([2], { account: alice.account }); // Phase.Public
await cats.write.mint([2n, []], { account: bob.account, value: parseEther("1") });
eqAddr(await cats.read.ownerOf([1n]), bob.account.address);
eqAddr(await cats.read.ownerOf([2n]), bob.account.address);
console.log("mint ok: bob minted #1 and #2 for 1 QMS total");

// Bob lists #1 for 2 QMS, carol buys it.
await cats.write.approve([marketplace.address, 1n], { account: bob.account });
await marketplace.write.list([cats.address, 1n, parseEther("2")], { account: bob.account });
await marketplace.write.buy([cats.address, 1n], { account: carol.account, value: parseEther("2") });
eqAddr(await cats.read.ownerOf([1n]), carol.account.address);
console.log("list+buy ok: #1 bob -> carol for 2 QMS");

// Carol offers 1.5 QMS escrowed on #2, bob accepts.
await marketplace.write.makeOffer([cats.address, 2n], { account: carol.account, value: parseEther("1.5") });
await cats.write.approve([marketplace.address, 2n], { account: bob.account });
await marketplace.write.acceptOffer([cats.address, 2n, carol.account.address], { account: bob.account });
eqAddr(await cats.read.ownerOf([2n]), carol.account.address);
const offerAfter = await marketplace.read.offers([cats.address, 2n, carol.account.address]);
assert.equal(offerAfter[1], false);
console.log("offer ok: 1.5 QMS escrowed offer accepted, #2 bob -> carol, offer cleared");

// Discovery check: the collection carol just traded is the featured first
// entry any frontend enumerating the registry would find.
const discovered = await registry.read.getCollections([0n, 10n]);
eqAddr(discovered[0].collection, cats.address);
assert.equal(discovered[0].featured, true);
console.log("discovery ok: traded collection is registry entry #0, featured");

// Registry ownership transfer: only owner, no zero address, old owner out.
await assert.rejects(
  registry.write.transferOwnership([carol.account.address], { account: alice.account }),
  /not owner/,
);
await assert.rejects(registry.write.transferOwnership([zeroAddress]), /zero address/);
await registry.write.transferOwnership([carol.account.address]);
eqAddr(await registry.read.owner(), carol.account.address);
await assert.rejects(registry.write.setFeatured([cats.address, false]), /not owner/);
await registry.write.setFeatured([cats.address, false], { account: carol.account });
assert.equal((await registry.read.getCollection([cats.address])).featured, false);
console.log("transferOwnership ok: owner moved, old owner locked out, new owner curates");

console.log("ALL QimisyuRegistry LOCAL TESTS PASSED");
