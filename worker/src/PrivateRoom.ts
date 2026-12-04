import { DurableObject } from "cloudflare:workers";
import { MAX_FRAME_BYTES, ROOM_CAPACITY, ROOM_COUNT, validSessionCode } from "../../shared/src/index";
import { CLOSE, Hub, type Connection, type ConnectionState, type SessionSnapshot, type StoredDrawing } from "../../shared/relay/hub";
import { nodeHubCrypto } from "../../shared/relay/nodeCrypto";

export const PRIVATE_ROOM_HEADER = "X-DualScreen-Room";
const HELLO_TIMEOUT_MS = 10_000;
const MAX_SEATS = ROOM_COUNT * ROOM_CAPACITY + 32;
const MAX_SOCKETS = MAX_SEATS + 32;
const encoder = new TextEncoder();

interface RoomEnv {
  RELAY_DIAGNOSTICS?: string;
}

interface Attachment {
  invitation: string;
  helloDeadline: number;
  state?: ConnectionState;
}

interface Peer {
  attachment: Attachment;
  connection: Connection;
  closing: boolean;
}

interface StoredRoom extends Omit<SessionSnapshot, "drawings"> {
  version: 1;
  order: string[];
}

// Store drawings separately. A full replay ring can exceed SQLite's row limit,
// and appending one drawing should not rewrite the rest of the ring.
class RoomStorage {
  private metadata?: string;
  private drawings = new Map<string, string>();

  constructor(private storage: DurableObjectStorage) {}

  read(): SessionSnapshot | undefined {
    if (!this.storage.kv.get<boolean>("private-room")) return;
    const rows = this.storage.sql.exec<{ key: string; value: string }>("SELECT key, value FROM room_state");
    const records = new Map<string, StoredDrawing>();
    for (const { key, value } of rows) {
      if (key === "state") {
        this.metadata = value;
        continue;
      }
      const drawing = JSON.parse(value) as StoredDrawing;
      records.set(key, drawing);
      this.drawings.set(key, this.replayChanges(drawing));
    }
    if (!this.metadata) throw new Error("Missing private room state");
    const { version, order, ...state } = JSON.parse(this.metadata) as StoredRoom;
    if (version !== 1) throw new Error("Unsupported private room state");
    const drawings = order.map((key) => {
      const drawing = records.get(key);
      if (!drawing) throw new Error("Missing private drawing state");
      return drawing;
    });
    return { ...state, drawings };
  }

  write({ drawings, ...state }: SessionSnapshot) {
    const order: string[] = [];
    const next = new Map<string, string>();
    const updates = new Map<string, StoredDrawing>();
    for (const drawing of drawings) {
      const { room, seq } = drawing.message;
      const key = `${room}/${seq}`;
      const changes = this.replayChanges(drawing);
      order.push(key);
      next.set(key, changes);
      if (this.drawings.get(key) !== changes) updates.set(key, drawing);
    }
    const removals = [...this.drawings.keys()].filter((key) => !next.has(key));
    const metadata = JSON.stringify({ version: 1, ...state, order } satisfies StoredRoom);
    if (metadata === this.metadata && !updates.size && !removals.length) return;
    this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      if (!this.metadata) {
        sql.exec("CREATE TABLE room_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
        this.storage.kv.put("private-room", true);
      }
      for (const key of removals) sql.exec("DELETE FROM room_state WHERE key = ?", key);
      for (const [key, drawing] of updates) {
        sql.exec("INSERT OR REPLACE INTO room_state VALUES (?, ?)", key, JSON.stringify(drawing));
      }
      if (metadata !== this.metadata) sql.exec("INSERT OR REPLACE INTO room_state VALUES ('state', ?)", metadata);
    });
    this.metadata = metadata;
    this.drawings = next;
  }

  async clear() {
    if (!this.metadata) return false;
    await this.storage.deleteAll();
    this.metadata = undefined;
    this.drawings.clear();
    return true;
  }

  private replayChanges({ message, statuses }: StoredDrawing) {
    // The Hub only changes the sender alias and delivery status after append.
    return JSON.stringify([message.from.peer, statuses]);
  }
}

export class PrivateRoom extends DurableObject<RoomEnv> {
  private readonly scope: string;
  private readonly store: RoomStorage;
  private readonly hub = new Hub(nodeHubCrypto, { maxSessions: 1, maxSeats: MAX_SEATS, helloTimeoutMs: 0 });
  private readonly peers = new Map<WebSocket, Peer>();
  private readonly instance = crypto.randomUUID();
  private readonly constructedAt = Date.now();
  private alarmAt: number | null | undefined;

  constructor(ctx: DurableObjectState, env: RoomEnv) {
    super(ctx, env);
    this.scope = ctx.id.toString();
    this.store = new RoomStorage(ctx.storage);
    const snapshot = this.store.read();
    if (snapshot) this.hub.restoreSession(this.scope, snapshot);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("pc-ping", "pc-pong"));
    for (const socket of ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const attachment = socket.deserializeAttachment() as Attachment | null;
      if (attachment) this.bind(socket, attachment);
    }
    this.hub.detachMissingConnections();
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/__relay/diagnostics" && this.env.RELAY_DIAGNOSTICS === "true") {
      this.expire(Date.now());
      await this.finish();
      let lastFixedPongAt = 0;
      for (const socket of this.peers.keys()) {
        lastFixedPongAt = Math.max(lastFixedPongAt, this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0);
      }
      return Response.json({ ...this.hub.stats(), connections: this.peers.size, alarmAt: this.alarmAt,
        instance: this.instance, constructedAt: this.constructedAt, lastFixedPongAt: lastFixedPongAt || null }, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (path !== "/ws") return new Response(null, { status: 404 });
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(null, { status: 426 });
    }
    const invitation = request.headers.get(PRIVATE_ROOM_HEADER);
    if (!validSessionCode(invitation)) return new Response(null, { status: 400 });

    const now = Date.now();
    this.expire(now);
    if (this.peers.size >= MAX_SOCKETS) {
      await this.finish();
      return new Response(null, { status: 503 });
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    const attachment = { invitation, helloDeadline: now + HELLO_TIMEOUT_MS };
    const peer = this.bind(pair[1], attachment);
    this.saveAttachment(pair[1], peer);
    await this.finish();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    const peer = this.peers.get(socket);
    if (!peer) return;
    this.expire(Date.now());
    if (!peer.closing) {
      const bytes = typeof data === "string"
        ? data.length > MAX_FRAME_BYTES ? data.length : encoder.encode(data).byteLength
        : data.byteLength;
      if (bytes > MAX_FRAME_BYTES) this.closeSocket(socket, peer, 1009, "frame too large");
      else peer.connection.frame(typeof data === "string" ? data : null);
    }
    if (!peer.closing) this.saveAttachment(socket, peer);
    await this.finish();
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string) {
    const peer = this.peers.get(socket);
    if (peer) peer.closing = true;
    if (socket.readyState !== WebSocket.CLOSED) {
      if (code === 1000 || (code >= 3000 && code < 5000)) socket.close(code, reason);
      else socket.close();
    }
    await this.finish();
  }

  async webSocketError(socket: WebSocket) {
    const peer = this.peers.get(socket);
    if (peer) this.closeSocket(socket, peer, 1011, "transport error");
    await this.finish();
  }

  async alarm() {
    this.alarmAt = null;
    this.expire(Date.now());
    await this.finish();
  }

  private bind(socket: WebSocket, attachment: Attachment) {
    const peer: Peer = {
      attachment,
      closing: false,
      connection: this.hub.connect({
        send: (frame) => {
          if (socket.readyState !== WebSocket.OPEN || peer.closing) return false;
          try {
            socket.send(JSON.stringify(frame.t === "welcome" ? { ...frame, keepalive: "fixed" } : frame));
            return true;
          } catch {
            this.closeSocket(socket, peer, 1011, "transport error");
            return false;
          }
        },
        close: (code, reason) => this.closeSocket(socket, peer, code, reason),
      }, { invitation: attachment.invitation, scope: this.scope, restored: attachment.state }),
    };
    this.peers.set(socket, peer);
    return peer;
  }

  private saveAttachment(socket: WebSocket, peer: Peer) {
    peer.attachment.state = peer.connection.snapshot();
    socket.serializeAttachment(peer.attachment);
  }

  private closeSocket(socket: WebSocket, peer: Peer, code?: number, reason?: string) {
    peer.closing = true;
    if (socket.readyState === WebSocket.OPEN) {
      socket.serializeAttachment(null);
      socket.close(code, reason);
    }
  }

  private expire(now: number) {
    this.hub.expireSeats(now);
    for (const [socket, peer] of this.peers) {
      if (!peer.attachment.state?.seat && peer.attachment.helloDeadline <= now) {
        this.closeSocket(socket, peer, CLOSE.HELLO_TIMEOUT, "hello timeout");
      }
    }
  }

  private finish() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let deadline = Infinity;
      for (const [socket, peer] of this.peers) {
        if (peer.closing) {
          this.peers.delete(socket);
          peer.connection.close();
        } else if (!peer.attachment.state?.seat) {
          deadline = Math.min(deadline, peer.attachment.helloDeadline);
        }
      }
      const snapshot = this.hub.snapshotSession(this.scope);
      if (snapshot) this.store.write(snapshot);
      else if (await this.store.clear()) this.alarmAt = undefined;
      deadline = Math.min(deadline, this.hub.nextExpiry());
      const desired = Number.isFinite(deadline) ? deadline : null;
      const current = this.alarmAt === undefined ? await this.ctx.storage.getAlarm() : this.alarmAt;
      if (desired !== current) {
        if (desired === null) await this.ctx.storage.deleteAlarm();
        else await this.ctx.storage.setAlarm(desired);
      }
      this.alarmAt = desired;
    });
  }
}
