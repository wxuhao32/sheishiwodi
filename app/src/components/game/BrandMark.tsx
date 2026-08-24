export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 280 220"
      className={className}
      aria-hidden
      fill="none"
    >
      <g filter="url(#s)">
        <rect x="28" y="38" width="132" height="168" rx="22" fill="#fffcf8" transform="rotate(-11 28 38)" />
        <rect x="28" y="38" width="132" height="168" rx="22" stroke="#1c1917" strokeOpacity="0.08" transform="rotate(-11 28 38)" />
      </g>
      <g filter="url(#s)">
        <rect x="86" y="22" width="132" height="168" rx="22" fill="#fffcf8" transform="rotate(8 86 22)" />
        <rect x="86" y="22" width="132" height="168" rx="22" stroke="#1c1917" strokeOpacity="0.08" transform="rotate(8 86 22)" />
      </g>
      <g filter="url(#s)">
        <rect x="74" y="28" width="132" height="168" rx="22" fill="#fffcf8" />
        <rect x="74" y="28" width="132" height="168" rx="22" stroke="#1c1917" strokeOpacity="0.1" />
        <rect x="90" y="44" width="100" height="136" rx="14" stroke="#1f4e46" strokeOpacity="0.35" strokeWidth="1.4" />
        <text
          x="140"
          y="128"
          textAnchor="middle"
          fill="#1f4e46"
          fontSize="54"
          fontFamily="Noto Serif SC, serif"
          fontWeight="600"
        >
          ?
        </text>
        <text
          x="140"
          y="158"
          textAnchor="middle"
          fill="#6f6963"
          fontSize="11"
          fontFamily="Noto Sans SC, sans-serif"
          letterSpacing="0.28em"
        >
          身份
        </text>
      </g>
      <defs>
        <filter id="s" x="0" y="0" width="280" height="220" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#1c1917" floodOpacity="0.1" />
        </filter>
      </defs>
    </svg>
  );
}
