import { Redis } from 'ioredis';

export interface SnapshotStore {
  save(code: string, snapshotJson: string): Promise<void>;
  delete(code: string): Promise<void>;
  loadAll(): Promise<string[]>;
  close(): Promise<void>;
}

export class MemorySnapshotStore implements SnapshotStore {
  private store = new Map<string, string>();

  async save(code: string, snapshotJson: string): Promise<void> {
    this.store.set(code.toUpperCase(), snapshotJson);
  }

  async delete(code: string): Promise<void> {
    this.store.delete(code.toUpperCase());
  }

  async loadAll(): Promise<string[]> {
    return Array.from(this.store.values());
  }

  async close(): Promise<void> {
    // No-op; preserves contents across simulated server restarts in tests
  }
}

const KEY_PREFIX = 'bidverse:room:';

export class RedisSnapshotStore implements SnapshotStore {
  private client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
  }

  async connect(): Promise<void> {
    await this.client.connect();
  }

  async save(code: string, snapshotJson: string): Promise<void> {
    await this.client.set(`${KEY_PREFIX}${code.toUpperCase()}`, snapshotJson, 'EX', 7200);
  }

  async delete(code: string): Promise<void> {
    await this.client.del(`${KEY_PREFIX}${code.toUpperCase()}`);
  }

  async loadAll(): Promise<string[]> {
    const keys = await this.client.keys(`${KEY_PREFIX}*`);
    if (keys.length === 0) return [];
    const values = await this.client.mget(...keys);
    return values.filter((v): v is string => typeof v === 'string' && v.length > 0);
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}
