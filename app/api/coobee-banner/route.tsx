import { ImageResponse } from "next/og";

// Coobee Origami Cats collection banner (1680x720), served at
// /coobee-banner.png for the Launch form's Banner link field.
// Artwork: real Coobee tokens #140, #448 (rarest) and #488 from IPFS.
const CID = "bafybeidtk4t3jhutzg4pcyej6myet3mk5pjzp4mfmklyanteis5tip5h3a";
const art = (id: number) => `https://gateway.pinata.cloud/ipfs/${CID}/${id}.png`;

export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          overflow: "hidden",
          background: "linear-gradient(115deg, #1b1bd8 0%, #2727e6 45%, #10104a 100%)",
          fontFamily: "sans-serif",
        }}
      >
        {/* soft color blobs */}
        <div style={{ position: "absolute", right: -180, top: -260, width: 640, height: 640, borderRadius: 9999, background: "#ff5a8f", opacity: 0.55, display: "flex" }} />
        <div style={{ position: "absolute", left: -140, bottom: -300, width: 520, height: 520, borderRadius: 9999, background: "#67e8f9", opacity: 0.35, display: "flex" }} />
        <div style={{ position: "absolute", left: 620, top: 56, width: 18, height: 18, borderRadius: 9999, background: "#fff8ec", display: "flex" }} />
        <div style={{ position: "absolute", left: 760, top: 620, width: 12, height: 12, borderRadius: 9999, background: "#ffb3c9", display: "flex" }} />
        <div style={{ position: "absolute", left: 90, top: 70, width: 12, height: 12, borderRadius: 9999, background: "#67e8f9", display: "flex" }} />

        {/* copy */}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", paddingLeft: 96, width: 860 }}>
          <div style={{ display: "flex", alignSelf: "flex-start", background: "#ff5a8f", color: "#ffffff", fontSize: 30, fontWeight: 800, letterSpacing: 4, padding: "12px 28px", borderRadius: 9999 }}>
            505 UNIQUE CATS
          </div>
          <div style={{ display: "flex", color: "#fff8ec", fontSize: 150, fontWeight: 900, letterSpacing: 2, lineHeight: 1.02, marginTop: 30 }}>
            COOBEE
          </div>
          <div style={{ display: "flex", color: "#ffb3c9", fontSize: 64, fontWeight: 900, letterSpacing: 10, marginTop: 6 }}>
            ORIGAMI CATS
          </div>
          <div style={{ display: "flex", color: "#e1e5fb", fontSize: 34, fontWeight: 600, marginTop: 30, lineHeight: 1.35, width: 700 }}>
            Sleeping origami cats with rare traits, crowns, halos and quantum auras.
          </div>
          <div style={{ display: "flex", color: "#67e8f9", fontSize: 28, fontWeight: 800, letterSpacing: 5, marginTop: 38 }}>
            QIMISYU · QMS TESTNET
          </div>
        </div>

        {/* artwork cards */}
        <div style={{ position: "absolute", right: 430, top: 150, display: "flex", transform: "rotate(-8deg)", borderRadius: 36, overflow: "hidden", border: "10px solid #fff8ec" }}>
          <img src={art(140)} width={330} height={330} alt="" />
        </div>
        <div style={{ position: "absolute", right: 56, top: 190, display: "flex", transform: "rotate(7deg)", borderRadius: 36, overflow: "hidden", border: "10px solid #fff8ec" }}>
          <img src={art(488)} width={330} height={330} alt="" />
        </div>
        <div style={{ position: "absolute", right: 238, top: 96, display: "flex", borderRadius: 44, overflow: "hidden", border: "12px solid #ff5a8f" }}>
          <img src={art(448)} width={470} height={470} alt="" />
        </div>
        <div style={{ position: "absolute", right: 330, bottom: 84, display: "flex", background: "#fff8ec", color: "#10104a", fontSize: 30, fontWeight: 900, letterSpacing: 2, padding: "14px 30px", borderRadius: 9999 }}>
          RAREST · #448
        </div>
      </div>
    ),
    {
      width: 1680,
      height: 720,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    },
  );
}
