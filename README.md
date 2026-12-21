<p align="center">
  <img src="https://qimisyu.vercel.app/logo.svg" alt="QIMISYU cat logo" width="140" />
</p>

# QIMISYU

**The quantum-ready NFT marketplace on QMS.**

🌐 Live app: **https://qimisyu.vercel.app**

Launchpad + NFT marketplace (Magic Eden style) + token swap, built for
**QMS Testnet**. Swap runs on **QIMISYU's own AMM** (`QimisyuAMM` +
`QimisyuWQMS` + Qimisyu test stablecoins tUSDC/tUSDT) — QMS docs define no
official swap, so QIMISYU does not route through a third-party DEX.

> Honest positioning: QMS consensus (proof-of-useful-work) is quantum-resistant
> by design and its finality layer uses post-quantum signatures, so finalized
> trades and provenance are permanent. Wallet accounts still use standard
> Ethereum (ECDSA) signatures today and upgrade to post-quantum signatures in
> a later QMS release. QIMISYU is therefore **quantum-ready**, and never claims
> your wallet or NFTs are already quantum-proof.

## Status (MVP 1)

| Area | State |
| --- | --- |
| Swap QMS ↔ tUSDC/tUSDT on the QIMISYU AMM | **Live** on QMS Testnet since 2026-12-22; pools seeded at the reference spot price |
| QMS price in tUSDC, wallet balances | Read on-chain from the QIMISYU AMM |
| NFT contracts (`QimisyuCollection`, `QimisyuMarketplace`) | **Live on QMS Testnet + source-verified on QMSScan** (addresses below) |
| Mint / list / buy / offer UI | **Live** against the deployed contracts; Genesis mint is Public (0.5 QMS, supply 1,000, max 5/wallet) |
| Indexer, Creator Studio, rankings, sweep/cart | MVP 2 (contracts already emit the events an indexer needs) |

### Deployed contracts (QMS Testnet, verified on QMSScan)

- Qimisyu Genesis Collection:
  [`0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e`](https://testnet.qmsscan.io/address/0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e#code)
- Qimisyu Marketplace:
  [`0x566d3b67BfFc8503E53EA849f971c08f30C2f314`](https://testnet.qmsscan.io/address/0x566d3b67BfFc8503E53EA849f971c08f30C2f314#code)

## Network facts (verified 2026-12-21)

- QMS Testnet, EVM-compatible, **Chain ID 19480** (`0x4c18`)
- RPC: `https://rpc.testnet.qms.finance`
- Native/gas token: **QMS** · Explorer: https://testnet.qmsscan.io
- Faucet: https://faucet.testnet.qms.finance (10 QMS per request, max 4/day)
- Block time ~10s, probabilistic · `PREVRANDAO` is **0** (never use it for
  randomness; reveal uses commit-reveal)
- QMS docs recommend a +20% gas-estimate buffer on busy networks — the
  frontend and deploy script apply it automatically

### QIMISYU AMM (own swap stack)

- `contracts/QimisyuAMM.sol` — one-contract multi-pool constant-product AMM,
  0.3% fee to LPs, Uniswap V2 style functions (`swapExactETHForTokens`,
  `addLiquidityETH`, `getAmountsOut`, ...), LP shares tracked internally,
  minimum-liquidity lock, reentrancy guard, owner pause for swaps/adds
  (removing liquidity is never paused).
- `contracts/QimisyuWQMS.sol` — wrapped native QMS (WETH9 style).
- `contracts/QimisyuTestToken.sol` — clearly-labelled test stablecoins
  **tUSDC** / **tUSDT** (6 decimals) with a public faucet: 1,000 tokens,
  one claim per address per hour. No monetary value, not backed.
- Deploy: `ignition/modules/QimisyuAMM.ts` (WQMS, tUSDC, tUSDT, AMM;
  `OWNER_ADDRESS` handover last). Liquidity seeding is a separate step
  after deploy. Then set `NEXT_PUBLIC_QIMISYU_AMM`,
  `NEXT_PUBLIC_QIMISYU_WQMS`, `NEXT_PUBLIC_QIMISYU_TUSDC` and
  `NEXT_PUBLIC_QIMISYU_TUSDT` — until all four are set, the Swap page
  shows "AMM deploying" and sends no transactions.
- Local proof: `npx hardhat run scripts/test-amm.ts` (faucet, seed
  2 QMS + 1 tUSDC, quotes, swaps both ways, multi-hop, remove liquidity).

After any future testnet reset, redeploy the AMM stack, re-seed, and
update the four env addresses (`lib/config.ts` is the single source).

## Run locally

```bash
npm install
cp .env.example .env.local   # contract addresses may stay empty = demo NFT mode
npm run dev                  # http://localhost:3000
```

Other commands:

```bash
npm run hardhat:compile  # compile contracts with Hardhat -> artifacts/
npm run compile          # compile contracts with solc -> contracts/artifacts/
npm run deploy:local     # simulate the Ignition deployment on a local network
npm run check            # TypeScript check (tsc --noEmit)
npm run build            # production build
npm start                # serve the production build
```

Stack: Next.js 16, React 19, viem 2, solc 0.8.34, Hardhat 3 (+ toolbox-viem,
Ignition, verify) for contract deployment. Wallet connection is a
minimal injected-wallet (EIP-1193) integration — MetaMask / Rabby / OKX — with
one-click add/switch to QMS Testnet. No Privy, no wagmi, no API keys.

## Contracts

No external Solidity dependencies (no OpenZeppelin), compiled for the
`prague` EVM target (QMS runs Osaka from genesis).

### `contracts/QimisyuCollection.sol`
ERC-721 (+ metadata, enumerable-lite `tokenOfOwnerByIndex`) with:

- Paid mint in native QMS: `maxSupply`, `mintPrice`, `maxPerWallet`
- Phases: Closed → Allowlist (Merkle proof, leaf
  `keccak256(abi.encodePacked(account))`, sorted pairs) → Public
- ERC-2981 `royaltyInfo` (cap 20%), pause, `baseURI`, owner reserve mint
- `withdraw()` of mint proceeds to treasury, reentrancy guard on payable paths

### `contracts/QimisyuMarketplace.sol`
Non-custodial marketplace (NFT stays in the seller's wallet; approval only):

- `list` / `cancelListing` / `buy` in native QMS
- Marketplace fee **2%** default, owner-configurable, hard cap 10%
- Creator royalty honoured via ERC-2981 when supported, capped at 20%
- **On-chain escrowed offers** (`makeOffer` / `cancelOffer` / `acceptOffer`) —
  deliberately not off-chain signatures, so a future post-quantum account
  migration on QMS cannot strand open offers
- Events for the future indexer: `Listed`, `Sold`, `Cancelled`, `OfferMade`,
  `OfferAccepted`, `OfferCancelled`
- Reentrancy guard + checks-effects-interactions throughout

## Deploy to QMS Testnet (Hardhat)

Deployment follows the official QMS docs
(docs.qms.finance/for-developers/deploy-a-smart-contract): **Hardhat 3**,
network `qmsTestnet`, Ignition module `ignition/modules/Qimisyu.ts`,
Blockscout verification on QMSScan with no API key. `hardhat.config.ts`
sets Solidity 0.8.34, `prague` EVM target, optimizer 200 runs, and
`gasMultiplier: 1.2` (the +20% gas buffer QMS docs recommend).

You need a **throwaway testnet wallet** — never a wallet holding real funds.

1. Fund the deployer from the faucet: https://faucet.testnet.qms.finance
   (10 QMS per request is plenty for both contracts).
2. Put its key in `.env.deploy` (git-ignored, keep it mode 600):

   ```bash
   # .env.deploy — NEVER commit this file
   PRIVATE_KEY=0x<throwaway-testnet-key>
   DEPLOYER_ADDRESS=0x<deployer-address>
   ```

3. Compile, simulate locally, then deploy:

   ```bash
   npm run hardhat:compile
   npm run deploy:local   # Ignition simulation on an in-process network

   # Optional handover + open public mint, decided at deploy time:
   OWNER_ADDRESS=0x<your-wallet> OPEN_PUBLIC_MINT=true npm run deploy:qms
   ```

   `npm run deploy:qms` loads `.env.deploy` without printing it and runs
   `hardhat ignition deploy ignition/modules/Qimisyu.ts --network qmsTestnet`.
   Genesis defaults: supply 1000, mint price 0.5 QMS, max 5 per wallet,
   royalty 500 bps (5%), marketplace fee 2%.

   - With `OWNER_ADDRESS` set, the module also runs `setFee(200, owner)`,
     `setRoyalty(owner, 500)`, `setTreasury(owner)`, optionally
     `setPhase(2)` (public mint, when `OPEN_PUBLIC_MINT=true`), and finally
     `transferOwnership(owner)` on both contracts.
   - Without `OWNER_ADDRESS`, the deployer stays owner and the handover is
     skipped. Run it later with:

     ```bash
     OWNER_ADDRESS=0x<your-wallet> OPEN_PUBLIC_MINT=true npm run post-deploy:qms
     ```

   - Set `OWNER_ADDRESS` / `OPEN_PUBLIC_MINT` **before** the first deploy
     run; changing them afterwards changes the Ignition module and Ignition
     will refuse to resume the same deployment.

   Deployed addresses land in
   `ignition/deployments/chain-19480/deployed_addresses.json`.

4. Paste the addresses into `.env.local` and restart the frontend:

   ```bash
   NEXT_PUBLIC_QIMISYU_MARKETPLACE=0x...
   NEXT_PUBLIC_QIMISYU_GENESIS_COLLECTION=0x...
   ```

   The UI then switches from demo NFT data to live mint/list/buy/offer.

5. Verify the contracts on QMSScan (Blockscout, no API key; explorer config
   comes from `chainDescriptors` in `hardhat.config.ts`). Constructor
   arguments are the original deploy-time values:

   ```bash
   npx hardhat verify blockscout --network qmsTestnet \
     <MARKETPLACE_ADDRESS> <DEPLOYER_ADDRESS>

   npx hardhat verify blockscout --network qmsTestnet \
     <COLLECTION_ADDRESS> "Qimisyu Genesis" QGEN 1000 500000000000000000 5 \
     <DEPLOYER_ADDRESS> 500 <DEPLOYER_ADDRESS>
   ```

   Alternatively append `--verify` to the Ignition deploy to verify as part
   of deployment: `npm run deploy:qms -- --verify`.

If the testnet resets again, re-run the deploy (fresh Ignition deployment)
and update the env addresses (NFT contracts + the four AMM addresses
in `lib/config.ts`).

> Alternative: `npm run deploy:qms:viem` runs the older viem deploy script
> (`scripts/deploy.ts`) with the same parameters. Hardhat is the primary,
> documented path; the viem script is kept only as a fallback.

## Security notes (testnet)

- Test QMS/tUSDC/tUSDT have **no monetary value**. Never send real funds to
  testnet addresses, and never share a seed phrase or private key — QMS and
  QIMISYU will never ask for one.
- Always verify collection contract addresses on QMSScan before minting or
  buying; beware copycat collections with similar names.
- The contracts are unaudited MVP code for testnet. A mainnet launch needs an
  independent audit, a metadata/IPFS pinning setup, and an indexer.
- Fees are transparent in the UI before confirmation: 2% marketplace fee +
  creator royalty, remainder to the seller.
- The entry security gate is a built-in browser check by default. For real
  Cloudflare Turnstile, create a free widget at dash.cloudflare.com >
  Turnstile for this hostname, then set **both** `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
  (public) and `TURNSTILE_SECRET_KEY` (server-only) in Vercel and redeploy.
  Tokens are validated server-side via `/api/turnstile`; setting only the
  site key fails closed, so add the secret key at the same time.
