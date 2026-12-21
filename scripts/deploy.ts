/**
 * Deploy QIMISYU contracts to QMS Testnet.
 *
 * Prerequisites:
 *   1. npm run compile
 *   2. A throwaway testnet wallet funded from https://faucet.testnet.qms.finance
 *      (10 QMS per request). NEVER use a wallet holding real funds.
 *   3. PRIVATE_KEY in the environment (see .env.example). Never commit it.
 *
 * Usage: PRIVATE_KEY=0x... npm run deploy:qms
 * Writes deployments/qms-testnet.json and prints the NEXT_PUBLIC_* lines to
 * paste into .env.local. Re-running deploys fresh contracts, which is the
 * intended recovery path if the testnet resets again.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseEther,
  type Abi,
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

function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const path = join(root, "contracts", "artifacts", `${name}.json`);
  if (!existsSync(path)) {
    throw new Error(`Missing ${path}. Run "npm run compile" first.`);
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

async function main() {
  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error(
      "PRIVATE_KEY env var is missing or malformed. Use a throwaway QMS testnet wallet funded from the faucet.",
    );
  }
  const account = privateKeyToAccount(privateKey as Hex);
  const publicClient = createPublicClient({ chain: qmsTestnet, transport: http() });
  const walletClient = createWalletClient({ account, chain: qmsTestnet, transport: http() });

  const chainId = await publicClient.getChainId();
  if (chainId !== 19480) throw new Error(`Unexpected chain id ${chainId}, expected 19480 (QMS Testnet).`);
  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Deployer ${account.address} balance ${balance} wei`);
  if (balance === 0n) {
    throw new Error("Deployer has 0 QMS. Fund it at https://faucet.testnet.qms.finance first.");
  }

  // QMS docs: gas estimates can be tight when the network is busy; add a
  // 20% buffer on top of the estimate for every deployment/call.
  async function send(fn: (gas: bigint) => Promise<Hex>, estimate: () => Promise<bigint>) {
    const gas = ((await estimate()) * 120n) / 100n;
    const hash = await fn(gas);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Transaction ${hash} reverted.`);
    return receipt;
  }

  const marketplace = artifact("QimisyuMarketplace");
  const marketplaceReceipt = await send(
    (gas) =>
      walletClient.deployContract({
        abi: marketplace.abi,
        bytecode: marketplace.bytecode,
        args: [account.address],
        gas,
      }),
    () =>
      publicClient.estimateContractGas({
        account,
        abi: marketplace.abi,
        bytecode: marketplace.bytecode,
        args: [account.address],
      } as never),
  );
  const marketplaceAddress = marketplaceReceipt.contractAddress!;
  console.log(`QimisyuMarketplace deployed: ${marketplaceAddress}`);

  const collection = artifact("QimisyuCollection");
  const collectionArgs = [
    "Qimisyu Genesis",
    "QGEN",
    BigInt(process.env.GENESIS_MAX_SUPPLY ?? "1000"),
    parseEther(process.env.GENESIS_MINT_PRICE_QMS ?? "0.5"),
    BigInt(process.env.GENESIS_MAX_PER_WALLET ?? "5"),
    account.address,
    BigInt(process.env.GENESIS_ROYALTY_BPS ?? "500"),
    account.address,
  ] as const;
  const collectionReceipt = await send(
    (gas) =>
      walletClient.deployContract({
        abi: collection.abi,
        bytecode: collection.bytecode,
        args: collectionArgs,
        gas,
      }),
    () =>
      publicClient.estimateContractGas({
        account,
        abi: collection.abi,
        bytecode: collection.bytecode,
        args: collectionArgs,
      } as never),
  );
  const collectionAddress = collectionReceipt.contractAddress!;
  console.log(`QimisyuCollection (Qimisyu Genesis) deployed: ${collectionAddress}`);

  const baseUri = process.env.GENESIS_BASE_URI;
  if (baseUri) {
    await send(
      (gas) =>
        walletClient.writeContract({
          address: collectionAddress,
          abi: collection.abi,
          functionName: "setBaseURI",
          args: [baseUri],
          gas,
        }),
      () =>
        publicClient.estimateContractGas({
          account,
          address: collectionAddress,
          abi: collection.abi,
          functionName: "setBaseURI",
          args: [baseUri],
        }),
    );
    console.log(`Base URI set: ${baseUri}`);
  }

  if ((process.env.OPEN_PUBLIC_MINT ?? "false").toLowerCase() === "true") {
    await send(
      (gas) =>
        walletClient.writeContract({
          address: collectionAddress,
          abi: collection.abi,
          functionName: "setPhase",
          args: [2], // Phase.Public
          gas,
        }),
      () =>
        publicClient.estimateContractGas({
          account,
          address: collectionAddress,
          abi: collection.abi,
          functionName: "setPhase",
          args: [2],
        }),
    );
    console.log("Public mint phase opened.");
  } else {
    console.log("Mint phase left Closed. Open it with setPhase(1=Allowlist, 2=Public) when ready.");
  }

  mkdirSync(join(root, "deployments"), { recursive: true });
  const record = {
    network: "QMS Testnet",
    chainId: 19480,
    deployedAt: new Date().toISOString(),
    deployer: account.address,
    marketplace: marketplaceAddress,
    genesisCollection: collectionAddress,
    explorer: "https://testnet.qmsscan.io",
  };
  writeFileSync(join(root, "deployments", "qms-testnet.json"), JSON.stringify(record, null, 2));

  console.log("\nAdd these to .env.local, then restart the frontend:");
  console.log(`NEXT_PUBLIC_QIMISYU_MARKETPLACE=${marketplaceAddress}`);
  console.log(`NEXT_PUBLIC_QIMISYU_GENESIS_COLLECTION=${collectionAddress}`);
  console.log(`\nVerify on QMSScan: https://testnet.qmsscan.io/address/${marketplaceAddress}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
