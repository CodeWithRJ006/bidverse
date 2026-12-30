import { getSquadTotalRating, SQUAD_SIZE, type Player } from '@bidverse/shared';
import { CharacterCard } from '../components/CharacterCard';

interface SquadsViewProps {
  mode: 'mine' | 'all';
  players: Player[];
  myId: string;
  accentColor: string;
  squadSize?: number;
  stealthMode?: boolean;
  hideStats?: boolean;
}

export function SquadsView({
  mode,
  players,
  myId,
  accentColor,
  squadSize = SQUAD_SIZE,
  stealthMode = false,
  hideStats = false,
}: SquadsViewProps) {
  const list =
    mode === 'mine'
      ? players.filter((p) => p.id === myId)
      : players.filter((p) => !p.isControllerOnly);

  return (
    <div className="space-y-4">
      {list.map((player) => {
        const totalRating = getSquadTotalRating(player);
        return (
          <div
            key={player.id}
            className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xl">{player.avatar}</span>
                <span className="text-sm sm:text-base font-bold text-white">
                  {player.nickname}
                  {player.id === myId ? ' (You)' : ''}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-slate-300">
                  Slots:{' '}
                  <strong className="text-white">
                    {player.squad.length}/{squadSize}
                  </strong>
                </span>
                {!hideStats && (
                  <span className="text-slate-300">
                    Rating: <strong className="text-amber-300">{totalRating}</strong>
                  </span>
                )}
                <span className="text-slate-300">
                  Purse: <strong className="text-emerald-400">{player.purse} Cr</strong>
                </span>
              </div>
            </div>

            {player.squad.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
                No characters drafted yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {player.squad.map((member) => (
                  <div key={member.id} className="space-y-1">
                    <CharacterCard
                      character={member}
                      accentColor={accentColor}
                      stealthMode={stealthMode}
                      hideStats={hideStats}
                      compact
                    />
                    <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
                      <span>Paid: {member.paidPrice} Cr</span>
                      <span>
                        {member.roundWon === 'AUTO_FILL'
                          ? 'Auto-filled'
                          : `Round ${member.roundWon}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
