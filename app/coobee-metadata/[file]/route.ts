import {
  COOBEE_DESCRIPTION,
  COOBEE_IMAGE_CID,
  COOBEE_SUPPLY,
  COOBEE_TRAITS,
  COOBEE_TRAIT_TYPES,
} from "@/lib/coobee-metadata";

// Public NFT metadata for Coobee Origami Cats:
//   https://qimisyu.vercel.app/coobee-metadata/{tokenId}.json
// The artwork itself stays on IPFS; this route only serves the JSON.
const HEADERS = {
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=31536000, immutable",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const match = /^([1-9][0-9]*)\.json$/.exec(file);
  const tokenId = match ? Number(match[1]) : NaN;
  if (!Number.isInteger(tokenId) || tokenId < 1 || tokenId > COOBEE_SUPPLY) {
    return Response.json({ error: "Not found" }, { status: 404, headers: HEADERS });
  }

  const values = COOBEE_TRAITS[tokenId - 1];
  return Response.json(
    {
      name: `Coobee #${tokenId}`,
      description: COOBEE_DESCRIPTION,
      image: `ipfs://${COOBEE_IMAGE_CID}/${tokenId}.png`,
      attributes: COOBEE_TRAIT_TYPES.map((trait_type, index) => ({
        trait_type,
        value: values[index],
      })),
    },
    { headers: HEADERS },
  );
}
