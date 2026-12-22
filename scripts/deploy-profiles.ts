/**
 * Deploy QimisyuProfiles to QMS Testnet and hand ownership to the project
 * owner wallet, then verify on-chain: owner(), empty getProfile() for a
 * random address, resolveName("nonexistent") == address(0).
 *
 * Usage (key stays in .env.deploy, never printed):
 *   node scripts/run-with-deploy-env.mjs npx tsx scripts/deploy-profiles.ts
 * Prerequisite: npx hardhat compile
 * Writes /tmp/qimisyu-profiles-address.txt (address + tx hashes) and refuses
 * to run again while that file exists, so a re-run can't double-deploy.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  getAddress,
  http,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_FILE = "/tmp/qimisyu-profiles-address.txt";
const OWNER: Address = "0x8cf56406f36024d1e52e6bc74cc099e68bfced00";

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
  const artifactPath = join(root, "artifacts", "contracts", "QimisyuProfiles.sol", "QimisyuProfiles.json");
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

  // QMS docs: add a 20% buffer on top of the gas estimate.
  const buffered = (gas: bigint) => (gas * 120n) / 100n;

  const deployGas = buffered(
    await publicClient.estimateGas({ account, data: artifact.bytecode }),
  );
  const deployTx = await walletClient.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, gas: deployGas });
  const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployTx });
  if (deployReceipt.status !== "success" || !deployReceipt.contractAddress) {
    throw new Error(`Deploy tx ${deployTx} failed.`);
  }
  const address = deployReceipt.contractAddress;
  console.log(`QimisyuProfiles deployed at ${address} (tx ${deployTx}, block ${deployReceipt.blockNumber})`);

  const transferGas = buffered(
    await publicClient.estimateContractGas({
      address, abi: artifact.abi, functionName: "transferOwnership", args: [OWNER], account,
    }),
  );
  const transferTx = await walletClient.writeContract({
    address, abi: artifact.abi, functionName: "transferOwnership", args: [OWNER], gas: transferGas,
  });
  const transferReceipt = await publicClient.waitForTransactionReceipt({ hash: transferTx });
  if (transferReceipt.status !== "success") throw new Error(`transferOwnership tx ${transferTx} reverted.`);
  console.log(`Ownership transferred to ${OWNER} (tx ${transferTx}, block ${transferReceipt.blockNumber})`);

  // On-chain verification reads.
  const owner = (await publicClient.readContract({ address, abi: artifact.abi, functionName: "owner" })) as Address;
  if (getAddress(owner) !== getAddress(OWNER)) throw new Error(`owner() = ${owner}, expected ${OWNER}`);
  console.log(`owner() verified on-chain: ${owner}`);

  const random: Address = "0x000000000000000000000000000000000000dEaD";
  const [name, avatar] = (await publicClient.readContract({
    address, abi: artifact.abi, functionName: "getProfile", args: [random],
  })) as [string, string];
  if (name !== "" || avatar !== "") throw new Error(`getProfile(random) not empty: ${name}/${avatar}`);
  console.log(`getProfile(${random}) = ("", "") as expected`);

  const resolved = (await publicClient.readContract({
    address, abi: artifact.abi, functionName: "resolveName", args: ["nonexistent"],
  })) as Address;
  if (resolved !== zeroAddress) throw new Error(`resolveName("nonexistent") = ${resolved}, expected zero address`);
  console.log(`resolveName("nonexistent") = ${resolved} as expected`);

  writeFileSync(
    OUT_FILE,
    [
      `QIMISYU_PROFILES_ADDRESS=${address}`,
      `DEPLOY_TX=${deployTx}`,
      `TRANSFER_OWNERSHIP_TX=${transferTx}`,
      `OWNER=${owner}`,
      `CHAIN_ID=19480`,
      "",
    ].join("\n"),
  );
  console.log(`Wrote ${OUT_FILE}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
