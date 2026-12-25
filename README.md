<p align="center">
  <img src="https://qimisyu.vercel.app/logo.svg" alt="QIMISYU sleeping origami cat logo" width="140" />
</p>

# QIMISYU

**The quantum-ready NFT marketplace on QMS.**

🌐 Live site: **https://qimisyu.vercel.app** (landing page; the app itself
starts at **https://qimisyu.vercel.app/drops**)

QIMISYU is an NFT marketplace and launchpad for **QMS Testnet**: launch your
own collection, mint, list, buy and make offers — with token swap powered by
the existing **QWAP** DEX, so liquidity is not fragmented into a second AMM.

> **Testnet warning:** everything here runs on QMS Testnet. Test QMS and test
> tokens have **no monetary value**. Never send real funds to testnet
> addresses, and never share a seed phrase or private key — QIMISYU will
> never ask for one. The contracts are unaudited testnet code.
>
> **Honest positioning:** QMS consensus and finality are designed to be
> post-quantum, so finalized trades and provenance are permanent. Wallet
> accounts still use standard Ethereum (ECDSA) signatures today and upgrade
> in a later QMS release. QIMISYU is therefore **quantum-ready** — it never
> claims your wallet or NFTs are already quantum-proof.

## What's in the app

| Menu | What it does |
| --- | --- |
| **Drops** | Live and upcoming drops, read from the contracts (mint price, minted/supply, floor, top offer). A collection with a future on-chain launch schedule appears in Upcoming Drops automatically and moves to Live when its time arrives. Empty states are shown honestly, never filled with invented numbers. |
| **Launchpad** | The Qimisyu Genesis drop: mint (0.5 QMS, supply 1,000, max 5 per wallet, public phase). |
| **Launch** | Deploy your own ERC-721 collection from your wallet — name, symbol, supply, mint price, per-wallet limit, royalty (max 20%), metadata base URI, and launch timing: open now, schedule a date/time (listed in Upcoming Drops, mint opens automatically), or keep closed. The schedule can be changed later in the Launch dashboard. |
| **Marketplace** | Browse collections; each collection page has Explore / Items / Offers / Holders / Traits / Activity / Analytics, with floor, top offer and volume read live on-chain. Buy, list, cancel, and escrowed on-chain offers (make / cancel / accept). |
| **Swap** | QMS ↔ test USDC/USDT through the QWAP router, with quotes, price impact, slippage control and exact-amount approvals. Test USDC/USDT are obtained by swapping — there is no token faucet. The **Get Test QMS** button links to the external QMS faucet for testnet gas. |
| **Profile** | On-chain username + avatar, your owned/listed items and offers. Public profiles live at `/user/<name>` and never display a wallet address. The header bell shows notifications for your wallet. |

Marketplace fee is 2% plus the creator royalty (ERC-2981, capped at 20%);
the remainder goes to the seller. Fees are shown before you confirm.

## Launching a collection (metadata on IPFS)

1. Prepare a metadata folder: one JSON file per token, named `1.json`,
   `2.json`, … Each file follows the usual shape:
   `{"name": "...", "description": "...", "image": "ipfs://<CID>/1.png", "attributes": [{"trait_type": "...", "value": "..."}]}`
2. Pin the images folder and the metadata folder to IPFS (any pinning
   service). QIMISYU does not pin for you — if your pinning lapses, the
   metadata stops resolving.
3. In **Launch**, paste the metadata folder as the base URI:
   `ipfs://<metadata-folder-CID>/` (an `https://` folder URI also works).
   Token metadata is then read from `{baseURI}{tokenId}.json`, so
   double-check the CID — a wrong folder means blank metadata.
4. Set supply, mint price, per-wallet limit and royalty, choose the launch
   timing (open now, a scheduled date/time for Upcoming Drops, or closed),
   and confirm the deploy transaction. You own the collection contract;
   mint proceeds and royalties are yours.

Metadata is read through the public `ipfs.io` gateway, so a cold CID can
take a few seconds to appear the first time.

## Live contracts (QMS Testnet)

| Contract | Address | Source on QMSScan |
| --- | --- | --- |
| Qimisyu Genesis Collection (QGEN) | [`0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e`](https://testnet.qmsscan.io/address/0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e#code) | Verified |
| Qimisyu Marketplace | [`0x566d3b67BfFc8503E53EA849f971c08f30C2f314`](https://testnet.qmsscan.io/address/0x566d3b67BfFc8503E53EA849f971c08f30C2f314#code) | Verified |
| Qimisyu Profiles (username + avatar) | [`0x59a6b53869041f27949edddcdff281ea1e8e82b7`](https://testnet.qmsscan.io/address/0x59a6b53869041f27949edddcdff281ea1e8e82b7#code) | Verification pending |
| Qimisyu Registry (collection directory) | [`0xE7515114fCA1d4f3EDeB65eE07EaA06699563ECB`](https://testnet.qmsscan.io/address/0xE7515114fCA1d4f3EDeB65eE07EaA06699563ECB#code) | Verification pending |

The Marketplace directory reads the registry, so collections launched by
anyone become discoverable once their owner registers them. The registry
contract is in `contracts/QimisyuRegistry.sol` and only ever lists a
collection when its own owner registers it.

Swap routes through QWAP (router
[`0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1`](https://testnet.qmsscan.io/address/0x59Ca63b6C1e0B42377edB27d93AA9c1a211f1cb1#code)).
Always verify contract addresses on QMSScan before minting or buying, and
beware copycat collections with similar names.

Network: QMS Testnet, chain ID **19480**, RPC
`https://rpc.testnet.qms.finance`, explorer https://testnet.qmsscan.io,
gas faucet https://faucet.testnet.qms.finance. Wallet connection uses
Privy when `NEXT_PUBLIC_PRIVY_APP_ID` is set — email or Google login,
an embedded EVM wallet created automatically for users without one, or
an external wallet (MetaMask / Rabby / Coinbase / WalletConnect) — all
on QMS Testnet. Without an App ID the app falls back to a minimal
injected-wallet (EIP-1193) integration — MetaMask / Rabby / OKX — with
one-click add/switch to QMS Testnet.

## Run locally

```bash
npm install
npm run dev                  # http://localhost:3000
```

No environment variables are required: the app reads the live testnet
contracts by default and the Turnstile entry check stays off locally.
Copy `.env.example` to `.env.local` only to override contract addresses,
the RPC, the site URL, or to test Turnstile with your own keys.

```bash
npm run check            # TypeScript check (tsc --noEmit)
npm run build            # production build
npm start                # serve the production build
npm run hardhat:compile  # compile contracts with Hardhat
```

Stack: Next.js 16, React 19, viem 2, Hardhat 3 for contract work. Solidity
contracts in `contracts/` have no external dependencies (no OpenZeppelin).
Publishing steps for the maintainer are in [PUBLISHING.md](PUBLISHING.md).

## Honest limitations

- **No indexer yet.** Activity, holders, offers and notifications are
  assembled in the browser from contract reads and QMSScan (Blockscout)
  log pages, capped at 20 pages per contract. Very old history can fall
  off the end of that window, and pages can be slow while logs load.
- **Notifications poll.** The bell refreshes about once a minute while
  the app is open (and on open). There is no push when the app is closed.
- **Metadata depends on IPFS pinning + a public gateway.** Unpinned or
  cold CIDs load slowly or not at all; the UI shows a placeholder rather
  than inventing art or traits.
- **Registry not live yet** (see above), so collection discovery is
  limited until it is deployed and creators register.
- **Unaudited testnet code.** A mainnet launch would need an independent
  audit, an indexer, and a metadata pinning setup.
