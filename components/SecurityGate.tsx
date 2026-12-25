"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Entry check (Cloudflare Turnstile).
 *
 * - No NEXT_PUBLIC_TURNSTILE_SITE_KEY: the gate is off and content renders
 *   immediately — a missing key must never lock visitors out (local dev,
 *   previews). Production sets the site key AND the server secret together.
 * - Site key set: the real Turnstile widget runs and its token is validated
 *   server-side via /api/turnstile (fail-closed there when the secret is
 *   configured). The browser callback alone is never trusted.
 * - Script load failure, timeout, token expiry or a failed validation all
 *   land on a "Try again" state that re-renders the widget in place — no
 *   manual reload, never stuck on "Checking…" forever.
 *
 * Passing is remembered for the browser session. This only reduces
 * automated traffic; it is not a guarantee against bots.
 */

const SESSION_KEY = "qimisyu-security-passed";
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT_TIMEOUT_MS = 15_000;
const VERIFY_TIMEOUT_MS = 15_000;

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

/** Typed locally: Privy's bundled types also declare Window.turnstile. */
function turnstileApi(): TurnstileApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as { turnstile?: TurnstileApi }).turnstile;
}

declare global {
  interface Window {
    onQimisyuTurnstile?: () => void;
  }
}

type Phase = "checking" | "passed" | "failed";

function sessionPassed(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function SecurityGate({ children }: { children: ReactNode }) {
  // No site key -> no gate at all. Session pass is checked in an effect
  // (sessionStorage is client-only), so a returning visitor may briefly
  // see the check screen; that is preferable to a hydration mismatch.
  const [phase, setPhase] = useState<Phase>(TURNSTILE_SITE_KEY ? "checking" : "passed");
  const [attempt, setAttempt] = useState(0);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const runRef = useRef(0);

  const pass = useCallback(() => {
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // storage blocked; still let this visit through
    }
    setPhase("passed");
  }, []);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    if (sessionPassed()) {
      setPhase("passed");
      return;
    }

    const run = ++runRef.current;
    const stale = () => runRef.current !== run;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const fail = () => {
      if (stale()) return;
      if (timeout) clearTimeout(timeout);
      setPhase("failed");
    };

    const verify = (token: string) => {
      const controller = new AbortController();
      const verifyTimer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
      fetch("/api/turnstile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as {
            success?: boolean;
          } | null;
          if (stale()) return;
          if (res.ok && data?.success === true) pass();
          else fail();
        })
        .catch(() => fail())
        .finally(() => clearTimeout(verifyTimer));
    };

    const renderWidget = () => {
      const turnstile = turnstileApi();
      if (stale() || !widgetRef.current || !turnstile) return;
      if (timeout) clearTimeout(timeout);
      // Fresh container contents for every attempt (retry after expiry /
      // error must not stack widgets).
      if (widgetIdRef.current) {
        try {
          turnstile.remove(widgetIdRef.current);
        } catch {
          // widget already gone
        }
        widgetIdRef.current = undefined;
      }
      widgetRef.current.innerHTML = "";
      try {
        widgetIdRef.current = turnstile.render(widgetRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: "light",
          callback: verify,
          // Expired token: reset in place so a fresh token is issued
          // without reloading the page.
          "expired-callback": () => {
            if (stale()) return;
            try {
              turnstileApi()?.reset(widgetIdRef.current);
            } catch {
              fail();
            }
          },
          "error-callback": fail,
          "timeout-callback": fail,
        });
      } catch {
        fail();
      }
    };

    // If the script never loads (offline, blocked, CDN hiccup), offer a
    // retry instead of spinning forever.
    timeout = setTimeout(fail, SCRIPT_TIMEOUT_MS);

    if (turnstileApi()) {
      renderWidget();
    } else {
      window.onQimisyuTurnstile = renderWidget;
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onQimisyuTurnstile";
      script.async = true;
      script.onerror = fail;
      document.head.appendChild(script);
    }

    return () => {
      if (timeout) clearTimeout(timeout);
    };
  }, [attempt, pass]);

  const retry = () => {
    setPhase("checking");
    setAttempt((n) => n + 1);
  };

  if (phase === "passed") return <>{children}</>;

  return (
    <div className="sec">
      <div className="card sec-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="QIMISYU" width={72} height={72} className="sec-logo" />
        <h1 className="sec-title">QIMISYU</h1>
        {phase === "checking" ? (
          <>
            <p className="muted">Quick check before you enter…</p>
            <div ref={widgetRef} className="sec-widget" />
          </>
        ) : (
          <>
            <p className="error" role="alert">
              The check could not finish. Check your connection and try again.
            </p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}
