import React from 'react';

export interface FerqoraLogoProps {
  readonly variant?: 'mark' | 'lockup';
  readonly theme?: 'light' | 'dark' | 'mono';
  readonly size?: number;
  readonly badge?: string;
}

/**
 * Canonical FERQORA "FQ Ledger Prism" Brand Mark & Horizontal Lockup
 * Direction: Sovereign Emerald (docs/brand-guidelines.md)
 */
export const FerqoraLogo: React.FC<FerqoraLogoProps> = ({
  variant = 'mark',
  theme = 'light',
  size = 28,
  badge,
}) => {
  const primary =
    theme === 'mono' ? '#000000' : theme === 'dark' ? '#FFFFFF' : '#0B1215';
  const seal =
    theme === 'mono' ? '#000000' : theme === 'dark' ? '#10B981' : '#047857';

  const mark = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path
        d="M18 6 H46 L58 18 V38 H51 V21 L43 13 H21 L13 21 V43 L21 51 H37 V58 H18 L6 46 V18 L18 6 Z"
        fill={primary}
      />
      <path
        d="M22 20 H44 V26.5 H29 V31 H40 V37.5 H29 V45 H22 V20 Z"
        fill={primary}
      />
      <path
        d="M41.5 41.5 L47 36 L58 47 L52.5 52.5 L47 47 L41.5 52.5 L36 47 L41.5 41.5 Z"
        fill={seal}
      />
    </svg>
  );

  if (variant === 'mark') {
    return mark;
  }

  return (
    <span className="fq-brand-lockup">
      {mark}
      <span className="fq-brand-wordmark">FERQORA</span>
      {badge ? <span className="fq-brand-badge">{badge}</span> : null}
    </span>
  );
};
