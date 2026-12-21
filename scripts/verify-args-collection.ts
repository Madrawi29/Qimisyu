// Constructor args for QimisyuCollection as deployed via Hardhat Ignition
// (deployer was initial royalty receiver + treasury; handover to Mad's
// wallet happened after deploy, so verification must use these originals).
export default [
  "Qimisyu Genesis",
  "QGEN",
  1000n,
  500000000000000000n, // 0.5 QMS
  5n,
  "0xE166790A0372c7D4199F9e2cDb9dbE5076A9523b",
  500n,
  "0xE166790A0372c7D4199F9e2cDb9dbE5076A9523b",
];
