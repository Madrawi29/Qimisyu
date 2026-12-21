import { ImageResponse } from "next/og";

export const alt = "QIMISYU — The quantum-ready NFT marketplace on QMS";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Social share card (Facebook / X / Telegram link previews).
// Origami sleeping cat (variant 4, chosen by Mad); shapes match public/logo.svg.
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: "linear-gradient(135deg, #1b1440 0%, #0a0a18 70%)",
          padding: "70px 80px",
          fontFamily: "sans-serif",
        }}
      >
        <svg width="430" height="430" viewBox="0 0 512 512">
          <g stroke="#0a0a1e" strokeWidth="7" strokeLinejoin="round">
    
    <polygon points="150,300 330,252 262,398 168,382" fill="#4f6df5"/>
    <polygon points="330,252 404,300 372,398 262,398" fill="#6d4bd8"/>
    <polygon points="322,150 404,300 330,252" fill="#5b8cff"/>
    <polygon points="262,128 372,140 322,150" fill="#7c5cff"/>
    
    <polygon points="322,150 372,140 428,214 404,300" fill="#67e8f9"/>
    <polygon points="404,300 428,214 444,322 372,398" fill="#7deffc"/>
    <polygon points="372,398 444,322 420,420 306,448" fill="#67e8f9"/>
    <polygon points="306,448 420,420 262,398" fill="#8ef2fd"/>
    <polygon points="262,398 306,448 150,428 168,382" fill="#67e8f9"/>
    <polygon points="168,382 150,428 96,352 120,300" fill="#7deffc"/>
    <polygon points="120,300 96,352 96,262 132,238" fill="#5b8cff"/>
    <polygon points="262,128 372,140 404,300 330,252 286,196" fill="#6d4bd8"/>
    <polygon points="116,258 176,268 168,382 120,300" fill="#4f6df5"/>
    
    <polygon points="96,196 150,138 196,150 176,268 116,258" fill="#8b6cff"/>
    <polygon points="150,138 262,128 286,196 226,262 176,268 196,150" fill="#7c5cff"/>
    
    <polygon points="84,158 150,146 116,206" fill="#6d4bd8"/>
    <polygon points="84,158 132,168 116,206" fill="#5b8cff"/>
    <polygon points="206,132 226,78 262,128" fill="#8b6cff"/>
    <polygon points="226,78 244,130 262,128" fill="#5b8cff"/>
    
    <polygon points="150,262 196,248 206,300 162,306" fill="#5b8cff"/>
    <polygon points="226,240 276,232 292,268 240,282" fill="#4f6df5"/>
  </g>
  
  <path d="M126 222 Q146 234 166 222" fill="none" stroke="#14103a" strokeWidth="9" strokeLinecap="round"/>
  <path d="M216 206 Q234 220 252 204" fill="none" stroke="#14103a" strokeWidth="9" strokeLinecap="round"/>
        </svg>
        <div style={{ display: "flex", flexDirection: "column", marginLeft: 64 }}>
          <div style={{ fontSize: 104, fontWeight: 800, letterSpacing: 4, color: "#ffffff" }}>
            QIMISYU
          </div>
          <div style={{ fontSize: 40, lineHeight: 1.3, color: "#c4b5fd", marginTop: 18, maxWidth: 560 }}>
            The quantum-ready NFT marketplace on QMS
          </div>
          <div style={{ fontSize: 30, color: "#67e8f9", marginTop: 30 }}>
            Launchpad · Marketplace · Swap · QIMISYU AMM
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
