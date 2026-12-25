"use client";

import { useState } from "react";

/**
 * Token artwork. With `imageUrl` (real metadata image) it renders that
 * image, falling back to the deterministic generative art if the image
 * fails to load. Without it, the generative art is the honest
 * placeholder (Genesis has no on-chain baseURI yet).
 *
 * Generative art: quantum theme, entangled rings + qubit core.
 * Same tokenId -> same art.
 */
export function NftArt({
  tokenId,
  hue,
  size = "100%",
  imageUrl,
  label,
}: {
  tokenId: number;
  hue?: number;
  size?: string;
  /** Real metadata image URL; generative art is the fallback. */
  imageUrl?: string;
  /** Accessible name; defaults to the Genesis item name. */
  label?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const resolvedHue = hue ?? (tokenId * 47) % 360;
  const alt = label ?? `Qimisyu Genesis #${tokenId}`;

  if (imageUrl && failedSrc !== imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        onError={() => setFailedSrc(imageUrl)}
        style={{
          display: "block",
          width: size,
          height: size,
          aspectRatio: "1",
          objectFit: "cover",
        }}
      />
    );
  }

  const id = `g${tokenId}-${resolvedHue}`;
  const rings = [0, 60, 120].map((deg) => deg + (tokenId % 7) * 9);
  return (
    <svg viewBox="0 0 400 400" width={size} height={size} role="img" aria-label={`${alt} art`}>
      <defs>
        <radialGradient id={`${id}-bg`} cx="50%" cy="38%" r="80%">
          <stop offset="0%" stopColor={`hsl(${resolvedHue} 85% 26%)`} />
          <stop offset="55%" stopColor={`hsl(${(resolvedHue + 40) % 360} 80% 13%)`} />
          <stop offset="100%" stopColor="#070812" />
        </radialGradient>
        <radialGradient id={`${id}-core`} cx="42%" cy="38%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor={`hsl(${resolvedHue} 95% 72%)`} />
          <stop offset="100%" stopColor={`hsl(${(resolvedHue + 70) % 360} 90% 45%)`} />
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${id}-bg)`} />
      {Array.from({ length: 26 }, (_, i) => {
        const x = ((i * 137 + tokenId * 53) % 380) + 10;
        const y = ((i * 89 + tokenId * 31) % 380) + 10;
        return <circle key={i} cx={x} cy={y} r={i % 5 === 0 ? 2.4 : 1.3} fill="#ffffff" opacity={0.25 + (i % 4) * 0.15} />;
      })}
      {rings.map((deg, i) => (
        <ellipse
          key={deg}
          cx="200"
          cy="200"
          rx={148 - i * 16}
          ry={52 - i * 6}
          fill="none"
          stroke={`hsl(${(resolvedHue + i * 45) % 360} 90% 68%)`}
          strokeWidth="3"
          opacity={0.85 - i * 0.18}
          transform={`rotate(${deg} 200 200)`}
        />
      ))}
      <circle cx="200" cy="200" r="58" fill={`url(#${id}-core)`} />
      <circle cx="200" cy="200" r="58" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.5" />
      <text x="200" y="368" textAnchor="middle" fill="#ffffff" fillOpacity="0.75" fontSize="17" fontFamily="monospace">
        #{tokenId}
      </text>
    </svg>
  );
}
