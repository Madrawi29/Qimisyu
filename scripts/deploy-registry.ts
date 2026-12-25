/**
 * Deploy QimisyuRegistry to QMS Testnet with Mad as registry owner from the
 * constructor (the throwaway deployer never holds ownership, so there is no
 * transferOwnership step and no window where it could curate `featured`).
 *
 * Genesis registration — design decision, read before running:
 * The Genesis collection can only be registered by its own owner() (Mad),
 * because register() checks the collection's owner() for every caller,
 * including the registry owner. There is deliberately NO privileged path:
 *  - No "registry owner may register any collection": that would let the
 *    registry owner impersonate/squat anyone's collection with misleading
 *    metadata and block the real owner via the anti-duplicate rule.
 *  - No hardcoded registerGenesis(): a permanent special case for one
 *    testnet address in immutable code; if Genesis or registry ownership
 *    ever moved, the new registry owner could pre-register Genesis with
 *    wrong metadata/registrant before its real owner.
 * So this script deploys the registry and verifies it on-chain, and Mad
 * registers Genesis himself from the app (dashboard register button) with
 * the wallet that owns Genesis, then setFeatured(Genesis, true) — two
 * transactions from his own wallet. Registration being owner-signed is
 * exactly what makes the directory trustworthy without an indexer.
 * Pre-flight below aborts before spending gas if Genesis owner() is not Mad,
 * since then that plan would not work.
 *
 * Usage (key stays in .env.deploy, never printed):
 *   node scripts/run-with-deploy-env.mjs npx tsx scripts/deploy-registry.ts
 * Prerequisite: npx hardhat compile
 * Writes /tmp/qimisyu-registry-address.txt (address + tx hash) and refuses
 * to run again while that file exists, so a re-run can't double-deploy.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeDeployData,
  getAddress,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_FILE = "/tmp/qimisyu-registry-address.txt";
const OWNER: Address = "0x8cf56406f36024d1e52e6bc74cc099e68bfced00"; // Mad
const GENESIS: Address = "0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e";

const ownerAbi = [
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
] as const;

const qmsTestnet = defineChain({
  id: 19480,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: [process.env.QMS_RPC_URL ?? "https://rpc.testnet.qms.finance"] } },
  blockExplorers: { default: { name: "QMSScan", url: "https://testnet.qmsscan.io" } },
});

async function main() {
  if (existsSync(OUT_FILE)) {
    throw new Error(`${OUT_FILE} already exists — refusing to deploy twice. Delete it to redeploy.`);
  }
  const privateKey = process.env.PRIVATE_KEY;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error("PRIVATE_KEY env var is missing or malformed (use scripts/run-with-deploy-env.mjs).");
  }
  const artifactPath = join(root, "artifacts", "contracts", "QimisyuRegistry.sol", "QimisyuRegistry.json");
  if (!existsSync(artifactPath)) throw new Error(`Missing ${artifactPath}. Run "npx hardhat compile" first.`);
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as { abi: Abi; bytecode: Hex };

  const account = privateKeyToAccount(privateKey as Hex);
  const publicClient = createPublicClient({ chain: qmsTestnet, transport: http() });
  const walletClient = createWalletClient({ account, chain: qmsTestnet, transport: http() });

  const chainId = await publicClient.getChainId();
  if (chainId !== 19480) throw new Error(`Unexpected chain id ${chainId}, expected 19480 (QMS Testnet).`);
  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Deployer ${account.address} balance ${balance} wei on chain ${chainId}`);
  if (balance === 0n) throw new Error("Deployer has 0 QMS. Fund it at https://faucet.testnet.qms.finance first.");

  // Pre-flight: Genesis must be owned by Mad, or he cannot register it after.
  const genesisOwner = await publicClient.readContract({
    address: GENESIS, abi: ownerAbi, functionName: "owner",
  });
  if (getAddress(genesisOwner) !== getAddress(OWNER)) {
    throw new Error(
      `Genesis ${GENESIS} owner() = ${genesisOwner}, expected Mad ${OWNER}. ` +
        "Aborting: only the Genesis owner can register it, so the register-from-app plan would fail.",
    );
  }
  console.log(`Genesis owner() verified on-chain: ${genesisOwner} (Mad can register it after deploy)`);

  // QMS docs: add a 20% buffer on top of the gas estimate.
  const buffered = (gas: bigint) => (gas * 120n) / 100n;

  const deployData = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: [OWNER] });
  const deployGas = buffered(await publicClient.estimateGas({ account, data: deployData }));
  const deployTx = await walletClient.deployContract({
    abi: artifact.abi, bytecode: artifact.bytecode, args: [OWNER], gas: deployGas,
    // QMS txpool was full at the default ~0.1 gwei priority fee on 2026-12-25;
    // 50 gwei priority (max ~0.09 QMS for this deploy) jumps the queue.
    maxPriorityFeePerGas: 50_000_000_000n,
    maxFeePerGas: 60_000_000_000n,
  });
  writeFileSync("/tmp/qimisyu-registry-pending-tx.txt", deployTx + "\n");
  console.log(`Deploy tx submitted: ${deployTx} (waiting up to 10 min for confirmation)`);
  const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployTx, timeout: 600_000, pollingInterval: 5_000 });
  if (deployReceipt.status !== "success" || !deployReceipt.contractAddress) {
    throw new Error(`Deploy tx ${deployTx} failed.`);
  }
  const address = deployReceipt.contractAddress;
  console.log(`QimisyuRegistry deployed at ${address} (tx ${deployTx}, block ${deployReceipt.blockNumber})`);

  // On-chain verification reads: owner is Mad, directory starts empty,
  // Genesis not yet registered (that is Mad's step from the app, see header).
  const owner = (await publicClient.readContract({ address, abi: artifact.abi, functionName: "owner" })) as Address;
  if (getAddress(owner) !== getAddress(OWNER)) throw new Error(`owner() = ${owner}, expected ${OWNER}`);
  console.log(`owner() verified on-chain: ${owner}`);

  const total = (await publicClient.readContract({
    address, abi: artifact.abi, functionName: "totalCollections",
  })) as bigint;
  if (total !== 0n) throw new Error(`totalCollections() = ${total}, expected 0 on a fresh registry`);
  const genesisRegistered = (await publicClient.readContract({
    address, abi: artifact.abi, functionName: "isRegistered", args: [GENESIS],
  })) as boolean;
  if (genesisRegistered) throw new Error("Genesis already registered on a fresh registry — unexpected");
  console.log("totalCollections() = 0 and isRegistered(Genesis) = false, as expected before Mad registers it");

  writeFileSync(
    OUT_FILE,
    [
      `QIMISYU_REGISTRY_ADDRESS=${address}`,
      `DEPLOY_TX=${deployTx}`,
      `OWNER=${owner}`,
      `GENESIS=${GENESIS}`,
      `GENESIS_REGISTERED=false (pending: Mad registers from the app, then setFeatured)`,
      `CHAIN_ID=19480`,
      "",
    ].join("\n"),
  );
  console.log(`Wrote ${OUT_FILE}`);
  console.log(
    [
      "",
      "NEXT STEPS (Mad, from the app with wallet " + OWNER + "):",
      `  1. register(${GENESIS}, <description>, <bannerURI>)  — Genesis becomes entry #0`,
      `  2. setFeatured(${GENESIS}, true)`,
      "The deployer cannot do this: register() only accepts the collection's owner().",
    ].join("\n"),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
