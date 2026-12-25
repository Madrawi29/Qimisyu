import Link from "next/link";

export default function NotFound() {
  return (
    <section className="not-found">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" width={84} height={84} />
      <h1>Page not found</h1>
      <p>This page does not exist — the cat checked twice.</p>
      <div className="hero-actions" style={{ justifyContent: "center" }}>
        <Link href="/drops" className="btn btn-primary">
          Back to Drops
        </Link>
        <Link href="/marketplace" className="btn">
          Marketplace
        </Link>
      </div>
    </section>
  );
}
