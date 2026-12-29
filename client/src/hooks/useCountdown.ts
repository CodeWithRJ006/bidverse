import { useEffect, useState } from 'react';

export function useCountdown(
  endsAt: number | null,
  pausedRemainingMs: number | null,
  clockOffsetMs: number,
  isPaused: boolean,
): number {
  const [remainingMs, setRemainingMs] = useState<number>(0);

  useEffect(() => {
    if (isPaused && pausedRemainingMs !== null) {
      setRemainingMs(Math.max(0, pausedRemainingMs));
      return;
    }
    if (!endsAt) {
      setRemainingMs(0);
      return;
    }

    const update = () => {
      const serverNow = Date.now() + clockOffsetMs;
      setRemainingMs(Math.max(0, endsAt - serverNow));
    };

    update();
    const id = setInterval(update, 100);
    return () => clearInterval(id);
  }, [endsAt, pausedRemainingMs, clockOffsetMs, isPaused]);

  return remainingMs;
}
