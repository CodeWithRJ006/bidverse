import { Gavel, ShieldCheck, Sparkles, Users } from 'lucide-react';

interface HomeScreenProps {
  lastRoomCode: string;
  onCreateClick: () => void;
  onJoinClick: () => void;
  onRejoinClick: (code: string) => void;
}

export function HomeScreen({
  lastRoomCode,
  onCreateClick,
  onJoinClick,
  onRejoinClick,
}: HomeScreenProps) {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-3xl flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-6 sm:p-10 shadow-2xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300">
          <Gavel className="h-3.5 w-3.5" />
          Live Multiplayer Squad Auction
        </div>

        <h1 className="mt-4 text-4xl sm:text-5xl font-black tracking-tight text-white">
          Bid<span className="text-amber-400">Verse</span>
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
          Join a private auction house with friends, manage a 1,000 Cr virtual purse,
          outbid rivals in real time, and draft the highest-rated 5-character squad.
        </p>

        <div className="mt-7 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onCreateClick}
            className="flex-1 rounded-2xl bg-amber-500 px-6 py-3.5 text-base font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
          >
            Create Room
          </button>
          <button
            type="button"
            onClick={onJoinClick}
            className="flex-1 rounded-2xl border border-white/15 bg-slate-900 px-6 py-3.5 text-base font-bold text-white hover:bg-slate-800 transition cursor-pointer"
          >
            Join with Code
          </button>
        </div>

        {lastRoomCode && (
          <button
            type="button"
            onClick={() => onRejoinClick(lastRoomCode)}
            className="mt-3 w-full rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
          >
            Rejoin Room {lastRoomCode}
          </button>
        )}

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-300">
          <div className="rounded-xl border border-white/5 bg-slate-950/60 p-3.5">
            <Users className="h-4 w-4 text-amber-400 mb-1.5" />
            <div className="font-semibold text-white">5–10 Players</div>
            <p className="mt-0.5 text-slate-400">Draft 5 characters each from a dynamic pool.</p>
          </div>
          <div className="rounded-xl border border-white/5 bg-slate-950/60 p-3.5">
            <Sparkles className="h-4 w-4 text-violet-400 mb-1.5" />
            <div className="font-semibold text-white">8 Themes + Custom</div>
            <p className="mt-0.5 text-slate-400">Marvel, DC, Cricket, Anime, Mythology, or AI topics.</p>
          </div>
          <div className="rounded-xl border border-white/5 bg-slate-950/60 p-3.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400 mb-1.5" />
            <div className="font-semibold text-white">Instant Reconnect</div>
            <p className="mt-0.5 text-slate-400">Zero login required. Refresh safely anytime.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
