/**
 * Per-room FIFO async mutex.
 * Ensures all actions for a given room execute sequentially so simultaneous
 * bids, passes, or timer expirations cannot interleave or double-win.
 */
export class ActionQueue {
  private queues = new Map<string, Promise<unknown>>();

  enqueue<T>(roomKey: string, task: () => Promise<T> | T): Promise<T> {
    const previous = this.queues.get(roomKey) ?? Promise.resolve();
    const next = previous.then(
      () => task(),
      () => task(),
    );

    const tracked = next.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(roomKey, tracked);

    tracked.finally(() => {
      if (this.queues.get(roomKey) === tracked) {
        this.queues.delete(roomKey);
      }
    });

    return next;
  }

  clear(roomKey: string): void {
    this.queues.delete(roomKey);
  }
}
