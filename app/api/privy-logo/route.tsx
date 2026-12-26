import { ImageResponse } from "next/og";

// Privy login logo (dashboard asks for a PNG URL, 180x90 / 2:1).
// Rendered at 360x180 for sharpness on retina displays.
// Origami sleeping cat; shapes match public/logo.svg.
// Transparent background so it blends into Privy's light login modal.
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "transparent",
          fontFamily: "sans-serif",
        }}
      >
        <svg width="150" height="150" viewBox="0 0 512 512">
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
            <polygon points="150,138 262,128 286,196 226,262 176,268 196,150" fill="#ff5a8f" />
            <polygon points="84,158 150,146 116,206" fill="#f7257a" />
            <polygon points="84,158 132,168 116,206" fill="#ff91b1" />
            <polygon points="206,132 226,78 262,128" fill="#ffb3c9" />
            <polygon points="226,78 244,130 262,128" fill="#ff91b1" />
            <polygon points="150,262 196,248 206,300 162,306" fill="#ff91b1" />
            <polygon points="226,240 276,232 292,268 240,282" fill="#ff7aa8" />
          </g>
          <path d="M126 222 Q146 234 166 222" fill="none" stroke="#10104a" strokeWidth="9" strokeLinecap="round" />
          <path d="M216 206 Q234 220 252 204" fill="none" stroke="#10104a" strokeWidth="9" strokeLinecap="round" />
        </svg>
        <div
          style={{
            display: "flex",
            fontSize: 46,
            fontWeight: 800,
            letterSpacing: 3,
            color: "#10104a",
            marginLeft: 10,
          }}
        >
          QIMISYU
        </div>
      </div>
    ),
    { width: 360, height: 180, headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
  );
}
