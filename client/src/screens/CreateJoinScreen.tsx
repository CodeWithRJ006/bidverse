import { ROOM_CODE_LENGTH } from '@bidverse/shared';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { AVATAR_OPTIONS } from '../lib/session';

interface CreateJoinScreenProps {
  mode: 'create' | 'join';
  initialNickname: string;
  initialAvatar: string;
  initialCode?: string;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onSubmit: (params: {
    nickname: string;
    avatar: string;
    code?: string;
    controllerOnly?: boolean;
  }) => Promise<void>;
}

export function CreateJoinScreen({
  mode,
  initialNickname,
  initialAvatar,
  initialCode = '',
  pending,
  error,
  onBack,
  onSubmit,
}: CreateJoinScreenProps) {
  const [nickname, setNickname] = useState(initialNickname);
  const [avatar, setAvatar] = useState(initialAvatar);
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [controllerOnly, setControllerOnly] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      nickname: nickname.trim(),
      avatar,
      code: mode === 'join' ? code.trim().toUpperCase() : undefined,
      controllerOnly: mode === 'create' ? controllerOnly : undefined,
    });
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col justify-center px-4 py-8">
      <div className="rounded-3xl border border-white/10 bg-slate-900/90 p-6 shadow-2xl">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>

        <h2 className="mt-3 text-2xl font-bold text-white">
          {mode === 'create' ? 'Create Auction Room' : 'Join Auction Room'}
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Pick a nickname and avatar. No account needed.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {mode === 'join' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Room Code
              </label>
              <input
                type="text"
                required
                maxLength={ROOM_CODE_LENGTH}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. X7K9M2"
                className="w-full rounded-xl border border-white/10 bg-slate-950 px-3.5 py-2.5 text-base font-bold tracking-widest uppercase text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Nickname
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={20}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Your display name"
              className="w-full rounded-xl border border-white/10 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Avatar
            </label>
            <div className="grid grid-cols-6 gap-2">
              {AVATAR_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setAvatar(item)}
                  className={`rounded-xl border py-2 text-xl transition cursor-pointer ${
                    avatar === item
                      ? 'border-amber-400 bg-amber-400/20'
                      : 'border-white/10 bg-slate-950 hover:bg-slate-800'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {mode === 'create' && (
            <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-slate-950/70 p-3 cursor-pointer hover:border-amber-400/40 transition">
              <input
                type="checkbox"
                checked={controllerOnly}
                onChange={(e) => setControllerOnly(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-amber-500 rounded"
              />
              <div>
                <div className="text-xs font-bold text-white">
                  Separate Host / Controller Mode (Auctioneer)
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Control the stage, Sell, Skip, Pick Characters &amp; Pause without bidding or drafting a squad.
                </div>
              </div>
            </label>
          )}

          <button
            type="submit"
            disabled={pending || nickname.trim().length < 2 || (mode === 'join' && code.trim().length !== ROOM_CODE_LENGTH)}
            className="w-full rounded-2xl bg-amber-500 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending
              ? 'Connecting...'
              : mode === 'create'
                ? 'Create Room'
                : 'Join Room'}
          </button>
        </form>
      </div>
    </div>
  );
}
