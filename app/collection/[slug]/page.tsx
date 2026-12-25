import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Address } from "viem";
import { MarketplaceGrid } from "@/components/MarketplaceGrid";
import { fetchCollection } from "@/lib/collections";
import { GENESIS, QIMISYU_CONTRACTS } from "@/lib/config";

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

/**
 * Collection routes: the Genesis slug, or any collection contract
 * address (registry, locally launched, or a shared direct link).
 * Anything else is a 404; an address whose collection cannot be read
 * gets the grid's honest not-found state.
 */
function resolveAddress(slug: string): Address | undefined {
  if (slug === GENESIS.slug) return QIMISYU_CONTRACTS.genesisCollection;
  if (ADDRESS_PATTERN.test(slug)) return slug as Address;
  return undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const address = resolveAddress(slug);
  if (!address) return { title: "Collection not found · QIMISYU" };

  // Title/description from the collection itself; the contract address
  // never appears in metadata.
  const info = await fetchCollection(address).catch(() => undefined);
  if (info) {
    return {
      title: `${info.name} · QIMISYU`,
      description: info.description || undefined,
      openGraph: {
        title: `${info.name} · QIMISYU`,
        description: info.description || undefined,
        images: info.bannerUrl ? [info.bannerUrl] : undefined,
      },
    };
  }
  return {
    title: slug === GENESIS.slug ? `${GENESIS.name} · QIMISYU` : "Collection · QIMISYU",
  };
}

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const address = resolveAddress(slug);
  if (!address) notFound();
  return <MarketplaceGrid address={address} />;
}
