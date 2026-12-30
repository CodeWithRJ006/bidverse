import crypto from 'node:crypto';

export interface AnalyticsSnapshot {
  startedAt: number;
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

export class AnalyticsTracker {
  private readonly startedAt = Date.now();
  private totalVisits = 0;
  private uniqueVisitorHashes = new Set<string>();
  private activeSockets = new Map<string, number>(); // socketId -> connectedAt
  private totalPlayMs = 0;
  private totalRoomsCreated = 0;
  private totalMatchesCompleted = 0;
  private totalBidsPlaced = 0;
  private totalChatMessages = 0;

  recordVisit(ipOrId: string): void {
    this.totalVisits += 1;
    const hash = crypto.createHash('sha256').update(ipOrId || 'anon').digest('hex').slice(0, 16);
    if (this.uniqueVisitorHashes.size < 100_000) {
      this.uniqueVisitorHashes.add(hash);
    }
  }

  recordSocketConnected(socketId: string, now = Date.now()): void {
    if (!this.activeSockets.has(socketId)) {
      this.activeSockets.set(socketId, now);
    }
  }

  recordSocketDisconnected(socketId: string, now = Date.now()): void {
    const connectedAt = this.activeSockets.get(socketId);
    if (connectedAt !== undefined) {
      this.totalPlayMs += Math.max(0, now - connectedAt);
      this.activeSockets.delete(socketId);
    }
  }

  recordRoomCreated(): void {
    this.totalRoomsCreated += 1;
  }

  recordMatchCompleted(): void {
    this.totalMatchesCompleted += 1;
  }

  recordBidPlaced(): void {
    this.totalBidsPlaced += 1;
  }

  recordChatMessage(): void {
    this.totalChatMessages += 1;
  }

  getSnapshot(activeRooms: number, now = Date.now()): AnalyticsSnapshot {
    let livePlayMs = 0;
    for (const connectedAt of this.activeSockets.values()) {
      livePlayMs += Math.max(0, now - connectedAt);
    }
    const combinedMs = this.totalPlayMs + livePlayMs;
    const totalPlayMinutes = Math.round((combinedMs / 60_000) * 10) / 10;
    const totalPlayHours = Math.round((combinedMs / 3_600_000) * 100) / 100;

    return {
      startedAt: this.startedAt,
      uptimeSeconds: Math.floor((now - this.startedAt) / 1000),
      totalVisits: this.totalVisits,
      uniqueVisitors: this.uniqueVisitorHashes.size,
      onlineConnections: this.activeSockets.size,
      activeRooms,
      totalRoomsCreated: this.totalRoomsCreated,
      totalMatchesCompleted: this.totalMatchesCompleted,
      totalBidsPlaced: this.totalBidsPlaced,
      totalChatMessages: this.totalChatMessages,
      totalPlayHours,
      totalPlayMinutes,
    };
  }
}
