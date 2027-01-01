import React from 'react';

interface OpenCodeLogoProps {
  className?: string;
  size?: 'lg' | 'md';
}

/**
 * Pixel-block geometric "opencode" wordmark matching the reference OpenCode desktop UI.
 */
export const OpenCodeLogo: React.FC<OpenCodeLogoProps> = ({ className = '', size = 'lg' }) => {
  const width = size === 'lg' ? 328 : 228;
  const height = size === 'lg' ? 74 : 52;

  return (
    <svg
      viewBox="0 0 304 68"
      width={width}
      height={height}
      className={`select-none max-w-[78vw] h-auto ${className}`}
      aria-label="opencode"
      role="img"
    >
      {/* "open" — subtle muted dark gray matching OpenCode Desktop v2 */}
      <g fill="#27272A">
        {/* o */}
        <path d="M8 20h28v28H8V20zm7 7v14h14V27H15z" />
        {/* p */}
        <path d="M44 20h28v28H51v14h-7V20zm7 7v14h14V27H51z" />
        {/* e */}
        <path d="M80 20h28v17H87v4h21v7H80V20zm7 7v5h14v-5H87z" />
        {/* n */}
        <path d="M116 20h28v28h-7V27h-14v21h-7V20z" />
      </g>

      {/* "code" — slightly lighter charcoal matching OpenCode Desktop v2 */}
      <g fill="#3F3F46" transform="translate(-8, 0)">
        {/* c */}
        <path d="M160 20h28v7h-21v14h21v7h-28V20z" />
        {/* o */}
        <path d="M196 20h28v28h-28V20zm7 7v14h14V27H203z" />
        {/* d */}
        <path d="M253 8h7v40h-28V20h21V8zm-14 19v14h14V27h-14z" />
        {/* e */}
        <path d="M268 20h28v17h-21v4h21v7h-28V20zm7 7v5h14v-5h-14z" />
      </g>
    </svg>
  );
};
