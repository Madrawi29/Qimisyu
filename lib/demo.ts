/**
 * Seed demo data for the Qimisyu Genesis collection.
 * Used ONLY while the QIMISYU contracts are not deployed yet, and always
 * labelled as demo in the UI. Swap quotes, balances and swap execution are
 * live against the QIMISYU AMM on QMS Testnet regardless.
 */

export interface DemoNft {
  tokenId: number;
  name: string;
  priceQms: number | null; // null = not listed
  rarityRank: number;
  rarityScore: number;
  owner: string;
  hue: number;
  traits: { type: string; value: string; rarityPct: number }[];
}

const BACKGROUNDS = ["Deep Void", "Nebula", "Event Horizon", "Aurora Field"];
const CORES = ["Qubit Core", "Photon Ring", "Entangled Pair", "Superposition"];
const SHELLS = ["Crystal", "Obsidian", "Prism", "Halo"];
const SIGNALS = ["Finalized", "Coherent", "Decohering", "Locked"];

function seeded(i: number, salt: number): number {
  let x = (i * 2654435761 + salt * 40503) >>> 0;
  x ^= x >> 13;
  x = (x * 1274126177) >>> 0;
  x ^= x >> 16;
  return x >>> 0;
}

export const DEMO_NFTS: DemoNft[] = Array.from({ length: 12 }, (_, idx) => {
  const tokenId = idx + 1;
  const r = (salt: number) => seeded(tokenId, salt);
  const rarityScore = 40 + (r(9) % 60);
  const listed = r(11) % 4 !== 0;
  return {
    tokenId,
    name: `Qimisyu Genesis #${tokenId}`,
    priceQms: listed ? Math.round((0.55 + (r(7) % 220) / 100) * 100) / 100 : null,
    rarityRank: 0, // filled below
    rarityScore,
    owner: `0x${(r(13).toString(16).padStart(8, "0") + r(17).toString(16).padStart(8, "0")).slice(0, 8)}…demo`,
    hue: r(3) % 360,
    traits: [
      { type: "Background", value: BACKGROUNDS[r(1) % 4], rarityPct: 12 + (r(21) % 30) },
      { type: "Core", value: CORES[r(2) % 4], rarityPct: 8 + (r(23) % 28) },
      { type: "Shell", value: SHELLS[r(4) % 4], rarityPct: 10 + (r(27) % 32) },
      { type: "Signal", value: SIGNALS[r(5) % 4], rarityPct: 6 + (r(29) % 24) },
    ],
  };
})
  .sort((a, b) => b.rarityScore - a.rarityScore)
  .map((nft, i) => ({ ...nft, rarityRank: i + 1 }))
  .sort((a, b) => a.tokenId - b.tokenId);

export const DEMO_STATS = {
  floorQms: Math.min(...DEMO_NFTS.filter((n) => n.priceQms !== null).map((n) => n.priceQms as number)),
  listedCount: DEMO_NFTS.filter((n) => n.priceQms !== null).length,
  demoMinted: 128,
  demoOwners: 64,
  demoVolumeQms: 342.5,
};
