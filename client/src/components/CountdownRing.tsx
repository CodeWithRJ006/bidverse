import { LOT_DURATION_MS } from '@bidverse/shared';

interface CountdownRingProps {
  remainingMs: number;
  totalMs?: number;
  isPaused: boolean;
}

export function CountdownRing({
  remainingMs,
  totalMs = LOT_DURATION_MS,
  isPaused,
}: CountdownRingProps) {
  const seconds = Math.ceil(remainingMs / 1000);
  const ratio = Math.max(0, Math.min(1, remainingMs / totalMs));
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const strokeColor = isPaused
    ? '#94a3b8'
    : seconds <= 5
      ? '#ef4444'
      : seconds <= 10
        ? '#f59e0b'
        : '#10b981';

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="5"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 100ms linear, stroke 200ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={`text-lg font-extrabold tabular-nums leading-none ${
            seconds <= 5 && !isPaused ? 'text-red-400' : 'text-white'
          }`}
        >
          {isPaused ? '⏸' : `${seconds}s`}
        </span>
      </div>
    </div>
  );
}
