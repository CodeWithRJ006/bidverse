import { AnimatePresence, motion } from 'framer-motion';
import type { ClosedLotBanner } from '../hooks/useRoom';

export function SoldOverlay({ banner }: { banner: ClosedLotBanner | null }) {
  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          key={banner.lotId}
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.22 }}
          className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/40 backdrop-blur-[2px] px-4"
        >
          <div className="rounded-2xl border border-white/20 bg-slate-950/95 px-7 py-5 text-center shadow-2xl">
            <div className="text-4xl mb-2">
              {banner.outcome === 'SOLD' ? '🔨' : banner.outcome === 'SKIPPED' ? '⏭️' : '⏳'}
            </div>
            <div
              className={`text-2xl sm:text-3xl font-black tracking-wider uppercase ${
                banner.outcome === 'SOLD'
                  ? 'text-amber-400'
                  : banner.outcome === 'SKIPPED'
                    ? 'text-sky-300'
                    : 'text-slate-300'
              }`}
            >
              {banner.outcome === 'SOLD'
                ? 'SOLD!'
                : banner.outcome === 'SKIPPED'
                  ? 'SKIPPED'
                  : 'UNSOLD'}
            </div>
            <div className="mt-1 text-sm font-semibold text-white">
              {banner.character.name}
            </div>
            {banner.outcome === 'SOLD' && banner.winnerName && (
              <div className="mt-1 text-xs text-emerald-300">
                Won by <span className="font-bold">{banner.winnerName}</span> for{' '}
                <span className="font-bold">{banner.amount} Cr</span>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
