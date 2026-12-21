import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { isAddress } from "viem";

/**
 * QIMISYU AMM deployment module (Hardhat Ignition).
 *
 * Deploys QIMISYU's own swap stack so the app no longer depends on a
 * third-party DEX router (QMS docs define no official swap):
 * - QimisyuWQMS            wrapped native QMS
 * - QimisyuTestToken tUSDC "Qimisyu Test USDC" (6 decimals, public faucet)
 * - QimisyuTestToken tUSDT "Qimisyu Test USDT" (6 decimals, public faucet)
 * - QimisyuAMM(wqms)       constant-product AMM, 0.3% fee
 *
 * Liquidity is deliberately NOT seeded here: seeding is a separate,
 * explicitly-sized step after deploy (amounts are a product decision,
 * and the deployer needs faucet test tokens + native QMS first).
 *
 * Optional handover, same pattern as ignition/modules/Qimisyu.ts:
 * - OWNER_ADDRESS=0x... -> transferOwnership(owner) on the AMM and both
 *   test tokens, as the LAST calls. WQMS has no owner.
 * - OWNER_ADDRESS empty -> deployer stays owner.
 *
 * Set OWNER_ADDRESS BEFORE the first deploy run: changing it afterwards
 * changes the module and Ignition will refuse to resume the deployment.
 */
export default buildModule("QimisyuAmmModule", (m) => {
  const wqms = m.contract("QimisyuWQMS", []);
  const tUsdc = m.contract("QimisyuTestToken", ["Qimisyu Test USDC", "tUSDC"], {
    id: "QimisyuTestUSDC",
  });
  const tUsdt = m.contract("QimisyuTestToken", ["Qimisyu Test USDT", "tUSDT"], {
    id: "QimisyuTestUSDT",
  });
  const amm = m.contract("QimisyuAMM", [wqms]);

  const ownerAddress = process.env.OWNER_ADDRESS?.trim();
  if (ownerAddress) {
    if (!isAddress(ownerAddress)) {
      throw new Error(`OWNER_ADDRESS is not a valid address: ${ownerAddress}`);
    }
    m.call(amm, "transferOwnership", [ownerAddress], {
      id: "AmmTransferOwnership",
      after: [amm],
    });
    m.call(tUsdc, "transferOwnership", [ownerAddress], {
      id: "TestUsdcTransferOwnership",
      after: [tUsdc],
    });
    m.call(tUsdt, "transferOwnership", [ownerAddress], {
      id: "TestUsdtTransferOwnership",
      after: [tUsdt],
    });
  } else {
    console.log(
      "[QimisyuAmmModule] OWNER_ADDRESS not set: deployer remains owner " +
        "of the AMM and test tokens.",
    );
  }

  return { wqms, tUsdc, tUsdt, amm };
});
