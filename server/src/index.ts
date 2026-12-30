import { DEFAULT_MIN_PLAYERS } from '@bidverse/shared';
import { createAppServer } from './server.js';
import { RedisSnapshotStore } from './storage/snapshotStore.js';

const port = Number(process.env.PORT ?? 3000);
const minPlayers = Number(process.env.MIN_PLAYERS ?? DEFAULT_MIN_PLAYERS);
const redisUrl = process.env.REDIS_URL?.trim();

async function main() {
  let snapshotStore: RedisSnapshotStore | undefined;
  if (redisUrl) {
    snapshotStore = new RedisSnapshotStore(redisUrl);
    await snapshotStore.connect();
    console.log('Connected to Redis snapshot store');
  }

  const server = createAppServer({
    roomManager: { minPlayers, snapshotStore },
  });

  if (snapshotStore) {
    const restoredCount = await server.roomManager.restoreFromStore();
    console.log(`Restored ${restoredCount} room(s) from Redis`);
  }

  server.httpServer.listen(port, () => {
    console.log(`BidVerse server listening on port ${port}`);
  });

  const shutdown = async () => {
    console.log('Shutting down gracefully...');
    await server.close();
    if (snapshotStore) {
      await snapshotStore.close();
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection (kept alive):', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception (kept alive):', err);
  });
}

void main();
