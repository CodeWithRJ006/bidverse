import { Activity, ArrowLeft, Clock, Eye, Gavel, Lock, MessageSquare, Trophy, Users } from 'lucide-react';
import { useEffect, useState } from 'react';

interface AnalyticsData {
  uptimeSeconds: number;
  totalVisits: number;
  uniqueVisitors: number;
  onlineConnections: number;
  activeRooms: number;
  totalRoomsCreated: number;
  totalMatchesCompleted: number;
  totalBidsPlaced: number;
  totalChatMessages: number;
  totalPlayHours: number;
  totalPlayMinutes: number;
}

export function StatsScreen({ onBack }: { onBack: () => void }) {
  const [adminKey, setAdminKey] = useState('');
  const [submittedKey, setSubmittedKey] = useState('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!submittedKey) return;
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/analytics', {
          headers: { 'x-admin-key': submittedKey },
        });
        if (res.status === 401) {
          if (active) {
            setError('Invalid admin key.');
            setData(null);
          }
          return;
        }
        if (!res.ok) throw new Error('Failed to load analytics');
        const json = (await res.json()) as AnalyticsData;
        if (active) {
          setData(json);
          setError(null);
        }
      } catch {
        if (active) setError('Unable to fetch live analytics right now.');
      }
    };
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [submittedKey]);

  const cards = data
    ? [
        { label: 'Total Visits', value: data.totalVisits.toLocaleString(), icon: Eye, color: 'text-sky-400' },
        { label: 'Unique Visitors', value: data.uniqueVisitors.toLocaleString(), icon: Users, color: 'text-indigo-400' },
        { label: 'Online Right Now', value: data.onlineConnections.toLocaleString(), icon: Activity, color: 'text-emerald-400' },
        {
          label: 'Total Hours Played',
          value: `${data.totalPlayHours} hrs`,
          sub: `${data.totalPlayMinutes} mins`,
          icon: Clock,
          color: 'text-amber-400',
        },
        { label: 'Active Rooms', value: data.activeRooms.toLocaleString(), icon: Gavel, color: 'text-rose-400' },
        { label: 'Rooms Created', value: data.totalRoomsCreated.toLocaleString(), icon: Gavel, color: 'text-violet-400' },
        { label: 'Matches Completed', value: data.totalMatchesCompleted.toLocaleString(), icon: Trophy, color: 'text-amber-300' },
        { label: 'Total Bids Placed', value: data.totalBidsPlaced.toLocaleString(), icon: Gavel, color: 'text-emerald-300' },
        { label: 'Chat Messages', value: data.totalChatMessages.toLocaleString(), icon: MessageSquare, color: 'text-cyan-300' },
      ]
    : [];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to BidVerse
        </button>
        {data && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Private Admin Telemetry
          </span>
        )}
      </div>

      <div>
        <h1 className="text-2xl sm:text-3xl font-black text-white">BidVerse Admin Stats</h1>
        <p className="text-xs text-slate-400 mt-1">
          Private owner-only metrics. Protected by ADMIN_STATS_KEY.
        </p>
      </div>

      {!data && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setSubmittedKey(adminKey.trim());
          }}
          className="max-w-sm rounded-2xl border border-white/10 bg-slate-900/90 p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <Lock className="h-4 w-4" />
            Enter Admin Key
          </div>
          <input
            type="password"
            required
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
            placeholder="ADMIN_STATS_KEY"
            className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Unlock Stats
          </button>
        </form>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <div
                key={c.label}
                className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {c.label}
                  </span>
                  <Icon className={`h-4 w-4 ${c.color}`} />
                </div>
                <div className="text-2xl font-black text-white tabular-nums">{c.value}</div>
                {c.sub && <div className="text-[11px] text-slate-400">{c.sub}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
