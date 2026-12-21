import { notFound } from "next/navigation";
import { MarketplaceGrid } from "@/components/MarketplaceGrid";
import { GENESIS } from "@/lib/config";

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (slug !== GENESIS.slug) notFound();
  return <MarketplaceGrid heading={GENESIS.name} />;
}
