import Link from "next/link";

/**
 * Public landing page ("/"). Explains QIMISYU before entering the app:
 * hero with the origami-cat mascot overlapping a mint preview card,
 * what is inside, three steps, scheduled launches (Upcoming Drops),
 * fees, and a footer with GitHub / Discord QMS / QMSScan links.
 * Enter app goes to /drops; the Turnstile gate only appears there.
 */

const GITHUB_URL = "https://github.com/Madrawi29/Qimisyu";
const DISCORD_URL = "https://discord.com/invite/qmsnetwork";
const QMSSCAN_URL = "https://testnet.qmsscan.io";

/** Origami sleeping cat (Mad's logo), recolored pink/cyan for the hero. */
function OrigamiCat({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 512 512"
      role="img"
      aria-label="QIMISYU origami cat mascot"
    >
      <g stroke="#10104a" strokeWidth="7" strokeLinejoin="round">
        <polygon points="150,300 330,252 262,398 168,382" fill="#ff7aa8" />
        <polygon points="330,252 404,300 372,398 262,398" fill="#f7257a" />
        <polygon points="322,150 404,300 330,252" fill="#ff91b1" />
        <polygon points="262,128 372,140 322,150" fill="#ff5a8f" />
        <polygon points="322,150 372,140 428,214 404,300" fill="#67e8f9" />
        <polygon points="404,300 428,214 444,322 372,398" fill="#7deffc" />
        <polygon points="372,398 444,322 420,420 306,448" fill="#67e8f9" />
        <polygon points="306,448 420,420 262,398" fill="#8ef2fd" />
        <polygon points="262,398 306,448 150,428 168,382" fill="#67e8f9" />
        <polygon points="168,382 150,428 96,352 120,300" fill="#7deffc" />
        <polygon points="120,300 96,352 96,262 132,238" fill="#ff91b1" />
        <polygon points="262,128 372,140 404,300 330,252 286,196" fill="#f7257a" />
        <polygon points="116,258 176,268 168,382 120,300" fill="#ff7aa8" />
        <polygon points="96,196 150,138 196,150 176,268 116,258" fill="#ffb3c9" />
        <polygon points="150,138 262,128 286,196 226,262 176,268 196,150" fill="#ff91b1" />
        <polygon points="84,158 150,146 116,206" fill="#f7257a" />
        <polygon points="84,158 132,168 116,206" fill="#ff7aa8" />
        <polygon points="206,132 226,78 262,128" fill="#ffb3c9" />
        <polygon points="226,78 244,130 262,128" fill="#ff7aa8" />
        <polygon points="150,262 196,248 206,300 162,306" fill="#ff91b1" />
        <polygon points="226,240 276,232 292,268 240,282" fill="#ff7aa8" />
      </g>
      <path
        d="M126 222 Q146 234 166 222"
        fill="none"
        stroke="#10104a"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M216 206 Q234 220 252 204"
        fill="none"
        stroke="#10104a"
        strokeWidth="9"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 1.28.41.36.78 1.06 0 2.14v3.17c0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
    </svg>
  );
}

function DiscordIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.011c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .079.01c.12.099.246.198.373.292a.077.077 0 0 1-.006.128 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

/** Blockscout symbol (three bars), white for the navy footer. */
function BlockscoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="3.5" width="4.4" height="17" rx="2.2" />
      <rect x="17.1" y="3.5" width="4.4" height="17" rx="2.2" />
      <rect x="9.8" y="9" width="4.4" height="11.5" rx="2.2" />
      <rect x="6.9" y="3.5" width="3.2" height="3.4" rx="1.2" />
      <rect x="13.9" y="3.5" width="3.2" height="3.4" rx="1.2" />
    </svg>
  );
}

export default function LandingPage() {
  return (
    <div className="landing">
      {/* ---------------------------------------------------------- hero */}
      <section className="landing-hero">
        <header className="landing-header">
          <Link href="/" className="landing-brand" aria-label="QIMISYU home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.svg" alt="" width={40} height={40} />
            QIMISYU
          </Link>
          <nav className="landing-nav" aria-label="Landing">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#fees">Fees</a>
          </nav>
          <Link href="/drops" className="landing-btn landing-btn-white">
            Enter app
          </Link>
        </header>

        <div className="landing-hero-grid">
          <div>
            <p className="landing-eyebrow">Quantum-ready · QMS Testnet · No real funds</p>
            <h1 className="landing-display">Mint, trade, launch NFTs on QMS.</h1>
            <p className="landing-lede">
              One playful home for drops, marketplace, creator launch, and swap.
              Log in with email, Google, or your wallet.
            </p>
            <div className="landing-actions">
              <Link href="/drops" className="landing-btn landing-btn-pink">
                Enter app
              </Link>
              <a href="#how" className="landing-btn landing-btn-outline">
                See how it works
              </a>
            </div>
          </div>

          <div className="landing-demo-wrap">
            <OrigamiCat className="landing-mascot" />
            <div className="landing-demo" aria-label="Mint preview">
              <div className="landing-demo-price">0.5 QMS</div>
              <dl className="landing-demo-rows">
                <div>
                  <dt>Collection</dt>
                  <dd>Qimisyu Genesis</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>Live drop</dd>
                </div>
                <div>
                  <dt>Mint</dt>
                  <dd>Public mint on QMS Testnet</dd>
                </div>
              </dl>
              <Link href="/collection/qimisyu-genesis" className="landing-btn landing-btn-navy landing-btn-block">
                Mint with QIMISYU
              </Link>
              <p className="landing-demo-note">
                Preview only. Test QMS has no monetary value.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------- one app band */}
      <section className="landing-band landing-band-pink">
        <div className="landing-inner landing-split">
          <div>
            <h2 className="landing-display">One app for the whole drop.</h2>
            <p>
              Find a live mint, collect it, list it, make an offer, or launch a
              collection of your own — without leaving QIMISYU.
            </p>
          </div>
          <div className="landing-menu-card">
            <p className="landing-menu-title">Inside QIMISYU</p>
            <ul>
              <li>Drops</li>
              <li>Marketplace</li>
              <li>Launch</li>
              <li>Swap</li>
              <li>Profile</li>
            </ul>
            <Link href="/drops" className="landing-btn landing-btn-navy">
              Open the app
            </Link>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- steps */}
      <section className="landing-band landing-band-white" id="how">
        <div className="landing-inner">
          <h2 className="landing-display">Start in three taps.</h2>
          <div className="landing-steps">
            <article>
              <span className="landing-step-num">1</span>
              <h3>Log in</h3>
              <p>Email, Google, or wallet. No wallet yet? QIMISYU creates one for you.</p>
            </article>
            <article>
              <span className="landing-step-num">2</span>
              <h3>Get test QMS</h3>
              <p>Use the QMS faucet for testnet gas. It costs nothing and has no monetary value.</p>
            </article>
            <article>
              <span className="landing-step-num">3</span>
              <h3>Mint or launch</h3>
              <p>Collect a drop, trade in the marketplace, or deploy your own collection.</p>
            </article>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ features */}
      <section className="landing-band landing-band-lavender" id="features">
        <div className="landing-inner">
          <h2 className="landing-display">Made for collectors and creators.</h2>
          <p className="landing-band-lede">Simple on the surface, on-chain underneath.</p>
          <div className="landing-features">
            <Link href="/drops" className="landing-feature">
              <h3>Drops</h3>
              <p>Live and upcoming mints, read from contracts.</p>
            </Link>
            <Link href="/marketplace" className="landing-feature">
              <h3>Marketplace</h3>
              <p>Buy, list, cancel, and make escrowed offers.</p>
            </Link>
            <Link href="/launch" className="landing-feature">
              <h3>Launch</h3>
              <p>Your contract, your royalty, your mint proceeds.</p>
            </Link>
            <Link href="/swap" className="landing-feature">
              <h3>Swap</h3>
              <p>QMS, test USDC, and test USDT through QWAP.</p>
            </Link>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ schedule */}
      <section className="landing-band landing-band-pink">
        <div className="landing-inner landing-split">
          <div>
            <h2 className="landing-display">Schedule the drop. It lands in Upcoming.</h2>
            <p>
              Pick the launch date and time in Launch. QIMISYU lists your
              collection in Upcoming Drops right away, counts down to the
              moment, and opens mint automatically when the time arrives.
            </p>
            <div className="landing-actions">
              <Link href="/launch" className="landing-btn landing-btn-navy">
                Launch a collection
              </Link>
              <Link href="/drops" className="landing-btn landing-btn-white">
                See Upcoming Drops
              </Link>
            </div>
          </div>
          <div className="landing-schedule-card" aria-label="Launch schedule preview">
            <h3>Launch timing</h3>
            <div className="landing-option">
              <span className="landing-dot" aria-hidden="true" />
              <div>
                <strong>Open now</strong>
                <span>Public mint starts right after deploy.</span>
              </div>
            </div>
            <div className="landing-option landing-option-selected">
              <span className="landing-dot" aria-hidden="true" />
              <div>
                <strong>Schedule launch</strong>
                <span>Appears in Upcoming Drops automatically.</span>
              </div>
            </div>
            <div className="landing-schedule-date">
              <span>Mint opens</span>
              <strong>Your date · your time</strong>
            </div>
            <div className="landing-schedule-meta">
              <span className="landing-badge">UPCOMING DROP</span>
              <span className="landing-countdown">Countdown in the app</span>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- fees */}
      <section className="landing-band landing-band-white" id="fees">
        <div className="landing-inner">
          <h2 className="landing-display">Clear before you confirm.</h2>
          <div className="landing-fees">
            <article>
              <h3>Marketplace fee</h3>
              <p className="landing-fee-value">2%</p>
              <p>Shown before every purchase.</p>
            </article>
            <article>
              <h3>Creator royalty</h3>
              <p className="landing-fee-value">Upfront</p>
              <p>Set by the creator and displayed before you approve.</p>
            </article>
            <article>
              <h3>Every transaction</h3>
              <p className="landing-fee-value">QMSScan</p>
              <p>Follow each mint, sale, offer, and swap on-chain.</p>
            </article>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ final CTA */}
      <section className="landing-band landing-band-pink landing-final">
        <div className="landing-inner">
          <h2 className="landing-display">Ready when the cat wakes up.</h2>
          <Link href="/drops" className="landing-btn landing-btn-navy landing-btn-large">
            Enter QIMISYU
          </Link>
        </div>
      </section>

      {/* -------------------------------------------------------- footer */}
      <footer className="landing-footer">
        <div className="landing-inner landing-footer-grid">
          <p>
            <strong>QIMISYU · QMS Testnet</strong>
            <br />
            Test tokens have no monetary value. Never share a seed phrase or
            private key.
          </p>
          <div className="landing-footer-links">
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="QIMISYU GitHub repository">
              <GitHubIcon />
              GitHub
            </a>
            <a href={DISCORD_URL} target="_blank" rel="noreferrer" aria-label="QMS Discord">
              <DiscordIcon />
              Discord QMS
            </a>
            <a href={QMSSCAN_URL} target="_blank" rel="noreferrer" aria-label="QMSScan QMS explorer">
              <BlockscoutIcon />
              QMSScan
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
