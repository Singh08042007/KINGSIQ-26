import React, { useEffect, useState } from 'react';

interface KingsIqEmblemProps {
  size?: number;
  logoUrl?: string | null;
  teamName?: string;
  className?: string;
}

const DEFAULT_PBKS_CREST = '/pbks-logo.png';

/**
 * Renders the active team's shield crest cleanly without extra boxed framing.
 * Supports an optional custom uploaded team logo override, falling back to the bundled
 * official PBKS shield PNG (and finally a geometric vector shield only if image load fails).
 */
export const KingsIqEmblem: React.FC<KingsIqEmblemProps> = ({
  size = 32,
  logoUrl,
  teamName = 'Punjab Kings',
  className = '',
}) => {
  const [src, setSrc] = useState<string>(logoUrl || DEFAULT_PBKS_CREST);
  const [vectorFallback, setVectorFallback] = useState(false);

  useEffect(() => {
    setSrc(logoUrl || DEFAULT_PBKS_CREST);
    setVectorFallback(false);
  }, [logoUrl]);

  if (!vectorFallback) {
    return (
      <img
        src={src}
        alt={`${teamName} Crest`}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`shrink-0 object-contain drop-shadow-[0_2px_8px_rgba(225,29,37,0.28)] select-none ${className}`}
        onError={() => {
          if (src !== DEFAULT_PBKS_CREST) {
            setSrc(DEFAULT_PBKS_CREST);
          } else {
            setVectorFallback(true);
          }
        }}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="KINGSIQ Shield Crest"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M20 2.5L35 8V19.6C35 28.4 28.7 35 20 37.8C11.3 35 5 28.4 5 19.6V8L20 2.5Z"
        fill="var(--brand-crimson)"
      />
      <path
        d="M20 4.8L32.6 9.5V19.4C32.6 26.8 27.3 32.5 20 35C12.7 32.5 7.4 26.8 7.4 19.4V9.5L20 4.8Z"
        stroke="rgba(255,255,255,0.65)"
        strokeWidth="1.2"
        fill="rgba(3,3,5,0.22)"
      />
      <path
        d="M12.5 14L15.6 10.6L20 13.8L24.4 10.6L27.5 14L26 16.5H14L12.5 14Z"
        fill="#FAFAFA"
      />
      <path
        d="M14.5 19.5V29.5"
        stroke="#FAFAFA"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M25.5 19.5L17.8 24.5L25.8 29.5"
        stroke="#FAFAFA"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="24.5" r="1.4" fill="var(--brand-gold)" />
    </svg>
  );
};
