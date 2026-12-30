import {
  calculateMaxAllowedBid,
  canPlayerActOnLot,
  getQuickBidOptions,
  SQUAD_SIZE,
  type LotState,
  type Player,
  type RoomPhase,
} from '@bidverse/shared';
import { useState } from 'react';

interface BidControlsProps {
  me: Player;
  lot: LotState;
  phase: RoomPhase;
  squadSize?: number;
  pending: boolean;
  onBid: (amount: number) => Promise<void>;
  onPass: () => Promise<void>;
  onBackIn: () => Promise<void>;
}

export function BidControls({
  me,
  lot,
  phase,
  squadSize = SQUAD_SIZE,
  pending,
  onBid,
  onPass,
  onBackIn,
}: BidControlsProps) {
  const [customAmount, setCustomAmount] = useState('');
  const maxAllowed = calculateMaxAllowedBid(me.purse, me.squad.length, squadSize);
  const eligibility = canPlayerActOnLot(me, lot, phase, squadSize);
  const quickOptions = getQuickBidOptions(me, lot, phase, squadSize);
  const hasPassed = lot.passedPlayerIds.includes(me.id);

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customAmount);
    if (!Number.isInteger(parsed) || parsed <= 0) return;
    await onBid(parsed);
    setCustomAmount('');
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 sm:p-4 space-y-3">
      {/* Player budget & squad summary */}
      <div className="grid grid-cols-3 gap-2 text-center rounded-xl bg-slate-950/70 p-2.5 border border-white/5">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Purse</div>
          <div className="text-sm sm:text-base font-bold text-emerald-400 tabular-nums">
            {me.purse} Cr
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Max Bid</div>
          <div className="text-sm sm:text-base font-bold text-amber-300 tabular-nums">
            {maxAllowed} Cr
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Squad</div>
          <div className="text-sm sm:text-base font-bold text-white tabular-nums">
            {me.squad.length} / {squadSize}
          </div>
        </div>
      </div>

      {/* Explanation when not eligible to bid */}
      {!eligibility.eligible && eligibility.reason && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {eligibility.reason}
        </div>
      )}

      {/* Quick bid buttons */}
      <div className="flex flex-wrap gap-2">
        {quickOptions.map((opt) => (
          <button
            key={opt.label}
            type="button"
            disabled={pending || !opt.enabled || hasPassed}
            title={hasPassed ? 'You passed on this lot — press Back In to bid' : opt.reason}
            onClick={() => void onBid(opt.amount)}
            className={`flex-1 min-w-[72px] rounded-xl px-3 py-2.5 text-sm font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
              opt.type === 'OPEN_BASE'
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'bg-indigo-500/90 text-white hover:bg-indigo-400'
            }`}
          >
            {opt.label}
            {opt.type === 'STEP' && (
              <span className="block text-[10px] font-normal opacity-80 tabular-nums">
                {opt.amount} Cr
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Custom bid & Pass / Back In */}
      <div className="flex flex-col sm:flex-row gap-2">
        <form onSubmit={(e) => void handleCustomSubmit(e)} className="flex flex-1 gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={eligibility.minNextBid}
            max={maxAllowed}
            placeholder={`Custom (${eligibility.minNextBid}–${maxAllowed})`}
            value={customAmount}
            disabled={pending || !eligibility.eligible || hasPassed}
            onChange={(e) => setCustomAmount(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-40"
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
            className="shrink-0 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            Bid
          </button>
        </form>

        {hasPassed ? (
          <button
            type="button"
            disabled={pending || !eligibility.eligible}
            onClick={() => void onBackIn()}
            className="rounded-xl border border-sky-400/50 bg-sky-500/20 px-4 py-2 text-sm font-bold text-sky-200 hover:bg-sky-500/30 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            Back In
          </button>
        ) : (
          <button
            type="button"
            disabled={pending || !eligibility.eligible}
            onClick={() => void onPass()}
            className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-sm font-bold text-rose-200 hover:bg-rose-500/25 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            Pass
          </button>
        )}
      </div>
    </div>
  );
}
