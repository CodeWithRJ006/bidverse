import type { Tier } from '@bidverse/shared';

export const TIER_STYLES: Record<
  Tier,
  {
    badge: string;
    border: string;
    glow: string;
    gradient: string;
    label: string;
  }
> = {
  S: {
    badge: 'bg-amber-400/20 text-amber-300 border-amber-400/50',
    border: 'border-amber-400/50',
    glow: 'shadow-[0_0_35px_-8px_rgba(251,191,36,0.45)]',
    gradient: 'from-amber-500/25 via-orange-500/10 to-slate-900/90',
    label: 'S-Tier Legend',
  },
  A: {
    badge: 'bg-violet-400/20 text-violet-300 border-violet-400/50',
    border: 'border-violet-400/45',
    glow: 'shadow-[0_0_30px_-8px_rgba(167,139,250,0.4)]',
    gradient: 'from-violet-500/25 via-fuchsia-500/10 to-slate-900/90',
    label: 'A-Tier Star',
  },
  B: {
    badge: 'bg-sky-400/20 text-sky-300 border-sky-400/45',
    border: 'border-sky-400/40',
    glow: 'shadow-[0_0_25px_-8px_rgba(56,189,248,0.35)]',
    gradient: 'from-sky-500/20 via-cyan-500/10 to-slate-900/90',
    label: 'B-Tier Contender',
  },
  C: {
    badge: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/40',
    border: 'border-emerald-400/35',
    glow: 'shadow-[0_0_20px_-8px_rgba(52,211,153,0.3)]',
    gradient: 'from-emerald-500/20 via-teal-500/10 to-slate-900/90',
    label: 'C-Tier Sleeper',
  },
};

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}
