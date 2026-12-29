import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, className = '' }) => {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500/35 via-blue-500/30 to-cyan-400/30 border border-white/25 shadow-[0_0_20px_rgba(139,92,246,0.38)] shrink-0">
        <svg
          width="19"
          height="19"
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="lifeos_gem" x1="4" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
              <stop stopColor="#C4B5FD" />
              <stop offset="0.5" stopColor="#60A5FA" />
              <stop offset="1" stopColor="#22D3EE" />
            </linearGradient>
          </defs>
          <path
            d="M16 3L27.2 9.5V22.5L16 29L4.8 22.5V9.5L16 3Z"
            fill="url(#lifeos_gem)"
            fillOpacity="0.28"
            stroke="url(#lifeos_gem)"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M16 8.5C16.55 11.7 18.3 13.45 21.5 14C18.3 14.55 16.55 16.3 16 19.5C15.45 16.3 13.7 14.55 10.5 14C13.7 13.45 15.45 11.7 16 8.5Z"
            fill="url(#lifeos_gem)"
          />
        </svg>
      </span>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight">
          LifeOS <span className="os-gradient-text">AI</span>
        </span>
      )}
    </span>
  );
};
