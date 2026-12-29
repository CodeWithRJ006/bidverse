import type { Character } from '@bidverse/shared';
import { motion } from 'framer-motion';
import { getInitials, TIER_STYLES } from '../lib/themes';

interface CharacterCardProps {
  character: Character;
  accentColor: string;
  compact?: boolean;
}

export function CharacterCard({ character, accentColor, compact = false }: CharacterCardProps) {
  const tierStyle = TIER_STYLES[character.tier];
  const initials = getInitials(character.name);

  return (
    <motion.div
      key={character.id}
      initial={{ opacity: 0, scale: 0.92, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      className={`relative overflow-hidden rounded-2xl border ${tierStyle.border} ${tierStyle.glow} bg-gradient-to-br ${tierStyle.gradient} ${
        compact ? 'p-3' : 'p-4 sm:p-5'
      }`}
      style={{
        boxShadow: `inset 0 1px 0 0 rgba(255,255,255,0.08)`,
      }}
    >
      {/* Subtle theme accent top bar */}
      <div
        className="absolute inset-x-0 top-0 h-1"
        style={{ backgroundColor: accentColor }}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`relative flex shrink-0 items-center justify-center rounded-xl border border-white/15 bg-slate-950/70 font-bold tracking-wider text-white ${
              compact ? 'h-11 w-11 text-sm' : 'h-14 w-14 sm:h-16 sm:w-16 text-lg'
            }`}
          >
            <span className={compact ? 'text-xl' : 'text-2xl sm:text-3xl'}>{character.emoji}</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${tierStyle.badge}`}
              >
                Tier {character.tier}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                {initials}
              </span>
              <span className="text-xs font-medium text-slate-400">
                Base {character.basePrice} Cr
              </span>
            </div>
            <h3
              className={`mt-1 truncate font-bold tracking-tight text-white ${
                compact ? 'text-base' : 'text-lg sm:text-2xl'
              }`}
            >
              {character.name}
            </h3>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Rating
          </span>
          <span
            className={`font-black tabular-nums text-white ${
              compact ? 'text-xl' : 'text-2xl sm:text-3xl'
            }`}
          >
            {character.rating}
          </span>
        </div>
      </div>

      <p
        className={`mt-2.5 text-slate-300 leading-snug ${
          compact ? 'text-xs line-clamp-2' : 'text-sm'
        }`}
      >
        {character.description}
      </p>
    </motion.div>
  );
}
