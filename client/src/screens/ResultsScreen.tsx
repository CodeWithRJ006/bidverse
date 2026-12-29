import { getSquadTotalRating, type PublicRoomSnapshot } from '@bidverse/shared';
import confetti from 'canvas-confetti';
import { Award, RotateCcw, Trophy } from 'lucide-react';
import { useEffect } from 'react';
import { SquadsView } from './SquadsView';

interface ResultsScreenProps {
  snapshot: PublicRoomSnapshot;
  myId: string;
  pending: boolean;
  onVote: (targetPlayerId: string) => Promise<void>;
  onRematch: () => Promise<void>;
}

export function ResultsScreen({
  snapshot,
  myId,
  pending,
  onVote,
  onRematch,
}: ResultsScreenProps) {
  const me = snapshot.players.find((p) => p.id === myId);
  const isHost = Boolean(me?.isHost);
  const winnerSummary = snapshot.winnerSummary;
  const bestSquad = snapshot.bestSquadAward;

  useEffect(() => {
    try {
      void confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch {
      // ignore in headless environments
    }
  }, []);

  const sortedPlayers = [...snapshot.players]
    .filter((p) => !p.isControllerOnly)
    .sort((a, b) => {
      const diff = getSquadTotalRating(b) - getSquadTotalRating(a);
      return diff !== 0 ? diff : b.purse - a.purse;
    });

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-6 pb-16">
      {/* Winner Banner */}
      {winnerSummary && (
        <div className="rounded-3xl border border-amber-400/40 bg-gradient-to-br from-amber-500/20 via-slate-900 to-slate-950 p-6 sm:p-8 text-center shadow-2xl">
          <Trophy className="mx-auto h-10 w-10 text-amber-400" />
          <div className="mt-2 text-xs font-bold uppercase tracking-widest text-amber-300">
            {winnerSummary.isTie ? 'Joint Champions' : 'Auction Champion'}
          </div>
          <h2 className="mt-2 text-2xl sm:text-4xl font-black text-white">
            {winnerSummary.winners.map((w) => `${w.avatar} ${w.nickname}`).join(' & ')}
          </h2>
          <p className="mt-2 text-sm text-slate-300">
            Total Rating: <strong className="text-amber-300">{winnerSummary.totalRating}</strong> ·
            Remaining Purse: <strong className="text-emerald-400">{winnerSummary.remainingPurse} Cr</strong>
          </p>

          {isHost && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void onRematch()}
              className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
              Play Rematch
            </button>
          )}
        </div>
      )}

      {/* Friends' Vote: Best Squad */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-violet-400" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Friends&apos; Vote: Best Squad
            </h3>
          </div>
          {bestSquad && (
            <span className="text-xs font-semibold text-violet-300">
              Leading: {bestSquad.winners.map((w) => w.nickname).join(', ')} ({bestSquad.voteCount} vote
              {bestSquad.voteCount === 1 ? '' : 's'})
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {snapshot.players
            .filter((p) => p.id !== myId && !p.isControllerOnly)
            .map((p) => {
              const votedForThis = me?.votedForPlayerId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={pending}
                  onClick={() => void onVote(p.id)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                    votedForThis
                      ? 'border-violet-400 bg-violet-500/25 text-white'
                      : 'border-white/10 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {p.avatar} {p.nickname} {votedForThis ? '✓' : ''}
                </button>
              );
            })}
        </div>
      </div>

      {/* Final Standings */}
      <SquadsView
        mode="all"
        players={sortedPlayers}
        myId={myId}
        accentColor={snapshot.theme.accentColor}
      />
    </div>
  );
}
