import type { MetadataRoute } from "next";

function siteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (raw) {
    try {
      return new URL(raw).origin;
    } catch {
      // fall through to the default below
    }
  }
  return "https://qimisyu.vercel.app";
}

/**
 * Static public routes only. Collection and profile pages are dynamic
 * (registry / on-chain names) and are discovered through links until
 * there is an indexer to enumerate them honestly.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  const routes = [
    "",
    "/drops",
    "/launchpad",
    "/launch",
    "/marketplace",
    "/collection/qimisyu-genesis",
    "/swap",
  ];
  return routes.map((route) => ({ url: `${origin}${route}` }));
}
