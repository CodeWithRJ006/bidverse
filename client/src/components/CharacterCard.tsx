import type { Character, ThemeId } from '@bidverse/shared';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { TIER_STYLES } from '../lib/themes';
import { CharacterArtwork } from './CharacterArtwork';

interface CharacterCardProps {
  character: Character;
  accentColor: string;
  themeId?: ThemeId;
  stealthMode?: boolean;
  hideStats?: boolean;
  compact?: boolean;
}

export function CharacterCard({
  character,
  accentColor,
  themeId,
  stealthMode = false,
  hideStats = false,
  compact = false,
}: CharacterCardProps) {
  const tierStyle = TIER_STYLES[character.tier];
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [character.id, character.name, character.imageUrl, themeId]);

  const imgSrc =
    character.imageUrl ??
    `/api/character-image?name=${encodeURIComponent(character.name)}${
      themeId ? `&theme=${encodeURIComponent(themeId)}` : ''
    }`;

  if (compact) {
    return (
      <motion.div
        key={character.id}
        initial={{ opacity: 0, scale: 0.94, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className={`relative overflow-hidden rounded-2xl border p-3 ${
          hideStats
            ? 'border-white/15 bg-gradient-to-br from-slate-900/95 via-slate-900/80 to-slate-950/95'
            : `${tierStyle.border} ${tierStyle.glow} bg-gradient-to-br ${tierStyle.gradient}`
        }`}
      >
        <div
          className="absolute inset-x-0 top-0 h-1"
          style={{ backgroundColor: accentColor }}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!imgFailed && !stealthMode ? (
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-slate-950">
                <img
                  src={imgSrc}
                  alt={character.name}
                  loading="lazy"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover object-top"
                />
              </div>
            ) : (
              <CharacterArtwork
                name={character.name}
                emoji={character.emoji}
                tier={character.tier}
                accentColor={accentColor}
                compact
              />
            )}
            <div className="min-w-0">
              {!hideStats && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${tierStyle.badge}`}
                  >
                    {tierStyle.label}
                  </span>
                </div>
              )}
              <h3 className="mt-0.5 truncate text-base font-bold text-white">
                {character.name}
              </h3>
              <p className="text-xs text-slate-400 line-clamp-1">
                {character.description}
              </p>
            </div>
          </div>

          {!hideStats && (
            <div className="flex shrink-0 flex-col items-end rounded-lg border border-white/10 bg-slate-950/60 px-2 py-1">
              <span className="text-[9px] font-bold uppercase text-slate-400">OVR</span>
              <span className="text-lg font-black tabular-nums text-white">
                {character.rating}
              </span>
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key={character.id}
      initial={{ opacity: 0, scale: 0.93, y: 14 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className={`relative overflow-hidden rounded-3xl border backdrop-blur-md ${
        hideStats
          ? 'border-white/20 bg-gradient-to-br from-slate-900/90 via-slate-950/90 to-slate-950/95'
          : `${tierStyle.border} ${tierStyle.glow} bg-gradient-to-br ${tierStyle.gradient}`
      }`}
      style={{
        boxShadow: `0 20px 60px -15px ${accentColor}55, inset 0 1px 0 0 rgba(255,255,255,0.14)`,
      }}
    >
      {/* Top animated accent beam */}
      <div
        className="absolute inset-x-0 top-0 h-1.5"
        style={{
          background: `linear-gradient(90deg, transparent, ${accentColor}, #ffffff, ${accentColor}, transparent)`,
        }}
      />

      <div className="flex flex-col sm:flex-row items-stretch">
        {/* Large Hero Portrait Showcase */}
        <div className="relative w-full sm:w-60 md:w-72 h-64 sm:h-72 shrink-0 overflow-hidden bg-slate-950">
          {!imgFailed && !stealthMode ? (
            <>
              <img
                src={imgSrc}
                alt={character.name}
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-top transition-transform duration-700 hover:scale-105"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent sm:bg-gradient-to-r sm:from-transparent sm:via-transparent sm:to-slate-950/80" />
            </>
          ) : (
            <div className="flex h-full w-full items-center justify-center p-6">
              <CharacterArtwork
                name={character.name}
                emoji={character.emoji}
                tier={character.tier}
                accentColor={accentColor}
              />
            </div>
          )}
        </div>

        {/* Character Details */}
        <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
          <div>
            {!hideStats && (
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${tierStyle.badge}`}
                >
                  {tierStyle.label}
                </span>
                <span className="text-xs font-medium text-slate-300">
                  Base {character.basePrice} Cr
                </span>
              </div>
            )}

            <div className="flex items-start justify-between gap-3">
              <h3 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white leading-tight">
                {character.name}
              </h3>

              {!hideStats && (
                <div className="flex shrink-0 flex-col items-end rounded-xl border border-white/15 bg-slate-950/75 px-3 py-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    OVR
                  </span>
                  <span className="text-2xl sm:text-3xl font-black tabular-nums text-white">
                    {character.rating}
                  </span>
                </div>
              )}
            </div>

            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
              {character.description}
            </p>
          </div>

          <div className="mt-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            <span
              className="h-2 w-2 rounded-full animate-pulse"
              style={{ backgroundColor: accentColor }}
            />
            On The Auction Block
          </div>
        </div>
      </div>
    </motion.div>
  );
}
