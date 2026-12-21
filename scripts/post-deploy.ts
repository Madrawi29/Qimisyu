/**
 * QIMISYU post-deploy handover (fallback path).
 *
 * The Ignition module (ignition/modules/Qimisyu.ts) already performs this
 * handover during deploy when OWNER_ADDRESS is set. Use this script only if
 * the contracts were deployed without OWNER_ADDRESS, or to open the public
 * mint later. It is idempotent-ish: steps already done are skipped.
 *
 * Prerequisites:
 *   - Contracts deployed: ignition/deployments/chain-19480/deployed_addresses.json
 *     (or MARKETPLACE_ADDRESS / COLLECTION_ADDRESS env overrides)
 *   - PRIVATE_KEY of the current owner (deployer), loaded from .env.deploy
 *     by `npm run post-deploy:qms` — never commit it, never print it.
 *   - OWNER_ADDRESS=0x... the wallet that should own both contracts and
 *     receive marketplace fees, royalties and mint proceeds.
 *   - OPEN_PUBLIC_MINT=true (optional) to setPhase(2) before handover.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  isAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const qmsTestnet = defineChain({
  id: 19480,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: [process.env.QMS_RPC_URL ?? "https://rpc.testnet.qms.finance"] } },
  blockExplorers: { default: { name: "QMSScan", url: "https://testnet.qmsscan.io" } },
});

function artifactAbi(name: string): Abi {
  const hardhatArtifact = join(root, "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  const solcArtifact = join(root, "contracts", "artifacts", `${name}.json`);
  const path = existsSync(hardhatArtifact) ? hardhatArtifact : solcArtifact;
  if (!existsSync(path)) {
    throw new Error(`Missing artifact for ${name}. Run "npm run hardhat:compile" first.`);
  }
  return JSON.parse(readFileSync(path, "utf8")).abi as Abi;
}

function deployedAddresses(): { marketplace: Address; collection: Address } {
  const fromEnv = {
    marketplace: process.env.MARKETPLACE_ADDRESS,
    collection: process.env.COLLECTION_ADDRESS,
  };
  if (fromEnv.marketplace && fromEnv.collection) {
    return {
      marketplace: fromEnv.marketplace as Address,
      collection: fromEnv.collection as Address,
    };
  }
  const path = join(
    root,
    "ignition",
    "deployments",
    "chain-19480",
    "deployed_addresses.json",
  );
  if (!existsSync(path)) {
    throw new Error(
      `No deployment found at ${path}. Deploy first (npm run deploy:qms) ` +
        "or set MARKETPLACE_ADDRESS and COLLECTION_ADDRESS.",
    );
  }
  const record = JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;
  const marketplace = record["QimisyuModule#QimisyuMarketplace"];
  const collection = record["QimisyuModule#QimisyuCollection"];
  if (!marketplace || !collection) {
    throw new Error(`Unexpected deployed_addresses.json contents: ${JSON.stringify(record)}`);
  }
  return { marketplace: marketplace as Address, collection: collection as Address };
}

async function main() {
  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error("PRIVATE_KEY env var is missing or malformed (expected in .env.deploy).");
  }
  const ownerAddress = process.env.OWNER_ADDRESS?.trim();
  if (!ownerAddress || !isAddress(ownerAddress)) {
    throw new Error("OWNER_ADDRESS env var must be the 0x... wallet that takes over ownership.");
  }
  const openPublicMint =
    (process.env.OPEN_PUBLIC_MINT ?? "false").toLowerCase() === "true";

  const account = privateKeyToAccount(privateKey as Hex);
  const publicClient = createPublicClient({ chain: qmsTestnet, transport: http() });
  const walletClient = createWalletClient({ account, chain: qmsTestnet, transport: http() });

  const chainId = await publicClient.getChainId();
  if (chainId !== 19480) throw new Error(`Unexpected chain id ${chainId}, expected 19480.`);

  const { marketplace, collection } = deployedAddresses();
  const marketplaceAbi = artifactAbi("QimisyuMarketplace");
  const collectionAbi = artifactAbi("QimisyuCollection");
  console.log(`Marketplace ${marketplace}\nCollection  ${collection}\nNew owner   ${ownerAddress}`);

  // QMS docs: +20% gas buffer on top of the estimate.
  async function send(label: string, request: Parameters<typeof walletClient.writeContract>[0]) {
    const gas = await publicClient.estimateContractGas({
      account,
      ...(request as object),
    } as never);
    const hash = await walletClient.writeContract({ ...request, gas: (gas * 120n) / 100n });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${label} reverted (${hash}).`);
    console.log(`${label}: ${hash}`);
  }

  async function read<T>(address: Address, abi: Abi, functionName: string): Promise<T> {
    return publicClient.readContract({ address, abi, functionName }) as Promise<T>;
  }

  const marketplaceOwner = await read<Address>(marketplace, marketplaceAbi, "owner");
  const collectionOwner = await read<Address>(collection, collectionAbi, "owner");
  const deployerIsOwner =
    marketplaceOwner.toLowerCase() === account.address.toLowerCase() &&
    collectionOwner.toLowerCase() === account.address.toLowerCase();
  if (!deployerIsOwner) {
    console.log(
      `Current owners: marketplace=${marketplaceOwner} collection=${collectionOwner}. ` +
        "Deployer is not owner of both; nothing to hand over from this wallet.",
    );
    return;
  }

  await send("marketplace.setFee(200, owner)", {
    address: marketplace,
    abi: marketplaceAbi,
    functionName: "setFee",
    args: [200n, ownerAddress],
  });
  await send("collection.setRoyalty(owner, 500)", {
    address: collection,
    abi: collectionAbi,
    functionName: "setRoyalty",
    args: [ownerAddress, 500n],
  });
  await send("collection.setTreasury(owner)", {
    address: collection,
    abi: collectionAbi,
    functionName: "setTreasury",
    args: [ownerAddress],
  });
  if (openPublicMint) {
    await send("collection.setPhase(2=Public)", {
      address: collection,
      abi: collectionAbi,
      functionName: "setPhase",
      args: [2],
    });
  }
  await send("marketplace.transferOwnership(owner)", {
    address: marketplace,
    abi: marketplaceAbi,
    functionName: "transferOwnership",
    args: [ownerAddress],
  });
  await send("collection.transferOwnership(owner)", {
    address: collection,
    abi: collectionAbi,
    functionName: "transferOwnership",
    args: [ownerAddress],
  });

  console.log("\nHandover complete. Frontend env (.env.local):");
  console.log(`NEXT_PUBLIC_QIMISYU_MARKETPLACE=${marketplace}`);
  console.log(`NEXT_PUBLIC_QIMISYU_GENESIS_COLLECTION=${collection}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
