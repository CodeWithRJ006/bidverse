import {
  calculatePoolSize,
  getBasePriceForTier,
  type Character,
  type PublicRoomSnapshot,
  type Tier,
} from '@bidverse/shared';
import { ClipboardPaste, Plus, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TIER_STYLES } from '../lib/themes';

interface ListPreviewScreenProps {
  snapshot: PublicRoomSnapshot;
  myId: string;
  pending: boolean;
  error: string | null;
  onUpdatePool: (payload: unknown) => Promise<void>;
  onRegenerate: () => Promise<void>;
  onStartAuction: () => Promise<void>;
}

export function ListPreviewScreen({
  snapshot,
  myId,
  pending,
  error,
  onUpdatePool,
  onRegenerate,
  onStartAuction,
}: ListPreviewScreenProps) {
  const me = snapshot.players.find((p) => p.id === myId);
  const isHost = Boolean(me?.isHost);
  const biddingCount = snapshot.players.filter((p) => !p.isControllerOnly).length;
  const requiredPool = calculatePoolSize(biddingCount, snapshot.squadSize);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRating, setNewRating] = useState(80);
  const [newTier, setNewTier] = useState<Tier>('A');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const character: Character = {
      id: `manual-${Date.now()}`,
      name: newName.trim(),
      description: newDesc.trim() || 'Custom contender',
      rating: Math.max(1, Math.min(100, Number(newRating) || 75)),
      tier: newTier,
      basePrice: getBasePriceForTier(newTier),
      emoji: '⭐',
    };
    await onUpdatePool({ action: 'add', character });
    setNewName('');
    setNewDesc('');
  };

  const handleBulkImport = async () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const existingNames = new Set(snapshot.pool.map((c) => c.name.toLowerCase()));
    const imported: Character[] = [...snapshot.pool];
    const tiers: Tier[] = ['S', 'A', 'B', 'C'];

    lines.forEach((line, idx) => {
      const [rawName, rawTier, rawRating, rawDesc] = line.split(',').map((s) => s.trim());
      if (!rawName || existingNames.has(rawName.toLowerCase())) return;
      existingNames.add(rawName.toLowerCase());
      const tierCandidate = rawTier?.toUpperCase();
      const tier: Tier =
        tierCandidate === 'S' || tierCandidate === 'A' || tierCandidate === 'B' || tierCandidate === 'C'
          ? tierCandidate
          : tiers[idx % tiers.length]!;
      const ratingNum = Number(rawRating);
      const rating =
        Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 100
          ? Math.round(ratingNum)
          : tier === 'S'
            ? 92
            : tier === 'A'
              ? 84
              : tier === 'B'
                ? 75
                : 65;

      imported.push({
        id: `bulk-${Date.now()}-${idx}`,
        name: rawName.slice(0, 60),
        description: (rawDesc || 'Custom contender').slice(0, 180),
        rating,
        tier,
        basePrice: getBasePriceForTier(tier),
        emoji: '⭐',
      });
    });

    await onUpdatePool({ action: 'replaceAll', characters: imported });
    setBulkText('');
    setBulkOpen(false);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-4">
      <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Room {snapshot.code} · List Preview
          </div>
          <h2 className="text-xl font-bold text-white mt-0.5">
            {snapshot.poolCount ?? snapshot.pool.length} Characters Ready
          </h2>
          <p className="text-xs text-slate-400">
            Need at least {requiredPool} for {snapshot.players.length} players (minimum {snapshot.minPlayers} players).
          </p>
        </div>

        {isHost && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setBulkOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Bulk Paste
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void onUpdatePool({ action: 'shuffle' })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void onRegenerate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate
            </button>
            <button
              type="button"
              disabled={pending || snapshot.players.length < snapshot.minPlayers}
              onClick={() => void onStartAuction()}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              {snapshot.players.length < snapshot.minPlayers
                ? `Need ${snapshot.minPlayers - snapshot.players.length} More Player(s)`
                : 'Start Auction'}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {isHost && bulkOpen && (
        <div className="rounded-2xl border border-amber-400/30 bg-slate-900/90 p-4 space-y-2.5">
          <div className="text-xs font-semibold text-amber-300">
            Paste one character per line (`Name` or `Name, Tier, Rating, Description`):
          </div>
          <textarea
            rows={5}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={'Lionel Messi, S, 99, World Cup Champion\nVirat Kohli, S, 98, Chase Master'}
            className="w-full rounded-xl border border-white/10 bg-slate-950 p-3 text-xs text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pending || !bulkText.trim()}
              onClick={() => void handleBulkImport()}
              className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
            >
              Import Lines
            </button>
          </div>
        </div>
      )}

      {isHost && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="rounded-2xl border border-white/10 bg-slate-900/70 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2"
        >
          <input
            type="text"
            placeholder="Add character name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="sm:col-span-3 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            placeholder="One-line description"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            className="sm:col-span-4 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="number"
            aria-label="Character rating"
            min={1}
            max={100}
            value={newRating}
            onChange={(e) => setNewRating(Number(e.target.value))}
            className="sm:col-span-2 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <select
            value={newTier}
            onChange={(e) => setNewTier(e.target.value as Tier)}
            className="sm:col-span-1 rounded-xl border border-white/10 bg-slate-950 px-2 py-2 text-xs text-white"
          >
            <option value="S">S</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </select>
          <button
            type="submit"
            disabled={pending || !newName.trim()}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>
      )}

      {!isHost ? (
        <div className="rounded-2xl border border-amber-400/25 bg-slate-900/80 p-8 text-center space-y-2">
          <div className="text-3xl">🔒</div>
          <h3 className="text-base font-bold text-white">
            Secret Auction Pool Locked ({snapshot.poolCount ?? 50} Characters)
          </h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            The Host is reviewing the pool. Characters are shuffled with OP &amp; OG legends paced for surprises — you won&apos;t know who is next until they hit the stage!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[60vh] overflow-y-auto pr-1">
        {snapshot.pool.map((ch) => {
          const style = TIER_STYLES[ch.tier];
          const isEditing = editingId === ch.id;

          return (
            <div
              key={ch.id}
              className="rounded-xl border border-white/10 bg-slate-900/75 p-3 flex items-start justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-base">{ch.emoji}</span>
                  <span className={`rounded border px-1 py-0.2 text-[10px] font-bold ${style.badge}`}>
                    {ch.tier}
                  </span>
                  <span className="text-[11px] font-bold text-slate-300">
                    {ch.rating} OVR · {ch.basePrice} Cr
                  </span>
                </div>

                {isEditing ? (
                  <div className="mt-1.5 flex gap-1">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded border border-amber-400/50 bg-slate-950 px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (editName.trim()) {
                          await onUpdatePool({
                            action: 'rename',
                            characterId: ch.id,
                            name: editName.trim(),
                          });
                        }
                        setEditingId(null);
                      }}
                      className="rounded bg-amber-500 px-2 text-[10px] font-bold text-slate-950 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => {
                      if (isHost) {
                        setEditingId(ch.id);
                        setEditName(ch.name);
                      }
                    }}
                    title={isHost ? 'Click to rename' : undefined}
                    className={`mt-1 truncate text-sm font-bold text-white ${
                      isHost ? 'cursor-pointer hover:text-amber-300' : ''
                    }`}
                  >
                    {ch.name}
                  </div>
                )}
                <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">
                  {ch.description}
                </p>
              </div>

              {isHost && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void onUpdatePool({ action: 'remove', characterId: ch.id })}
                  className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                  title="Remove character"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
