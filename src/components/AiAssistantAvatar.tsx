import React from 'react';
import { Sparkles } from 'lucide-react';
import { useApp } from './AppContext';

export const AiAssistantAvatar: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => {
  const { setCommandBarOpen } = useApp();

  return (
    <button
      type="button"
      onClick={() => setCommandBarOpen(true)}
      aria-label="Open LifeOS AI Command Bar (Ctrl+K)"
      title="Open AI Command Bar (Ctrl+K)"
      className={`group relative flex items-center justify-center rounded-full os-avatar-orb border border-white/40 cursor-pointer focus:outline-none transition-transform hover:scale-105 active:scale-95 ${
        compact ? 'w-11 h-11' : 'w-14 h-14'
      } ${className}`}
    >
      <Sparkles className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} text-white drop-shadow`} />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full border border-white/30 scale-110 opacity-0 group-hover:opacity-100 transition-opacity"
      />
    </button>
  );
};
