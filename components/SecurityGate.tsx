"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Security check gate, Cloudflare-style: visitors pass a browser check
 * before entering the app.
 *
 * - If NEXT_PUBLIC_TURNSTILE_SITE_KEY is set (free site key from the owner's
 *   Cloudflare dashboard, Turnstile), the real Cloudflare Turnstile widget
 *   is used and its token is validated server-side via /api/turnstile
 *   (which needs TURNSTILE_SECRET_KEY in the server environment). The
 *   browser callback alone is never trusted.
 * - Otherwise a built-in browser check runs (JS execution, webdriver flag,
 *   canvas, timing). It stops naive bots/scrapers, but it is NOT Cloudflare;
 *   set the Turnstile key for the real thing.
 * Passing is remembered for the browser session.
 */

const SESSION_KEY = "qimisyu-security-passed";
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => void;
    };
    onQimisyuTurnstile?: () => void;
  }
}

type Phase = "checking" | "passed" | "failed";

export function SecurityGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const widgetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SESSION_KEY) === "1") {
        setPhase("passed");
        return;
      }
    } catch {
      // storage blocked; run the check anyway
    }

    const pass = () => {
      try {
        sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // non-fatal
      }
      setPhase("passed");
    };

    if (TURNSTILE_SITE_KEY) {
      window.onQimisyuTurnstile = () => {
        if (widgetRef.current && window.turnstile) {
          window.turnstile.render(widgetRef.current, {
            sitekey: TURNSTILE_SITE_KEY,
            theme: "dark",
            callback: (token: string) => {
              fetch("/api/turnstile", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ token }),
              })
                .then(async (res) => {
                  const data = (await res.json().catch(() => null)) as {
                    success?: boolean;
                  } | null;
                  if (res.ok && data?.success === true) pass();
                  else setPhase("failed");
                })
                .catch(() => setPhase("failed"));
            },
            "error-callback": () => setPhase("failed"),
            "expired-callback": () => setPhase("failed"),
          });
        }
      };
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onQimisyuTurnstile";
      script.async = true;
      document.head.appendChild(script);
      return;
    }

    // Built-in browser check.
    const started = performance.now();
    const timer = setTimeout(() => {
      const nav = navigator as Navigator & { webdriver?: boolean };
      let canvasOk = false;
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillText("qimisyu", 2, 2);
          canvasOk = canvas.toDataURL().length > 100;
        }
      } catch {
        canvasOk = false;
      }
      const elapsed = performance.now() - started;
      const looksHuman =
        !nav.webdriver && canvasOk && elapsed >= 900 && typeof window !== "undefined";
      if (looksHuman) pass();
      else setPhase("failed");
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  if (phase === "passed") return <>{children}</>;

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div className="card" style={{ maxWidth: 460, width: "100%", textAlign: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="QIMISYU" width={72} height={72} style={{ borderRadius: 16 }} />
        <h1 style={{ fontSize: "1.4rem", margin: "16px 0 8px" }}>QIMISYU</h1>
        {phase === "checking" ? (
          <>
            <p className="muted">Checking your browser before accessing QIMISYU…</p>
            <p className="muted small">This security check protects the marketplace from bots.</p>
            {TURNSTILE_SITE_KEY ? (
              <div ref={widgetRef} style={{ display: "flex", justifyContent: "center", marginTop: 16 }} />
            ) : (
              <p aria-label="checking" style={{ fontSize: "1.6rem", marginTop: 12 }}>
                🛡️
              </p>
            )}
          </>
        ) : (
          <>
            <p className="error">Security check failed.</p>
            <p className="muted small">
              Your browser could not be verified. Disable automation tools or try another browser,
              then reload.
            </p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}
