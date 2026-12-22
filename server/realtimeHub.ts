import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  RING_BUFFER_SIZE,
  WS_MAX_BUFFERED_BYTES,
  WS_PING_INTERVAL_MS,
} from '../src/shared/constants';
import type { Ball, WsServerMessage } from '../src/shared/types';
import type { BallService } from './ballService';
import { matchChannel, type PubSub } from './pubsub';

interface ClientEntry {
  socket: WebSocket;
  state: 'catching_up' | 'live';
  lastSent: number;
  buffer: Array<{ seq: number; serialized: string }>;
  isAlive: boolean;
}

const MAX_CLIENT_BUFFER = 500;

/**
 * Native WebSocket hub supporting:
 * - Single JSON serialization per fan-out event
 * - In-memory ring buffer per match for zero-DB recent replays
 * - Catch-up buffer + seq de-duplication so reconnecting fans never miss or duplicate a ball (INV-05)
 * - Heartbeat ping/pong and slow-consumer backpressure shedding (1013)
 */
export class RealtimeHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Map<string, Set<ClientEntry>>();
  private readonly ringBuffers = new Map<string, Ball[]>();
  private readonly unsubs = new Map<string, () => Promise<void>>();
  private readonly heartbeatTimer: NodeJS.Timeout;

  constructor(
    httpServer: HttpServer,
    private readonly ballService: BallService,
    private readonly pubsub: PubSub
  ) {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (url.pathname !== '/ws') {
        return; // Let Vite or other handlers ignore cleanly
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.handleUpgrade(ws, req, url);
      });
    });

    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), WS_PING_INTERVAL_MS);
  }

  private async handleUpgrade(ws: WebSocket, _req: IncomingMessage, url: URL): Promise<void> {
    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    const sinceRaw = url.searchParams.get('since');

    if (!matchId) {
      ws.close(4400, 'matchId is required');
      return;
    }

    let since: number | null = null;
    if (sinceRaw !== null && sinceRaw !== '') {
      if (!/^\d+$/.test(sinceRaw)) {
        ws.close(4400, 'since must be a non-negative integer');
        return;
      }
      since = Number(sinceRaw);
    }

    const match = this.ballService.getMatchRow(matchId);
    if (!match) {
      ws.close(4404, 'match not found');
      return;
    }

    await this.attach(ws, matchId, since);
  }

  private async ensureSubscribed(matchId: string): Promise<void> {
    if (this.unsubs.has(matchId)) return;

    // Seed ring buffer from DB on first subscriber
    const recent = this.ballService.listRecent(matchId, RING_BUFFER_SIZE);
    this.ringBuffers.set(matchId, recent);

    const unsub = await this.pubsub.subscribe(matchChannel(matchId), (raw) => {
      this.onPubSubEvent(matchId, raw);
    });
    this.unsubs.set(matchId, unsub);
  }

  private pushToRingBuffer(matchId: string, ball: Ball): void {
    let ring = this.ringBuffers.get(matchId);
    if (!ring) {
      ring = [];
      this.ringBuffers.set(matchId, ring);
    }
    if (ring.length > 0 && ball.seq <= ring[ring.length - 1].seq) {
      return;
    }
    ring.push(ball);
    if (ring.length > RING_BUFFER_SIZE) {
      ring.shift();
    }
  }

  private onPubSubEvent(matchId: string, raw: string): void {
    let parsed: { kind: string; payload: WsServerMessage };
    try {
      parsed = JSON.parse(raw) as { kind: string; payload: WsServerMessage };
    } catch {
      return;
    }

    const serialized = JSON.stringify(parsed.payload);
    const isBall = parsed.kind === 'ball' && parsed.payload.type === 'ball';

    if (isBall) {
      this.pushToRingBuffer(matchId, parsed.payload as Ball);
    }

    const set = this.clients.get(matchId);
    if (!set || set.size === 0) return;

    for (const entry of set) {
      if (entry.socket.readyState !== WebSocket.OPEN) continue;

      if (entry.socket.bufferedAmount > WS_MAX_BUFFERED_BYTES) {
        entry.socket.close(1013, 'slow consumer');
        continue;
      }

      if (isBall) {
        const seq = (parsed.payload as Ball).seq;
        if (entry.state === 'catching_up') {
          if (entry.buffer.length >= MAX_CLIENT_BUFFER) {
            entry.socket.close(1013, 'replay buffer overflow');
            continue;
          }
          entry.buffer.push({ seq, serialized });
          continue;
        }
        if (seq <= entry.lastSent) continue;
        entry.lastSent = seq;
        entry.socket.send(serialized);
      } else {
        entry.socket.send(serialized);
      }
    }
  }

  async attach(socket: WebSocket, matchId: string, since: number | null): Promise<void> {
    await this.ensureSubscribed(matchId);

    const match = this.ballService.getMatchRow(matchId);
    const currentLastSeq = match?.last_seq ?? 0;

    const entry: ClientEntry = {
      socket,
      state: since !== null ? 'catching_up' : 'live',
      lastSent: since !== null ? since : currentLastSeq,
      buffer: [],
      isAlive: true,
    };

    let set = this.clients.get(matchId);
    if (!set) {
      set = new Set();
      this.clients.set(matchId, set);
    }
    set.add(entry);

    socket.on('pong', () => {
      entry.isAlive = true;
    });

    socket.on('close', () => {
      this.detach(matchId, entry);
    });

    socket.on('error', () => {
      this.detach(matchId, entry);
    });

    // Send hello immediately before any replay (SPEC §5)
    const hello: WsServerMessage = {
      type: 'hello',
      matchId,
      serverTime: Date.now(),
      lastSeq: currentLastSeq,
    };
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(hello));
    }

    if (since !== null) {
      this.replayAndFlush(matchId, entry, since);
    }
  }

  private replayAndFlush(matchId: string, entry: ClientEntry, since: number): void {
    try {
      const ring = this.ringBuffers.get(matchId) ?? [];
      const ringCanServe =
        ring.length > 0 && ring[0].seq <= since + 1;

      if (ringCanServe) {
        for (const ball of ring) {
          if (ball.seq <= since) continue;
          if (ball.seq <= entry.lastSent) continue;
          if (entry.socket.readyState !== WebSocket.OPEN) return;
          entry.socket.send(JSON.stringify(ball));
          entry.lastSent = ball.seq;
        }
      } else {
        // Page from SQLite if client is older than ring buffer
        let cursor = since;
        let hasMore = true;
        while (hasMore && entry.socket.readyState === WebSocket.OPEN) {
          const page = this.ballService.listSince(matchId, cursor, 500);
          for (const ball of page.balls) {
            if (ball.seq <= entry.lastSent) continue;
            entry.socket.send(JSON.stringify(ball));
            entry.lastSent = ball.seq;
          }
          if (page.balls.length === 0) break;
          cursor = page.balls[page.balls.length - 1].seq;
          hasMore = page.hasMore;
        }
      }

      // Flush live balls buffered during replay, skipping any seq <= lastSent (INV-05).
      for (const item of entry.buffer) {
        if (item.seq <= entry.lastSent) continue;
        if (entry.socket.readyState !== WebSocket.OPEN) return;
        entry.socket.send(item.serialized);
        entry.lastSent = item.seq;
      }
      entry.buffer = [];
      entry.state = 'live';
    } catch {
      if (entry.socket.readyState === WebSocket.OPEN) {
        entry.socket.close(1013, 'replay failed');
      }
    }
  }

  private detach(matchId: string, entry: ClientEntry): void {
    const set = this.clients.get(matchId);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) {
      this.clients.delete(matchId);
    }
  }

  private runHeartbeat(): void {
    for (const [matchId, set] of this.clients.entries()) {
      for (const entry of set) {
        if (!entry.isAlive) {
          entry.socket.terminate();
          this.detach(matchId, entry);
          continue;
        }
        entry.isAlive = false;
        if (entry.socket.readyState === WebSocket.OPEN) {
          entry.socket.ping();
        }
      }
    }
  }

  getClientCount(matchId: string): number {
    return this.clients.get(matchId)?.size ?? 0;
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const unsub of this.unsubs.values()) {
      await unsub();
    }
    this.unsubs.clear();
    this.wss.close();
  }
}
