# Release checklist

Notes for shipping a new version of QIMISYU. Everything runs on QMS
Testnet — no real funds involved.

## Before pushing

- [ ] `npm run check` passes
- [ ] `npm run build` passes
- [ ] No `.env.local` / `.env.deploy` or other secrets in the commit
      (they are gitignored, but look anyway)
- [ ] Contract addresses in `lib/config.ts` match what is live on-chain

## After pushing

- [ ] Vercel deployed the new commit
- [ ] Landing, Drops, Launch, Marketplace, Swap and Profile all load
- [ ] Turnstile check passes from an incognito window
- [ ] Swap quote loads

## Contracts

- [ ] New contracts verified on QMSScan (standard JSON input from
      `artifacts/build-info/`, compiler 0.8.34, prague, optimizer 200)
- [ ] Ownership, fee recipient, royalty receiver and treasury point at
      the project wallet
- [ ] Collections registered in the Registry, featured if they should be

## Wallet test (do this like a new user)

- [ ] Log in with email, embedded wallet is created on QMS Testnet
- [ ] Log in with Google and with an external wallet
- [ ] Get test QMS from the faucet, swap a little, swap back
- [ ] Mint, list, buy with a second wallet
- [ ] Make an offer, accept it; repeat with cancel offer / cancel listing
- [ ] Set a username, open `/user/<name>` from incognito
- [ ] Check the phone layout: bottom nav, item modal, activity table

## Announcement

- [ ] Say clearly: testnet, tokens have no value, contracts unaudited,
      never share a seed phrase
- [ ] Quantum-ready, not quantum-proof
- [ ] Watch the first hour: Turnstile, swap quotes, minting, offers
