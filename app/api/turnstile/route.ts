import { NextResponse } from "next/server";

/**
 * Server-side Cloudflare Turnstile validation.
 *
 * The widget in the browser only produces a token; per Cloudflare's docs the
 * token must not be trusted until the backend validates it with the
 * Siteverify API using the widget's secret key. The secret lives only in
 * the TURNSTILE_SECRET_KEY environment variable (set it in Vercel, never
 * with a NEXT_PUBLIC_ prefix, never in code or chat).
 */
export async function POST(request: Request) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return NextResponse.json(
      { success: false, error: "turnstile-not-configured" },
      { status: 503 },
    );
  }

  let token: unknown;
  try {
    const body = (await request.json()) as { token?: unknown };
    token = body.token;
  } catch {
    return NextResponse.json({ success: false, error: "bad-request" }, { status: 400 });
  }
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return NextResponse.json({ success: false, error: "missing-token" }, { status: 400 });
  }

  const form = new URLSearchParams({ secret, response: token });
  const forwardedFor = request.headers.get("x-forwarded-for");
  const remoteIp = forwardedFor?.split(",")[0]?.trim();
  if (remoteIp) form.set("remoteip", remoteIp);

  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form },
    );
    const outcome = (await response.json()) as { success?: boolean };
    return NextResponse.json(
      { success: outcome.success === true },
      { status: outcome.success === true ? 200 : 403 },
    );
  } catch {
    return NextResponse.json({ success: false, error: "siteverify-unreachable" }, { status: 502 });
  }
}
