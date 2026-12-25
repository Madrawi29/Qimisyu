import { NextResponse } from "next/server";

/**
 * Server-side Cloudflare Turnstile validation.
 *
 * The widget in the browser only produces a token; per Cloudflare's docs the
 * token must not be trusted until the backend validates it with the
 * Siteverify API using the widget's secret key. The secret lives only in
 * the TURNSTILE_SECRET_KEY environment variable (set it in Vercel, never
 * with a NEXT_PUBLIC_ prefix, never in code or chat).
 *
 * Fail-closed: no secret configured -> 503, never a pass. A simple
 * in-memory per-IP rate limit blunts token-guessing floods; it is per
 * serverless instance (best-effort, not a distributed limiter), which is
 * proportionate for a testnet entry check. When Siteverify reports the
 * hostname the token was minted for, it must match this request's host,
 * so a token solved on another site cannot be replayed here.
 */

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  // Keep the map bounded on a long-lived instance.
  if (hits.size > 5_000) {
    for (const [key, times] of hits) {
      if (times.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) hits.delete(key);
    }
  }
  return recent.length > RATE_LIMIT_MAX;
}

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export async function POST(request: Request) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return json({ success: false, error: "turnstile-not-configured" }, 503);
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const remoteIp =
    forwardedFor?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  if (rateLimited(remoteIp)) {
    return json({ success: false, error: "rate-limited" }, 429);
  }

  let token: unknown;
  try {
    const body = (await request.json()) as { token?: unknown };
    token = body.token;
  } catch {
    return json({ success: false, error: "bad-request" }, 400);
  }
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return json({ success: false, error: "missing-token" }, 400);
  }

  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp !== "unknown") form.set("remoteip", remoteIp);

  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form, signal: AbortSignal.timeout(10_000) },
    );
    const outcome = (await response.json()) as {
      success?: boolean;
      hostname?: string;
    };
    if (outcome.success !== true) {
      return json({ success: false }, 403);
    }
    // Hostname check when Siteverify provides it: the token must have
    // been minted for the host serving this request (production domain,
    // preview domain and localhost each validate against themselves).
    const host = (
      request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? ""
    )
      .split(",")[0]
      .trim()
      .split(":")[0]
      .toLowerCase();
    if (outcome.hostname && host && outcome.hostname.toLowerCase() !== host) {
      return json({ success: false, error: "hostname-mismatch" }, 403);
    }
    return json({ success: true }, 200);
  } catch {
    return json({ success: false, error: "siteverify-unreachable" }, 502);
  }
}
