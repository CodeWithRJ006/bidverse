import { SQUAD_SIZE, type LotState, type Player } from '@bidverse/shared';

interface PlayerStripProps {
  players: Player[];
  currentLot: LotState | null;
  myId: string | null;
  isHost: boolean;
  squadSize?: number;
  onKick?: (playerId: string) => void;
}

export function PlayerStrip({
  players,
  currentLot,
  myId,
  isHost,
  squadSize = SQUAD_SIZE,
  onKick,
}: PlayerStripProps) {
  const passedSet = new Set(currentLot?.passedPlayerIds ?? []);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
      {players.map((p) => {
        const isHighest = currentLot?.highestBidderId === p.id;
        const hasPassed = passedSet.has(p.id);
        const isMe = p.id === myId;

        return (
          <div
            key={p.id}
            className={`relative rounded-xl border p-2.5 text-xs transition ${
              isHighest
                ? 'border-amber-400/70 bg-amber-500/15'
                : isMe
                  ? 'border-indigo-400/40 bg-slate-900/90'
                  : 'border-white/10 bg-slate-900/60'
            } ${!p.connected ? 'opacity-60' : ''}`}
          >
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-base leading-none">{p.avatar}</span>
                <span className="truncate font-semibold text-white">
                  {p.nickname}
                  {p.isHost ? ' 👑' : ''}
                </span>
              </div>
              {isHost && !p.isHost && onKick && (
                <button
                  type="button"
                  onClick={() => onKick(p.id)}
                  title={`Kick ${p.nickname}`}
                  className="text-[10px] text-rose-400 hover:text-rose-300 px-1 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
              {p.isControllerOnly ? (
                <span className="text-amber-300 font-semibold">🎙️ Auctioneer</span>
              ) : (
                <>
                  <span className="text-emerald-400 font-semibold">{p.purse} Cr</span>
                  <span>
                    {p.squad.length}/{squadSize}
                  </span>
                </>
              )}
            </div>

            <div className="mt-1 flex items-center gap-1 flex-wrap">
              {isHighest && (
                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  HIGH BID
                </span>
              )}
              {hasPassed && (
                <span className="rounded bg-slate-700/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                  PASSED
                </span>
              )}
              {!p.connected && (
                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                  OFFLINE
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
