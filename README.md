<p align="center">
  <img src="https://qimisyu.vercel.app/logo.svg" alt="QIMISYU logo" width="130" />
</p>

# QIMISYU

NFT marketplace and launchpad on QMS Testnet.

Live: https://qimisyu.vercel.app

I built QIMISYU so creators on QMS have one place to launch a collection
and collectors have one place to mint and trade it. You can schedule a
drop, mint, list, buy, and make offers that are escrowed on-chain. Swap
goes through the existing QWAP router instead of a separate AMM, so
liquidity stays in one place.

This is testnet software. Test QMS has no value, the contracts have not
been audited, and nothing here should be used with real funds.

## Features

- **Drops** — live and upcoming collections, read from the contracts.
  A scheduled launch shows up in Upcoming Drops and opens by itself at
  the time set on-chain.
- **Launch** — deploy your own ERC-721 collection from your wallet.
  Set supply, mint price, per-wallet limit, royalty, metadata URI and
  launch time. The form checks your metadata before you deploy.
- **Marketplace** — browse collections, check floor / offers / holders /
  activity, then buy, list, cancel, or make an offer. Offers are held in
  escrow by the marketplace contract until they are accepted or cancelled.
- **Swap** — QMS to test USDC/USDT and back, routed through QWAP with
  quotes, price impact and slippage settings. There is no token faucet;
  test tokens come from swapping.
- **Profile** — claim a username and avatar on-chain. Public profiles
  are at `/user/<name>` and do not show wallet addresses.
- **Login** — email, Google, or an external wallet through Privy.
  People without a wallet get an embedded one on QMS Testnet.

Marketplace fee is 2%, plus whatever royalty the creator set (max 20%).
Both are shown before you confirm a transaction.

## Collections

- **Qimisyu Genesis** — the first collection, 0.5 QMS mint.
- **Coobee Origami Cats** — 505 unique sleeping origami cats. Images are
  on IPFS; the metadata JSON is served by this app.

## Contracts (QMS Testnet, chain ID 19480)

All source code is verified on QMSScan.

| Contract | Address |
| --- | --- |
| Genesis Collection | `0xEbb6292fd1D7Ec3FB7301B42f8478B12D0202B4e` |
| Marketplace | `0x566d3b67BfFc8503E53EA849f971c08f30C2f314` |
| Profiles | `0x59a6b53869041f27949edddcdff281ea1e8e82b7` |
| Registry | `0xE7515114fCA1d4f3EDeB65eE07EaA06699563ECB` |
| Coobee Origami Cats | `0x6dC75cd46aE8dF4fF615748F13D0bc69f9A2c98B` |

Explorer: https://testnet.qmsscan.io
RPC: `https://rpc.testnet.qms.finance`
Faucet: https://faucet.testnet.qms.finance

## Launching your own collection

1. Make one metadata JSON per token: `1.json`, `2.json`, and so on.
   Each file needs `name`, `description`, `image` and `attributes`.
2. Pin the images and the metadata folder to IPFS.
3. In Launch, paste the metadata folder URI, for example
   `ipfs://<folder CID>/`. The app reads `{baseURI}{tokenId}.json`.
4. Fill in supply, price, per-wallet limit and royalty, pick a launch
   time, and deploy. The contract belongs to your wallet, and mint
   proceeds and royalties go to you.

Keep your IPFS pinning alive. If it lapses, your metadata stops loading.

## Run it locally

```bash
npm install
npm run dev
```

No env vars needed for local development — the app points at the live
testnet contracts by default. See `.env.example` if you want to override
addresses or test the Turnstile check with your own keys.

```bash
npm run check            # typecheck
npm run build            # production build
npm run hardhat:compile  # compile the contracts
```

Built with Next.js, React, viem and Hardhat. The Solidity contracts in
`contracts/` have no external dependencies.

## Known limitations

- There is no indexer yet. Activity, holders and offers are assembled in
  the browser from contract reads and QMSScan logs, so very old history
  can fall outside the window the app reads.
- Notifications poll while the app is open. No push when it is closed.
- Metadata depends on IPFS pinning and public gateways, so a cold CID
  can be slow the first time it loads.
- QMS finality is designed to be post-quantum, but wallet signatures are
  still standard ECDSA today. That is why QIMISYU calls itself
  quantum-ready rather than quantum-proof.

## License

MIT
