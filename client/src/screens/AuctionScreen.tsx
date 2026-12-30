import {
  getBasePriceForTier,
  type Character,
  type PublicRoomSnapshot,
  type Tier,
} from '@bidverse/shared';
import { motion } from 'framer-motion';
import {
  Code2,
  Gavel,
  ListOrdered,
  Pause,
  Play,
  SkipForward,
  StopCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { BidControls } from '../components/BidControls';
import { CharacterCard } from '../components/CharacterCard';
import { CountdownRing } from '../components/CountdownRing';
import { EmojiBar } from '../components/EmojiBar';
import { PlayerStrip } from '../components/PlayerStrip';
import { SoldOverlay } from '../components/SoldOverlay';
import { StealthLeetCodeView } from '../components/StealthLeetCodeView';
import { useCountdown } from '../hooks/useCountdown';
import type { ClosedLotBanner, FloatingReaction } from '../hooks/useRoom';
import { sound } from '../lib/sound';
import { getCharacterAuraColors } from '../lib/themes';
import { SquadsView } from './SquadsView';

interface AuctionScreenProps {
  snapshot: PublicRoomSnapshot;
  myId: string;
  clockOffsetMs: number;
  closedBanner: ClosedLotBanner | null;
  reactions: FloatingReaction[];
  pending: boolean;
  error: string | null;
  onBid: (amount: number) => Promise<void>;
  onPass: () => Promise<void>;
  onBackIn: () => Promise<void>;
  onHostControl: (
    action:
      | 'pause'
      | 'resume'
      | 'sell'
      | 'skip'
      | 'selectLot'
      | 'pushCharacter'
      | 'toggleStealth'
      | 'kick'
      | 'endGame',
    targetPlayerId?: string,
    characterId?: string,
    character?: Character,
  ) => Promise<void>;
  onSendReaction: (emoji: string) => void;
}

export function AuctionScreen({
  snapshot,
  myId,
  clockOffsetMs,
  closedBanner,
  reactions,
  pending,
  error,
  onBid,
  onPass,
  onBackIn,
  onHostControl,
  onSendReaction,
}: AuctionScreenProps) {
  const [tab, setTab] = useState<'live' | 'mine' | 'all'>('live');
  const [muted, setMuted] = useState(sound.isMuted());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customTier, setCustomTier] = useState<Tier>('S');
  const [customRating, setCustomRating] = useState(90);

  const me = snapshot.players.find((p) => p.id === myId)!;
  const isHost = me.isHost;
  const isPaused = snapshot.phase === 'PAUSED';
  const lot = snapshot.currentLot;

  const remainingMs = useCountdown(
    lot?.endsAt ?? null,
    lot?.pausedRemainingMs ?? null,
    clockOffsetMs,
    isPaused,
  );

  const isTimerExpired = Boolean(lot?.timerExpired || (!isPaused && lot && remainingMs <= 0));

  const highestBidder = lot?.highestBidderId
    ? snapshot.players.find((p) => p.id === lot.highestBidderId)
    : null;

  const queuedChars = [
    ...(snapshot.roundQueue ?? []).map((c) => ({ ...c, source: 'Queue' as const })),
    ...(snapshot.unsoldQueue ?? []).map((c) => ({ ...c, source: 'Unsold Repeat' as const })),
  ];

  const isStealth = Boolean(snapshot.stealthMode);
  const ambientTierGlow = `${snapshot.theme.accentColor}26`;

  if (isStealth && lot) {
    return (
      <>
        <StealthLeetCodeView
          snapshot={snapshot}
          me={me}
          lot={lot}
          remainingMs={remainingMs}
          isPaused={isPaused}
          isTimerExpired={isTimerExpired}
          pending={pending}
          error={error}
          onBid={onBid}
          onPass={onPass}
          onBackIn={onBackIn}
          onHostControl={onHostControl}
          onOpenPicker={() => setPickerOpen(true)}
        />

        {/* Host Character Picker Modal (shared with Stealth mode) */}
        {pickerOpen && isHost && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-slate-900 p-4 sm:p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  Pick or Create Character to Put on Stage
                </h3>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!customName.trim()) return;
                  const character: Character = {
                    id: `host-push-${Date.now()}`,
                    name: customName.trim(),
                    description: customDesc.trim() || 'Host special entry',
                    rating: Math.max(1, Math.min(100, Number(customRating) || 85)),
                    tier: customTier,
                    basePrice: getBasePriceForTier(customTier),
                    emoji: '⭐',
                  };
                  await onHostControl('pushCharacter', undefined, undefined, character);
                  setCustomName('');
                  setCustomDesc('');
                  setPickerOpen(false);
                }}
                className="rounded-xl border border-amber-400/30 bg-slate-950/80 p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    placeholder="Character name"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="sm:col-span-2 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <select
                    value={customTier}
                    onChange={(e) => setCustomTier(e.target.value as Tier)}
                    className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                  >
                    <option value="S">Tier S (50 Cr)</option>
                    <option value="A">Tier A (30 Cr)</option>
                    <option value="B">Tier B (20 Cr)</option>
                    <option value="C">Tier C (10 Cr)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={customRating}
                    onChange={(e) => setCustomRating(Number(e.target.value))}
                    aria-label="Custom character rating"
                    className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="One-line description (optional)"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    className="flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={pending || !customName.trim()}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
                  >
                    Put on Stage
                  </button>
                </div>
              </form>
              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {queuedChars.map((ch) => (
                  <div
                    key={`${ch.source}-${ch.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2"
                  >
                    <span className="truncate text-xs font-bold text-white">
                      {ch.name} ({ch.tier} · {ch.rating})
                    </span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={async () => {
                        await onHostControl('selectLot', undefined, ch.id);
                        setPickerOpen(false);
                      }}
                      className="shrink-0 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-400 cursor-pointer"
                    >
                      Put on Stage
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  const lotAura = lot
    ? getCharacterAuraColors(lot.character.name, lot.character.description, snapshot.theme.accentColor)
    : { primary: snapshot.theme.accentColor, secondary: '#f59e0b' };

  return (
    <div className="relative mx-auto max-w-6xl px-3 sm:px-4 py-4 space-y-4 pb-16 overflow-hidden">
      {/* Live Animated Per-Character Ambient Spotlights */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <motion.div
          key={`aura-1-${lot?.character.id ?? 'idle'}`}
          animate={{
            scale: [1, 1.22, 1],
            opacity: [0.38, 0.62, 0.38],
          }}
          transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-28 left-1/2 -translate-x-1/2 h-[520px] w-[780px] rounded-full blur-[130px]"
          style={{ backgroundColor: lotAura.primary }}
        />
        <motion.div
          key={`aura-2-${lot?.character.id ?? 'idle'}`}
          animate={{
            x: [-40, 40, -40],
            y: [0, -30, 0],
            opacity: [0.22, 0.38, 0.22],
          }}
          transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute top-1/4 -right-20 h-96 w-96 rounded-full blur-[115px]"
          style={{ backgroundColor: lotAura.secondary }}
        />
        <motion.div
          animate={{
            x: [30, -30, 30],
            opacity: [0.18, 0.3, 0.18],
          }}
          transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute bottom-6 -left-20 h-80 w-80 rounded-full blur-[115px]"
          style={{ backgroundColor: lotAura.primary }}
        />
      </div>

      <SoldOverlay banner={closedBanner} />

      {/* Top broadcast bar */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
            LIVE
          </span>
          <span className="font-black tracking-widest text-amber-400">{snapshot.code}</span>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 font-semibold text-slate-200">
            Round {snapshot.round}
          </span>
          {lot && (
            <span className="text-slate-400">
              Lot {lot.lotIndex + 1} / {lot.totalLotsInRound}
            </span>
          )}
          {isPaused && (
            <span className="rounded-md bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 font-bold text-amber-300">
              PAUSED
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted(sound.toggleMute())}
            className="rounded-lg border border-white/10 bg-slate-950 p-1.5 text-slate-300 hover:text-white cursor-pointer"
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {isHost && (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl(isPaused ? 'resume' : 'pause')}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl('endGame')}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-40"
              >
                <StopCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">End Game</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Host Controller Deck */}
      {isHost && lot && (
        <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-r from-amber-500/10 via-slate-900/90 to-slate-900/90 p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Host Control Deck
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pending || !lot.highestBidderId}
              onClick={() => void onHostControl('sell')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                isTimerExpired && lot.highestBidderId
                  ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-300/70 animate-pulse'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              <Gavel className="h-3.5 w-3.5" />
              Sell {lot.highestBidderId ? `(${lot.currentBid} Cr)` : ''}
            </button>

            <button
              type="button"
              disabled={pending}
              onClick={() => void onHostControl('skip')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Skip / Unsold
            </button>

            <button
              type="button"
              disabled={pending || Boolean(lot.highestBidderId)}
              title={
                lot.highestBidderId
                  ? 'Sell or Skip the current bid before picking another character'
                  : 'Choose or create any character to put up for bid next'
              }
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-bold text-indigo-200 hover:bg-indigo-500/25 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ListOrdered className="h-3.5 w-3.5" />
              Pick / Custom Character ({queuedChars.length})
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void onHostControl('toggleStealth')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer disabled:opacity-40 ${
                isStealth
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/15 bg-slate-950 text-slate-200 hover:bg-slate-800'
              }`}
              title="Hide character images and replace with Python code camouflage for all players"
            >
              <Code2 className="h-3.5 w-3.5" />
              {isStealth ? 'Python Camo: ON' : 'Python Camo: OFF'}
            </button>
          </div>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('live')}
          className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
            tab === 'live'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-white/10 hover:bg-slate-800'
          }`}
        >
          Live Auction
        </button>
        {!me.isControllerOnly && (
          <button
            type="button"
            onClick={() => setTab('mine')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              tab === 'mine'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 border border-white/10 hover:bg-slate-800'
            }`}
          >
            My Squad ({me.squad.length}/{snapshot.squadSize})
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('all')}
          className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
            tab === 'all'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-white/10 hover:bg-slate-800'
          }`}
        >
          All Squads
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {tab === 'mine' && (
        <SquadsView
          mode="mine"
          players={snapshot.players}
          myId={myId}
          accentColor={snapshot.theme.accentColor}
          squadSize={snapshot.squadSize}
          stealthMode={isStealth}
          hideStats
        />
      )}

      {tab === 'all' && (
        <SquadsView
          mode="all"
          players={snapshot.players}
          myId={myId}
          accentColor={snapshot.theme.accentColor}
          squadSize={snapshot.squadSize}
          stealthMode={isStealth}
          hideStats
        />
      )}

      {tab === 'live' && lot && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left / Main column */}
          <div className="lg:col-span-8 space-y-3.5">
            <CharacterCard
              character={lot.character}
              accentColor={snapshot.theme.accentColor}
              themeId={snapshot.theme.id}
              stealthMode={isStealth}
              hideStats
            />

            {/* Current Bid & Countdown */}
            <div
              className={`rounded-2xl border p-3.5 sm:p-4 flex items-center justify-between gap-3 transition ${
                isTimerExpired
                  ? 'border-rose-500/50 bg-rose-950/20'
                  : 'border-white/10 bg-slate-900/90'
              }`}
            >
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  {lot.currentBid === 0 ? 'Opening Base Price' : 'Current Highest Bid'}
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-white tabular-nums">
                    {lot.currentBid === 0 ? lot.character.basePrice : lot.currentBid} Cr
                  </span>
                  {highestBidder ? (
                    <span className="text-xs sm:text-sm font-semibold text-amber-300">
                      by {highestBidder.avatar} {highestBidder.nickname}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">No bids yet</span>
                  )}
                </div>
                {isTimerExpired && (
                  <div className="mt-1 text-xs font-semibold text-rose-300">
                    {highestBidder
                      ? `Time's up! Locked at ${lot.currentBid} Cr (${highestBidder.nickname}) — waiting for Host to Sell or Skip.`
                      : "Time's up! No bids — waiting for Host to Skip or Pick Next."}
                  </div>
                )}
              </div>

              <CountdownRing
                remainingMs={remainingMs}
                isPaused={isPaused}
                timerExpired={isTimerExpired}
              />
            </div>

            {me.isControllerOnly ? (
              <div className="rounded-2xl border border-amber-400/30 bg-slate-900/80 p-4 text-center space-y-1">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  🎙️ Auctioneer / Controller Mode
                </div>
                <p className="text-xs text-slate-300">
                  You control the display and lot outcomes using the Host Control Deck above. Players are bidding live.
                </p>
              </div>
            ) : (
              <BidControls
                me={me}
                lot={{ ...lot, timerExpired: isTimerExpired }}
                phase={snapshot.phase}
                squadSize={snapshot.squadSize}
                pending={pending}
                onBid={onBid}
                onPass={onPass}
                onBackIn={onBackIn}
              />
            )}

            <EmojiBar reactions={reactions} onSend={onSendReaction} />
          </div>

          {/* Right column: Live Bid History */}
          <div className="lg:col-span-4 rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 flex flex-col">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
              Live Bid History
            </h3>
            {lot.bids.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-6 text-xs text-slate-500">
                Waiting for opening bid…
              </div>
            ) : (
              <div className="space-y-1.5 max-h-64 lg:max-h-[420px] overflow-y-auto pr-1">
                {[...lot.bids].reverse().map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-slate-200 truncate">
                      {b.nickname}
                    </span>
                    <span className="font-bold text-amber-300 tabular-nums">
                      {b.amount} Cr
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* All Players' Status */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Players
        </div>
        <PlayerStrip
          players={snapshot.players}
          currentLot={lot}
          myId={myId}
          isHost={isHost}
          squadSize={snapshot.squadSize}
          onKick={(targetId) => void onHostControl('kick', targetId)}
        />
      </div>

      {/* Host Character Picker Modal */}
      {pickerOpen && isHost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-slate-900 p-4 sm:p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Pick or Create Character to Put on Stage
              </h3>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!customName.trim()) return;
                const character: Character = {
                  id: `host-push-${Date.now()}`,
                  name: customName.trim(),
                  description: customDesc.trim() || 'Host special entry',
                  rating: Math.max(1, Math.min(100, Number(customRating) || 85)),
                  tier: customTier,
                  basePrice: getBasePriceForTier(customTier),
                  emoji: '⭐',
                };
                await onHostControl('pushCharacter', undefined, undefined, character);
                setCustomName('');
                setCustomDesc('');
                setPickerOpen(false);
              }}
              className="rounded-xl border border-amber-400/30 bg-slate-950/80 p-3 space-y-2"
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Create &amp; Display Custom Character Now
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Character name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={customTier}
                  onChange={(e) => setCustomTier(e.target.value as Tier)}
                  className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                >
                  <option value="S">Tier S (50 Cr)</option>
                  <option value="A">Tier A (30 Cr)</option>
                  <option value="B">Tier B (20 Cr)</option>
                  <option value="C">Tier C (10 Cr)</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={customRating}
                  onChange={(e) => setCustomRating(Number(e.target.value))}
                  aria-label="Custom character rating"
                  className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="One-line description (optional)"
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                  className="flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={pending || !customName.trim()}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
                >
                  Put on Stage
                </button>
              </div>
            </form>
            <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
              {queuedChars.map((ch) => (
                <div
                  key={`${ch.source}-${ch.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span>{ch.emoji}</span>
                      <span className="truncate text-xs font-bold text-white">{ch.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {ch.tier} · {ch.rating}
                      </span>
                      {ch.source === 'Unsold Repeat' && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                          Unsold
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={async () => {
                      await onHostControl('selectLot', undefined, ch.id);
                      setPickerOpen(false);
                    }}
                    className="shrink-0 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-400 cursor-pointer"
                  >
                    Put on Stage
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
