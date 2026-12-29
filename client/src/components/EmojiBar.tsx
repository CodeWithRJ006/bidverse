import { AnimatePresence, motion } from 'framer-motion';
import type { FloatingReaction } from '../hooks/useRoom';

const EMOJIS = ['🔥', '👏', '😱', '💸', '😂', '👑'];

interface EmojiBarProps {
  reactions: FloatingReaction[];
  onSend: (emoji: string) => void;
}

export function EmojiBar({ reactions, onSend }: EmojiBarProps) {
  return (
    <>
      <div className="pointer-events-none fixed bottom-20 right-4 z-30 flex flex-col items-end gap-1.5">
        <AnimatePresence>
          {reactions.map((r) => (
            <motion.div
              key={r.id}
              initial={{ opacity: 0, y: 16, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.9 }}
              className="rounded-full border border-white/10 bg-slate-900/90 px-3 py-1 text-xs shadow-lg"
            >
              <span className="mr-1.5 text-base">{r.emoji}</span>
              <span className="text-slate-300">{r.nickname}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto py-1">
        {EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSend(emoji)}
            className="rounded-full border border-white/10 bg-slate-900/80 px-2.5 py-1 text-base hover:bg-slate-800 active:scale-95 transition cursor-pointer"
          >
            {emoji}
          </button>
        ))}
      </div>
    </>
  );
}
