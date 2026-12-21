#!/usr/bin/env node
/**
 * Load `.env.deploy` (git-ignored, mode 600) into the environment, then run
 * the given command. Values are never printed.
 *
 * Usage: node scripts/run-with-deploy-env.mjs <command> [args...]
 * e.g.   node scripts/run-with-deploy-env.mjs npx hardhat ignition deploy \
 *          ignition/modules/Qimisyu.ts --network qmsTestnet
 *
 * `.env.deploy` holds PRIVATE_KEY (throwaway QMS testnet deployer) and
 * DEPLOYER_ADDRESS. Extra vars such as OWNER_ADDRESS / OPEN_PUBLIC_MINT may
 * be set in the shell or added to `.env.deploy`; shell values win.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env.deploy");

if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
} else {
  console.error(
    "No .env.deploy found. Create it with PRIVATE_KEY=0x... for a throwaway " +
      "QMS testnet wallet funded from https://faucet.testnet.qms.finance " +
      "(never commit it, never use a wallet holding real funds).",
  );
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/run-with-deploy-env.mjs <command> [args...]");
  process.exit(1);
}

const child = spawn(command, args, { stdio: "inherit", env: process.env, cwd: root });
child.on("error", (err) => {
  console.error(`Failed to start ${command}: ${err.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
