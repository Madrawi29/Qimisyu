import type { Metadata } from "next";
import { PublicProfile } from "@/components/PublicProfile";

/**
 * Public profile by username. Metadata carries the name only — the
 * wallet address behind it is resolved client-side and never rendered.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const safeName = /^[A-Za-z0-9_]{3,20}$/.test(name) ? name : "QIMISYU user";
  return {
    title: `${safeName} · QIMISYU`,
    description: `${safeName}'s QIMISYU profile: Genesis items, listings, offers and activity on QMS Testnet.`,
  };
}

export default async function UserPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  return <PublicProfile name={decodeURIComponent(name)} />;
}
