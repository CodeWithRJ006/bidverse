import type { Character } from '@bidverse/shared';
import { motion } from 'framer-motion';
import { TIER_STYLES } from '../lib/themes';
import { CharacterArtwork } from './CharacterArtwork';

interface CharacterCardProps {
  character: Character;
  accentColor: string;
  compact?: boolean;
}

export function CharacterCard({ character, accentColor, compact = false }: CharacterCardProps) {
  const tierStyle = TIER_STYLES[character.tier];

  return (
    <motion.div
      key={character.id}
      initial={{ opacity: 0, scale: 0.94, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      className={`relative overflow-hidden rounded-2xl border ${tierStyle.border} ${tierStyle.glow} bg-gradient-to-br ${tierStyle.gradient} ${
        compact ? 'p-3' : 'p-4 sm:p-5'
      }`}
      style={{
        boxShadow: 'inset 0 1px 0 0 rgba(255,255,255,0.1)',
      }}
    >
      <div
        className="absolute inset-x-0 top-0 h-1"
        style={{ backgroundColor: accentColor }}
      />

      <div className="flex items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5 min-w-0">
          <CharacterArtwork
            name={character.name}
            emoji={character.emoji}
            tier={character.tier}
            accentColor={accentColor}
            compact={compact}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${tierStyle.badge}`}
              >
                {tierStyle.label}
              </span>
              <span className="text-xs font-medium text-slate-300">
                Base {character.basePrice} Cr
              </span>
            </div>
            <h3
              className={`mt-1 truncate font-black tracking-tight text-white ${
                compact ? 'text-base' : 'text-xl sm:text-2xl'
              }`}
            >
              {character.name}
            </h3>
            <p
              className={`mt-1 text-slate-300 leading-snug ${
                compact ? 'text-xs line-clamp-1' : 'text-xs sm:text-sm line-clamp-2'
              }`}
            >
              {character.description}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end rounded-xl border border-white/10 bg-slate-950/60 px-2.5 py-1.5">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
            OVR
          </span>
          <span
            className={`font-black tabular-nums text-white ${
              compact ? 'text-lg' : 'text-2xl sm:text-3xl'
            }`}
          >
            {character.rating}
          </span>
        </div>
      </div>
    </motion.div>
  );
}
