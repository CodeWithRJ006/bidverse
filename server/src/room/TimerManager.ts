export class TimerManager {
  private lotTimers = new Map<string, NodeJS.Timeout>();
  private hostDropTimers = new Map<string, NodeJS.Timeout>();
  private idleTimers = new Map<string, NodeJS.Timeout>();

  scheduleLotTimer(roomCode: string, delayMs: number, callback: () => void): void {
    this.clearLotTimer(roomCode);
    const timer = setTimeout(() => {
      this.lotTimers.delete(roomCode);
      callback();
    }, Math.max(0, delayMs));
    this.lotTimers.set(roomCode, timer);
  }

  clearLotTimer(roomCode: string): void {
    const existing = this.lotTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.lotTimers.delete(roomCode);
    }
  }

  scheduleHostDropTimer(roomCode: string, delayMs: number, callback: () => void): void {
    this.clearHostDropTimer(roomCode);
    const timer = setTimeout(() => {
      this.hostDropTimers.delete(roomCode);
      callback();
    }, Math.max(0, delayMs));
    this.hostDropTimers.set(roomCode, timer);
  }

  clearHostDropTimer(roomCode: string): void {
    const existing = this.hostDropTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.hostDropTimers.delete(roomCode);
    }
  }

  scheduleIdleTimer(roomCode: string, delayMs: number, callback: () => void): void {
    this.clearIdleTimer(roomCode);
    const timer = setTimeout(() => {
      this.idleTimers.delete(roomCode);
      callback();
    }, Math.max(0, delayMs));
    timer.unref?.();
    this.idleTimers.set(roomCode, timer);
  }

  clearIdleTimer(roomCode: string): void {
    const existing = this.idleTimers.get(roomCode);
    if (existing) {
      clearTimeout(existing);
      this.idleTimers.delete(roomCode);
    }
  }

  clearRoom(roomCode: string): void {
    this.clearLotTimer(roomCode);
    this.clearHostDropTimer(roomCode);
    this.clearIdleTimer(roomCode);
  }

  clearAll(): void {
    for (const timer of this.lotTimers.values()) clearTimeout(timer);
    for (const timer of this.hostDropTimers.values()) clearTimeout(timer);
    for (const timer of this.idleTimers.values()) clearTimeout(timer);
    this.lotTimers.clear();
    this.hostDropTimers.clear();
    this.idleTimers.clear();
  }
}
