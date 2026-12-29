import type { Tier } from '@bidverse/shared';
import { getInitials } from '../lib/themes';

interface CharacterArtworkProps {
  name: string;
  emoji: string;
  tier: Tier;
  accentColor: string;
  compact?: boolean;
}

function hashName(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const TIER_HEX: Record<Tier, string> = {
  S: '#fbbf24',
  A: '#a78bfa',
  B: '#38bdf8',
  C: '#34d399',
};

export function CharacterArtwork({
  name,
  emoji,
  tier,
  accentColor,
  compact = false,
}: CharacterArtworkProps) {
  const hash = hashName(name);
  const angle = (hash % 180) + 15;
  const tierColor = TIER_HEX[tier];
  const initials = getInitials(name);
  const gradId = `art-${hash}-${tier}`;

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-slate-950 select-none ${
        compact ? 'h-14 w-14' : 'h-24 w-24 sm:h-28 sm:w-28'
      }`}
      style={{
        boxShadow: `0 0 28px -6px ${tierColor}66`,
      }}
    >
      <svg
        viewBox="0 0 120 120"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.55" />
            <stop offset="55%" stopColor={tierColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor="#090a0f" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        <rect width="120" height="120" fill={`url(#${gradId})`} />

        {/* Dynamic geometric spotlight rays */}
        <g transform={`rotate(${angle} 60 60)`} opacity="0.22">
          <polygon points="60,60 10,0 40,0" fill={tierColor} />
          <polygon points="60,60 110,120 80,120" fill={accentColor} />
          <polygon points="60,60 120,20 120,50" fill="#ffffff" />
        </g>

        {/* Outer collectible crest ring */}
        <circle
          cx="60"
          cy="60"
          r="46"
          fill="rgba(9,10,15,0.45)"
          stroke={tierColor}
          strokeWidth="2.5"
          strokeDasharray={tier === 'S' ? 'none' : '6 4'}
        />

        {/* Subtle initials watermark */}
        <text
          x="60"
          y="68"
          textAnchor="middle"
          fill="#ffffff"
          opacity="0.12"
          fontSize="36"
          fontWeight="900"
          fontFamily="Inter, system-ui, sans-serif"
        >
          {initials}
        </text>
      </svg>

      {/* Crisp centerpiece emoji */}
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className={
            compact
              ? 'text-2xl drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]'
              : 'text-4xl sm:text-5xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]'
          }
        >
          {emoji}
        </span>
      </div>

      {/* Tier corner ribbon */}
      <div
        className="absolute bottom-1 right-1 rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-950"
        style={{ backgroundColor: tierColor }}
      >
        {tier}
      </div>
    </div>
  );
}
