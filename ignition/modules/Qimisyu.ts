import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { isAddress, parseEther } from "viem";

/**
 * QIMISYU deployment module (Hardhat Ignition).
 *
 * Deploys QimisyuMarketplace + QimisyuCollection ("Qimisyu Genesis") with the
 * deployer account (index 0) as initial fee recipient / royalty receiver /
 * treasury / owner.
 *
 * Optional post-deploy handover, decided by environment at deploy time:
 * - OWNER_ADDRESS=0x...  -> setFee(200, owner), setRoyalty(owner, 500),
 *   setTreasury(owner), then transferOwnership(owner) on BOTH contracts
 *   (in that order; ownership transfer is always last because the other
 *   calls are onlyOwner).
 * - OPEN_PUBLIC_MINT=true -> setPhase(2) (Public) before any ownership
 *   transfer. Without it the mint phase stays Closed.
 * - OWNER_ADDRESS empty -> handover is skipped and the deployer stays owner;
 *   run `npm run post-deploy:qms` later once the owner address is known.
 *
 * Set these env vars BEFORE the first deploy run: changing them afterwards
 * changes the module and Ignition will refuse to resume the same deployment.
 * Module parameters can be overridden with an Ignition parameters file, e.g.
 *   npx hardhat ignition deploy ignition/modules/Qimisyu.ts \
 *     --network qmsTestnet --parameters ignition/parameters.json
 */
export default buildModule("QimisyuModule", (m) => {
  const deployer = m.getAccount(0);

  const maxSupply = m.getParameter("maxSupply", 1000n);
  const mintPrice = m.getParameter("mintPrice", parseEther("0.5"));
  const maxPerWallet = m.getParameter("maxPerWallet", 5n);
  const royaltyBps = m.getParameter("royaltyBps", 500n);

  const marketplace = m.contract("QimisyuMarketplace", [deployer]);

  const collection = m.contract("QimisyuCollection", [
    "Qimisyu Genesis",
    "QGEN",
    maxSupply,
    mintPrice,
    maxPerWallet,
    deployer, // royalty receiver (initially; handed over below if OWNER_ADDRESS set)
    royaltyBps,
    deployer, // treasury (initially)
  ]);

  const ownerAddress = process.env.OWNER_ADDRESS?.trim();
  const openPublicMint =
    (process.env.OPEN_PUBLIC_MINT ?? "false").toLowerCase() === "true";

  // Track the latest call per contract so calls execute in a safe order.
  let lastMarketplaceCall: typeof marketplace | ReturnType<typeof m.call> =
    marketplace;
  let lastCollectionCall: typeof collection | ReturnType<typeof m.call> =
    collection;

  if (ownerAddress) {
    if (!isAddress(ownerAddress)) {
      throw new Error(`OWNER_ADDRESS is not a valid address: ${ownerAddress}`);
    }

    lastMarketplaceCall = m.call(marketplace, "setFee", [200n, ownerAddress], {
      id: "MarketplaceSetFeeToOwner",
      after: [lastMarketplaceCall],
    });
    lastCollectionCall = m.call(
      collection,
      "setRoyalty",
      [ownerAddress, royaltyBps],
      { id: "CollectionSetRoyaltyToOwner", after: [lastCollectionCall] },
    );
    lastCollectionCall = m.call(collection, "setTreasury", [ownerAddress], {
      id: "CollectionSetTreasuryToOwner",
      after: [lastCollectionCall],
    });
  } else {
    console.log(
      "[QimisyuModule] OWNER_ADDRESS not set: skipping ownership handover, " +
        "deployer remains owner/fee recipient/royalty receiver/treasury. " +
        "Run `npm run post-deploy:qms` later to hand over.",
    );
  }

  if (openPublicMint) {
    // Phase.Public = 2. Must run while the deployer is still owner.
    lastCollectionCall = m.call(collection, "setPhase", [2], {
      id: "CollectionOpenPublicMint",
      after: [lastCollectionCall],
    });
  }

  if (ownerAddress) {
    m.call(marketplace, "transferOwnership", [ownerAddress], {
      id: "MarketplaceTransferOwnership",
      after: [lastMarketplaceCall],
    });
    m.call(collection, "transferOwnership", [ownerAddress], {
      id: "CollectionTransferOwnership",
      after: [lastCollectionCall],
    });
  }

  return { marketplace, collection };
});
