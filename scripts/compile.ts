/**
 * Compile QIMISYU contracts with solc (no Hardhat/Foundry dependency).
 * Output: contracts/artifacts/<Name>.json with { abi, bytecode }.
 * QMS runs the Osaka hard fork from genesis; `prague` target is safe there
 * (docs.qms.finance/for-developers/evm-compatibility).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solc from "solc";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sources = ["QimisyuCollection.sol", "QimisyuMarketplace.sol"];

const input = {
  language: "Solidity",
  sources: Object.fromEntries(
    sources.map((file) => [file, { content: readFileSync(join(root, "contracts", file), "utf8") }]),
  ),
  settings: {
    evmVersion: "prague",
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));

let hasError = false;
for (const err of output.errors ?? []) {
  const line = err.formattedMessage ?? err.message;
  if (err.severity === "error") {
    hasError = true;
    console.error(line);
  } else {
    console.warn(line);
  }
}
if (hasError) process.exit(1);

mkdirSync(join(root, "contracts", "artifacts"), { recursive: true });
for (const file of sources) {
  for (const [name, artifact] of Object.entries<any>(output.contracts[file])) {
    if (!artifact.evm.bytecode.object) continue; // interfaces
    const bytecode = `0x${artifact.evm.bytecode.object}`;
    writeFileSync(
      join(root, "contracts", "artifacts", `${name}.json`),
      JSON.stringify({ contractName: name, abi: artifact.abi, bytecode }, null, 2),
    );
    console.log(`${name}: abi ${artifact.abi.length} entries, bytecode ${(bytecode.length - 2) / 2} bytes`);
  }
}
console.log("Compile OK (solc", solc.version(), ", evmVersion prague)");
