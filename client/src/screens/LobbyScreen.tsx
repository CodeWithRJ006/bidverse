import {
  THEMES,
  calculatePoolSize,
  type PublicRoomSnapshot,
  type ThemeId,
} from '@bidverse/shared';
import { Check, Copy, ListPlus, Sparkles } from 'lucide-react';
import { useState } from 'react';

interface LobbyScreenProps {
  snapshot: PublicRoomSnapshot;
  myId: string;
  pending: boolean;
  error: string | null;
  onSetSquadSize: (squadSize: number) => Promise<void>;
  onSelectTheme: (themeId: ThemeId, customTopic?: string) => Promise<void>;
  onGenerateList: (customTopic?: string) => Promise<void>;
  onOpenManualList: () => Promise<void>;
  onLeave: () => void;
}

const THEME_LIST = Object.values(THEMES);

export function LobbyScreen({
  snapshot,
  myId,
  pending,
  error,
  onSetSquadSize,
  onSelectTheme,
  onGenerateList,
  onOpenManualList,
  onLeave,
}: LobbyScreenProps) {
  const me = snapshot.players.find((p) => p.id === myId);
  const isHost = Boolean(me?.isHost);
  const [customTopic, setCustomTopic] = useState(snapshot.theme.customTopic ?? '');
  const [copied, setCopied] = useState(false);

  const inviteUrl = `${window.location.origin}/?room=${snapshot.code}`;
  const biddingCount = snapshot.players.filter((p) => !p.isControllerOnly).length;
  const requiredPool = calculatePoolSize(biddingCount, snapshot.squadSize);

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 space-y-5">
      {/* Header card with room code & invite link */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">Room Code</div>
          <div className="mt-0.5 flex items-center gap-3">
            <span className="text-3xl font-black tracking-widest text-amber-400">
              {snapshot.code}
            </span>
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied Link' : 'Copy Invite Link'}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {snapshot.players.length} / 10 players joined (minimum {snapshot.minPlayers} to start · pool {requiredPool} items)
          </p>
        </div>

        <button
          type="button"
          onClick={onLeave}
          className="self-start sm:self-center rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
        >
          Leave
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{error}</span>
          {isHost && snapshot.theme.id === 'custom' && (
            <button
              type="button"
              onClick={() => void onOpenManualList()}
              className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              Enter List Manually
            </button>
          )}
        </div>
      )}

      {/* Players */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 sm:p-5">
        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300 mb-3">
          Players ({snapshot.players.length})
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {snapshot.players.map((p) => (
            <div
              key={p.id}
              className={`rounded-xl border p-2.5 flex items-center gap-2 ${
                p.id === myId
                  ? 'border-amber-400/50 bg-amber-500/10'
                  : 'border-white/10 bg-slate-950/60'
              }`}
            >
              <span className="text-xl">{p.avatar}</span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white">
                  {p.nickname}
                  {p.isHost ? ' 👑' : ''}
                </div>
                <div className="text-[10px] text-slate-400">
                  {p.connected ? 'Ready' : 'Offline'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Squad Size Selector */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
            Squad Slots Per Player
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {isHost
              ? 'Choose how many characters each player can draft (e.g. 5 for MCU, 8 or 12 for Cricket).'
              : `Each player will draft ${snapshot.squadSize} characters.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[3, 5, 8, 11, 12].map((size) => (
            <button
              key={size}
              type="button"
              disabled={!isHost || pending}
              onClick={() => void onSetSquadSize(size)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer disabled:cursor-default ${
                snapshot.squadSize === size
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-white/10 bg-slate-950 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {size}
            </button>
          ))}
          {isHost && (
            <input
              type="number"
              min={1}
              max={15}
              aria-label="Custom squad size"
              value={snapshot.squadSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 1 && v <= 15) {
                  void onSetSquadSize(v);
                }
              }}
              className="w-16 rounded-xl border border-white/10 bg-slate-950 px-2.5 py-1.5 text-center text-xs font-bold text-white"
            />
          )}
        </div>
      </div>

      {/* Theme Selection */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
            Select Theme
          </h3>
          {!isHost && (
            <span className="text-xs text-slate-400">Waiting for host to pick a theme…</span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {THEME_LIST.map((t) => {
            const active = snapshot.theme.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={!isHost || pending}
                onClick={() =>
                  void onSelectTheme(
                    t.id,
                    t.id === 'custom' ? customTopic.trim() || undefined : undefined,
                  )
                }
                className={`rounded-xl border p-3 text-left transition cursor-pointer disabled:cursor-default ${
                  active
                    ? 'border-white/50 bg-slate-800 shadow-lg'
                    : 'border-white/10 bg-slate-950/60 hover:bg-slate-900'
                }`}
                style={active ? { borderColor: t.accentColor } : undefined}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: t.accentColor }}
                  />
                  <span className="text-xs sm:text-sm font-bold text-white truncate">
                    {t.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {snapshot.theme.id === 'custom' && (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              disabled={!isHost || pending}
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              onBlur={() => {
                if (isHost && customTopic.trim().length >= 2) {
                  void onSelectTheme('custom', customTopic.trim());
                }
              }}
              placeholder="Enter any topic (e.g. Formula 1 Drivers, Harry Potter, 90s Pop Stars)"
              className="flex-1 rounded-xl border border-white/15 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
            />
          </div>
        )}

        {isHost && (
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={
                pending ||
                (snapshot.theme.id === 'custom' && customTopic.trim().length < 2)
              }
              onClick={async () => {
                await onGenerateList(
                  snapshot.theme.id === 'custom' ? customTopic.trim() : undefined,
                );
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-500 px-6 py-3.5 text-sm font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" />
              {pending ? 'Generating Character List…' : 'Generate Character List'}
            </button>

            {snapshot.theme.id === 'custom' && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void onOpenManualList()}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-slate-950 px-5 py-3.5 text-sm font-bold text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
              >
                <ListPlus className="h-4 w-4" />
                Build List Manually
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
