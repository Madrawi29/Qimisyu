import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

/**
 * QIMISYU Hardhat 3 configuration — the primary deploy path, following the
 * official QMS docs (docs.qms.finance/for-developers/deploy-a-smart-contract).
 *
 * - Solidity 0.8.34, `prague` EVM target (QMS runs Osaka from genesis),
 *   optimizer 200 runs — identical settings to scripts/compile.ts.
 * - Network `qmsTestnet`: Chain ID 19480, RPC https://rpc.testnet.qms.finance,
 *   gas paid in native QMS. `gasMultiplier: 1.2` applies the +20%
 *   gas-estimate buffer the QMS docs recommend on a busy network.
 * - The deployer key comes from the PRIVATE_KEY configuration variable.
 *   `npm run deploy:qms` loads it from the git-ignored `.env.deploy`
 *   (throwaway testnet wallet only — never a wallet holding real funds).
 * - `chainDescriptors` tells `hardhat verify blockscout` where QMSScan lives,
 *   so verification needs no API key.
 */
export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: {
    version: "0.8.34",
    settings: {
      evmVersion: "prague",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  paths: {
    sources: "contracts",
    artifacts: "artifacts",
    cache: "cache",
  },
  networks: {
    qmsTestnet: {
      type: "http",
      url: "https://rpc.testnet.qms.finance",
      chainId: 19480,
      gasMultiplier: 1.2,
      accounts: [configVariable("PRIVATE_KEY")],
    },
  },
  chainDescriptors: {
    19480: {
      name: "QMS Testnet",
      blockExplorers: {
        blockscout: {
          name: "QMSScan",
          url: "https://testnet.qmsscan.io",
          apiUrl: "https://testnet.qmsscan.io/api",
        },
      },
    },
  },
});
