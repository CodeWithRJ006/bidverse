import {
  calculateMaxAllowedBid,
  canPlayerActOnLot,
  getQuickBidOptions,
  SQUAD_SIZE,
  type Character,
  type LotState,
  type Player,
  type PublicRoomSnapshot,
  type Tier,
} from '@bidverse/shared';
import { Eye, Gavel, ListOrdered, Pause, Play, SkipForward, StopCircle } from 'lucide-react';
import { useState } from 'react';
import { SquadsView } from '../screens/SquadsView';

interface StealthLeetCodeViewProps {
  snapshot: PublicRoomSnapshot;
  me: Player;
  lot: LotState;
  remainingMs: number;
  isPaused: boolean;
  isTimerExpired: boolean;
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
  onOpenPicker: () => void;
}

export function StealthLeetCodeView({
  snapshot,
  me,
  lot,
  remainingMs,
  isPaused,
  isTimerExpired,
  pending,
  error,
  onBid,
  onPass,
  onBackIn,
  onHostControl,
  onOpenPicker,
}: StealthLeetCodeViewProps) {
  const [tab, setTab] = useState<'live' | 'mine' | 'all'>('live');
  const [customAmount, setCustomAmount] = useState('');

  const isHost = me.isHost;
  const seconds = isTimerExpired ? 0 : Math.ceil(remainingMs / 1000);
  const highestBidder = lot.highestBidderId
    ? snapshot.players.find((p) => p.id === lot.highestBidderId)
    : null;

  const maxAllowed = calculateMaxAllowedBid(me.purse, me.squad.length);
  const eligibility = canPlayerActOnLot(me, { ...lot, timerExpired: isTimerExpired }, snapshot.phase);
  const quickOptions = getQuickBidOptions(me, { ...lot, timerExpired: isTimerExpired }, snapshot.phase);
  const hasPassed = lot.passedPlayerIds.includes(me.id);

  const safeClass =
    lot.character.name.replace(/[^a-zA-Z0-9]+/g, '') || 'EntitySolution';
  const safeMethod =
    lot.character.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'solve_node';

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customAmount);
    if (!Number.isInteger(parsed) || parsed <= 0) return;
    await onBid(parsed);
    setCustomAmount('');
  };

  const tierColors: Record<Tier, string> = {
    S: 'text-amber-300',
    A: 'text-violet-300',
    B: 'text-sky-300',
    C: 'text-emerald-300',
  };

  return (
    <div className="min-h-screen bg-[#0f0f0f] text-[#eff1f6] font-sans flex flex-col">
      {/* Top LeetCode-style toolbar */}
      <header className="border-b border-[#262626] bg-[#1a1a1a] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-mono font-bold text-amber-400">&lt;/&gt;</span>
          <span className="font-semibold text-slate-200">
            Problem List · {snapshot.code}
          </span>
          <span className="rounded bg-[#282828] px-2 py-0.5 font-mono text-[11px] text-slate-300">
            R{snapshot.round} · #{lot.lotIndex + 1}/{lot.totalLotsInRound}
          </span>
          {isPaused && (
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              PAUSED
            </span>
          )}
        </div>

        {/* Center/Right Host Controls disguised cleanly in toolbar */}
        <div className="flex flex-wrap items-center gap-1.5">
          {isHost && (
            <>
              <button
                type="button"
                disabled={pending || !lot.highestBidderId}
                onClick={() => void onHostControl('sell')}
                className="inline-flex items-center gap-1 rounded bg-[#2cbb5d]/20 border border-[#2cbb5d]/40 px-2.5 py-1 text-[11px] font-semibold text-[#2cbb5d] hover:bg-[#2cbb5d]/30 cursor-pointer disabled:opacity-40"
              >
                <Gavel className="h-3 w-3" />
                Submit (Sell)
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl('skip')}
                className="inline-flex items-center gap-1 rounded bg-[#282828] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-[#333] cursor-pointer disabled:opacity-40"
              >
                <SkipForward className="h-3 w-3" />
                Skip
              </button>
              <button
                type="button"
                disabled={pending || Boolean(lot.highestBidderId)}
                onClick={onOpenPicker}
                className="inline-flex items-center gap-1 rounded bg-[#282828] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-[#333] cursor-pointer disabled:opacity-40"
              >
                <ListOrdered className="h-3 w-3" />
                Pick
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl(isPaused ? 'resume' : 'pause')}
                className="inline-flex items-center gap-1 rounded bg-[#282828] px-2 py-1 text-[11px] text-slate-200 hover:bg-[#333] cursor-pointer"
              >
                {isPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl('endGame')}
                className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/25 cursor-pointer"
              >
                <StopCircle className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => void onHostControl('toggleStealth')}
                className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                title="Switch back to classic UI with real character images"
              >
                <Eye className="h-3 w-3" />
                Normal Mode
              </button>
            </>
          )}

          <div
            className={`ml-1 rounded px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
              isTimerExpired
                ? 'bg-rose-500/20 text-rose-300'
                : seconds <= 5
                  ? 'bg-rose-500/15 text-rose-300'
                  : 'bg-[#282828] text-emerald-400'
            }`}
          >
            {isPaused ? '⏸ PAUSED' : isTimerExpired ? '00:00 TIME UP' : `00:${String(seconds).padStart(2, '0')}`}
          </div>
        </div>
      </header>

      {error && (
        <div className="bg-rose-500/15 border-b border-rose-500/30 px-4 py-1.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main Split-Pane Workspace (Left: Code + Problem, Right: Trace + Bidding) */}
      <div className="flex-1 p-2 grid grid-cols-1 lg:grid-cols-12 gap-2">
        {/* LEFT PANE: LeetCode Description + Full Python Code */}
        <section className="lg:col-span-6 rounded-lg border border-[#262626] bg-[#1a1a1a] flex flex-col overflow-hidden">
          <div className="border-b border-[#262626] bg-[#222222] px-3 py-1.5 flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setTab('live')}
              className={`font-semibold cursor-pointer ${
                tab === 'live' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              📄 Description
            </button>
            {!me.isControllerOnly && (
              <button
                type="button"
                onClick={() => setTab('mine')}
                className={`font-semibold cursor-pointer ${
                  tab === 'mine' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                🧪 My Squad ({me.squad.length}/5)
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`font-semibold cursor-pointer ${
                tab === 'all' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              📊 Submissions
            </button>
          </div>

          <div className="p-4 flex-1 overflow-y-auto space-y-4">
            {tab === 'mine' ? (
              <SquadsView
                mode="mine"
                players={snapshot.players}
                myId={me.id}
                accentColor={snapshot.theme.accentColor}
                stealthMode
              />
            ) : tab === 'all' ? (
              <SquadsView
                mode="all"
                players={snapshot.players}
                myId={me.id}
                accentColor={snapshot.theme.accentColor}
                stealthMode
              />
            ) : (
              <>
                {/* Small yet noticeable character name & stats */}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-white">
                      {lot.lotIndex + 1}. {lot.character.name}
                    </h2>
                    <span
                      className={`rounded-full bg-[#282828] px-2 py-0.5 text-[11px] font-semibold ${
                        tierColors[lot.character.tier]
                      }`}
                    >
                      Tier {lot.character.tier}
                    </span>
                    <span className="rounded-full bg-[#282828] px-2 py-0.5 text-[11px] text-slate-300">
                      OVR {lot.character.rating}
                    </span>
                    <span className="rounded-full bg-[#282828] px-2 py-0.5 text-[11px] text-slate-400">
                      Base {lot.character.basePrice} Cr
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    {lot.character.description}
                  </p>
                </div>

                {/* Whole Python code block on Left Side */}
                <div className="rounded-lg border border-[#2d2d2d] bg-[#121212] p-3 font-mono text-xs leading-relaxed overflow-x-auto">
                  <div className="mb-2 flex items-center justify-between text-[10px] text-slate-500 border-b border-[#242424] pb-1">
                    <span>Python3 · {safeMethod}.py</span>
                    <span>O(N log N)</span>
                  </div>
                  <pre className="text-slate-200 whitespace-pre">{`from typing import List, Optional
from dataclasses import dataclass

@dataclass(frozen=True)
class ${safeClass}:
    tier: str = "${lot.character.tier}"
    rating: int = ${lot.character.rating}
    base_price: int = ${lot.character.basePrice}

class Solution:
    def ${safeMethod}(self, nums: List[int], reserve: int = 10) -> int:
        # Evaluate optimal bid allocation for current node
        best_bid = ${lot.currentBid === 0 ? lot.character.basePrice : lot.currentBid}
        holder = "${highestBidder ? highestBidder.nickname : 'None'}"
        for val in nums:
            if val >= best_bid:
                best_bid = val
        return best_bid`}</pre>
                </div>

                {/* LeetCode Example block showing live bid state */}
                <div className="rounded-lg bg-[#222222] p-3 font-mono text-xs space-y-1 text-slate-300">
                  <div className="font-semibold text-white">Example 1:</div>
                  <div>
                    <span className="text-slate-400">Input:</span>{' '}
                    {`current_bid = ${lot.currentBid === 0 ? lot.character.basePrice : lot.currentBid}, holder = "${
                      highestBidder ? highestBidder.nickname : 'None'
                    }"`}
                  </div>
                  <div>
                    <span className="text-slate-400">Output:</span>{' '}
                    {isTimerExpired ? 'LOCKED_FOR_HOST' : 'OPEN_FOR_BID'}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT PANE: Code Trace (Bid History + Players) & Bidding Controls (Testcase) */}
        <section className="lg:col-span-6 flex flex-col gap-2">
          {/* Top-right: Live Bid History + Players Status */}
          <div className="flex-1 rounded-lg border border-[#262626] bg-[#1a1a1a] flex flex-col overflow-hidden">
            <div className="border-b border-[#262626] bg-[#222222] px-3 py-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-400">&lt;/&gt; Code · Execution Trace</span>
              <span className="font-mono text-[11px] text-slate-400">Python3</span>
            </div>

            <div className="p-3 flex-1 flex flex-col justify-between gap-3 overflow-y-auto">
              {/* Bid History as Python console trace */}
              <div className="rounded-lg border border-[#2a2a2a] bg-[#121212] p-3 font-mono text-xs space-y-1 max-h-52 overflow-y-auto">
                <div className="text-slate-500"># Live bid stream ({lot.bids.length} events)</div>
                {lot.bids.length === 0 ? (
                  <div className="text-slate-400">&gt;&gt;&gt; waiting_for_opening_bid(min={lot.character.basePrice})</div>
                ) : (
                  [...lot.bids].reverse().map((b, idx) => (
                    <div key={b.id} className="flex items-center justify-between text-slate-200">
                      <span>
                        <span className="text-slate-500 mr-2">{lot.bids.length - idx}</span>
                        <span className="text-sky-400">bid</span>({b.nickname})
                      </span>
                      <span className="text-amber-300 font-bold">{b.amount} Cr</span>
                    </div>
                  ))
                )}
              </div>

              {/* Minimal Players Status */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {snapshot.players.map((p) => {
                  const isHigh = lot.highestBidderId === p.id;
                  const passed = lot.passedPlayerIds.includes(p.id);
                  return (
                    <div
                      key={p.id}
                      className={`rounded border px-2.5 py-1.5 font-mono text-[11px] ${
                        isHigh
                          ? 'border-amber-400/60 bg-amber-500/10'
                          : 'border-[#2a2a2a] bg-[#141414]'
                      } ${!p.connected ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold text-white">
                          {p.nickname}
                          {p.isHost ? '*' : ''}
                        </span>
                        {isHigh && <span className="text-amber-300">HIGH</span>}
                        {passed && <span className="text-slate-500">PASS</span>}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {p.isControllerOnly ? 'controller' : `${p.purse}Cr · ${p.squad.length}/5`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom-right: Bidding Controls disguised as Testcase / Run Panel */}
          <div className="rounded-lg border border-[#262626] bg-[#1a1a1a] overflow-hidden">
            <div className="border-b border-[#262626] bg-[#222222] px-3 py-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">✅ Testcase · Bid Input</span>
              {!me.isControllerOnly && (
                <span className="font-mono text-[11px] text-slate-300">
                  Purse: <strong className="text-emerald-400">{me.purse}</strong> · Max:{' '}
                  <strong className="text-amber-300">{maxAllowed}</strong> · Squad:{' '}
                  <strong>{me.squad.length}/{SQUAD_SIZE}</strong>
                </span>
              )}
            </div>

            <div className="p-3 space-y-2.5">
              {me.isControllerOnly ? (
                <div className="text-xs font-mono text-slate-400 py-2">
                  # Host Controller Mode active — use Submit (Sell), Skip, or Pick in the top bar.
                </div>
              ) : (
                <>
                  {!eligibility.eligible && eligibility.reason && (
                    <div className="rounded bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                      {eligibility.reason}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {quickOptions.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={pending || !opt.enabled || hasPassed}
                        onClick={() => void onBid(opt.amount)}
                        className={`flex-1 min-w-[70px] rounded px-3 py-2 font-mono text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                          opt.type === 'OPEN_BASE'
                            ? 'bg-[#2cbb5d] text-slate-950 hover:bg-[#35d069]'
                            : 'bg-[#282828] text-white hover:bg-[#343434] border border-[#3a3a3a]'
                        }`}
                      >
                        {opt.label}
                        {opt.type === 'STEP' ? ` (${opt.amount})` : ''}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-1.5">
                    <form onSubmit={(e) => void handleCustomSubmit(e)} className="flex flex-1 gap-1.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={eligibility.minNextBid}
                        max={maxAllowed}
                        placeholder={`Custom (${eligibility.minNextBid}-${maxAllowed})`}
                        value={customAmount}
                        disabled={pending || !eligibility.eligible || hasPassed}
                        onChange={(e) => setCustomAmount(e.target.value)}
                        className="w-full rounded border border-[#303030] bg-[#121212] px-2.5 py-1.5 font-mono text-xs text-white focus:border-amber-400 focus:outline-none disabled:opacity-40"
                      />
                      <button
                        type="submit"
                        disabled={
                          pending ||
                          !eligibility.eligible ||
                          hasPassed ||
                          !customAmount ||
                          Number(customAmount) < eligibility.minNextBid ||
                          Number(customAmount) > maxAllowed
                        }
                        className="rounded bg-amber-500 px-3.5 py-1.5 font-mono text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
                      >
                        Run
                      </button>
                    </form>

                    {hasPassed ? (
                      <button
                        type="button"
                        disabled={pending || !eligibility.eligible}
                        onClick={() => void onBackIn()}
                        className="rounded border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 font-mono text-xs font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer disabled:opacity-40"
                      >
                        Back In
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={pending || !eligibility.eligible}
                        onClick={() => void onPass()}
                        className="rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-mono text-xs font-bold text-rose-200 hover:bg-rose-500/25 cursor-pointer disabled:opacity-40"
                      >
                        Pass
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
