import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseClientMsg, type ChatMessage, type ClientMsg, type Member, type ServerMsg } from "@dualscreen/shared";
import { ChatNet, type NetEvent } from "../../client/src/apps/picturechat/net";
import { PrivateSafety } from "../../client/src/apps/picturechat/privateSafety";

/** Minimal browser-ish environment: WebSocket, sessionStorage, location. */
class FakeWS {
  static OPEN = 1;
  static all: FakeWS[] = [];
  readyState = 0;
  sent: ClientMsg[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeWS.all.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.readyState = 3;
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  recv(m: ServerMsg) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  serverClose(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  of<T extends ClientMsg["t"]>(t: T) {
    return this.sent.filter((m) => m.t === t) as Extract<ClientMsg, { t: T }>[];
  }
}

const store = new Map<string, string>();
const me: Member = { id: "me0000000001", nickname: "me", color: 1 };
const bob: Member = { id: "bob000000001", nickname: "bob", color: 2 };
const msg = (seq: number, from = bob, id = "m" + seq + "xxxxxx"): ChatMessage => ({
  seq,
  room: 0,
  id,
  from,
  w: 228,
  h: 16,
  data: "",
  ts: 0,
});

let net: ChatNet;
let events: NetEvent[];
const ws = () => FakeWS.all[FakeWS.all.length - 1];
const messages = () => events.filter((e) => e.t === "message").map((e) => (e as any).msg.seq);

function online(resume = "token-aaaaaaaa", room: number | null = null) {
  ws().open();
  ws().recv({ t: "welcome", you: me, resume, counts: [0, 0, 0, 0], room });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWS.all = [];
  store.clear();
  vi.stubGlobal("WebSocket", FakeWS);
  vi.stubGlobal("location", { protocol: "http:", host: "localhost" });
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  net = new ChatNet("SESS1", () => ({ nickname: "me", color: 1 }));
  events = [];
  net.on((e) => events.push(e));
});
afterEach(() => {
  net.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ChatNet", () => {
  it("says hello and stores the resume token", () => {
    online();
    expect(ws().of("hello")[0]).toMatchObject({ session: "SESS1", nickname: "me" });
    expect(store.get("pc:resume:SESS1")).toBe("token-aaaaaaaa");
    expect(net.status).toBe("online");
  });

  it("retries a stalled handshake without losing the chosen room", () => {
    const stalled = ws();
    net.join(1);
    vi.advanceTimersByTime(4999);
    expect(ws()).toBe(stalled);
    expect(net.status).toBe("connecting");

    vi.advanceTimersByTime(1);
    expect(stalled.readyState).toBe(3);
    expect(net.status).toBe("offline");
    vi.advanceTimersByTime(1000);
    expect(ws()).not.toBe(stalled);
    online();
    expect(ws().of("join")).toEqual([{ t: "join", room: 1 }]);
    vi.advanceTimersByTime(5000);
    expect(net.status).toBe("online");
    expect(FakeWS.all).toHaveLength(2);
  });

  it("cancels the handshake timeout when the app closes", () => {
    net.close();
    vi.advanceTimersByTime(6000);
    expect(FakeWS.all).toHaveLength(1);
  });

  it("omits a rejected saved message on every hello and profile update without changing the saved text", () => {
    const saved = { nickname: "me", color: 1, message: "\u3099" };
    net.close();
    net = new ChatNet("SESS1", () => saved);
    online();
    expect(parseClientMsg(JSON.stringify(ws().of("hello")[0]))?.t).toBe("hello");
    expect(ws().of("hello")[0]).not.toHaveProperty("message");

    ws().serverClose();
    vi.advanceTimersByTime(1000);
    online();
    expect(ws().of("hello")[0]).not.toHaveProperty("message");
    net.updateProfile();
    expect(ws().of("profile")[0]).not.toHaveProperty("message");
    expect(saved.message).toBe("\u3099");

    saved.message = "";
    net.updateProfile();
    expect(ws().of("profile").at(-1)?.message).toBe("");
  });

  it("drops duplicate and out-of-order messages", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me, bob], seq: 4 });
    ws().recv({ t: "message", msg: msg(4) }); // already before our join
    ws().recv({ t: "message", msg: msg(5) });
    ws().recv({ t: "message", msg: msg(5) });
    ws().recv({ t: "message", msg: { ...msg(6), room: 1 } }); // other room
    ws().recv({ t: "message", msg: msg(6) });
    expect(messages()).toEqual([5, 6]);
  });

  it("resumes the seat and asks for missed messages since the last seq", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    ws().recv({ t: "message", msg: msg(1) });
    ws().recv({ t: "message", msg: msg(2) });
    ws().serverClose();
    expect(net.status).toBe("offline");
    vi.advanceTimersByTime(1000);
    online("token-aaaaaaaa", 0);
    expect(ws().of("hello")[0].resume).toBe("token-aaaaaaaa");
    expect(ws().of("join")).toEqual([{ t: "join", room: 0, since: 2 }]);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 4 });
    ws().recv({ t: "message", msg: msg(2) }); // replay overlap is ignored
    ws().recv({ t: "message", msg: msg(3) });
    ws().recv({ t: "message", msg: msg(4) });
    expect(messages()).toEqual([1, 2, 3, 4]);
  });

  it("rejoins as a new member when the seat was lost, and resets ordering if the server restarted", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    for (let i = 1; i <= 9; i++) ws().recv({ t: "message", msg: msg(i) });
    ws().serverClose();
    vi.advanceTimersByTime(1000);
    online("token-bbbbbbbb", null); // new seat
    expect(ws().of("join")).toEqual([{ t: "join", room: 0 }]);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 }); // fresh server: seq restarted
    ws().recv({ t: "message", msg: msg(1, bob, "newid1xxxx") });
    expect(messages().slice(-1)).toEqual([1]);
  });

  it("retries pending sends after reconnect until acked", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    const id = net.send(228, 16, "AAAA");
    expect(net.pendingCount).toBe(1);
    ws().serverClose();
    vi.advanceTimersByTime(1000);
    online("token-aaaaaaaa", 0);
    expect(ws().of("send")).toHaveLength(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    const sends = ws().of("send");
    expect(sends.map((s) => s.id)).toEqual([id]);
    // join (with since) must go out before the retried send
    expect(ws().sent.findIndex((m) => m.t === "join")).toBeLessThan(ws().sent.findIndex((m) => m.t === "send"));
    ws().recv({ t: "ack", id, seq: 1 });
    expect(net.pendingCount).toBe(0);
  });

  it("keeps offline drawings in their original room and waits for its join acknowledgement", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    ws().serverClose();
    const id = net.send(228, 16, "AAAA");
    net.join(1);
    vi.advanceTimersByTime(1000);
    online("token-aaaaaaaa", 0);
    expect(ws().of("join")).toEqual([{ t: "join", room: 1 }]);
    expect(ws().of("send")).toEqual([]);
    ws().recv({ t: "joined", room: 1, members: [me], seq: 12 });
    expect(ws().of("send")).toEqual([]);
    net.join(0);
    expect(ws().of("send")).toEqual([]);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 4 });
    expect(ws().of("send").map((m) => m.id)).toEqual([id]);
  });

  it("holds a drawing queued during the first join until the room is confirmed", () => {
    online();
    net.join(0);
    const id = net.send(228, 16, "AAAA");
    expect(id).toBeDefined();
    expect(ws().of("send")).toEqual([]);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    expect(ws().of("send").map((m) => m.id)).toEqual([id]);
  });

  it("paces offline drawings and retries a rate-limited drawing without dropping it", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    ws().serverClose();
    const ids = Array.from({ length: 7 }, () => net.send(228, 16, "AAAA"));
    vi.advanceTimersByTime(1000);
    online("token-aaaaaaaa", 0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    for (let i = 0; i < 6; i++) {
      expect(ws().of("send")[i]?.id).toBe(ids[i]);
      ws().recv({ t: "ack", id: ids[i], seq: i + 1 });
    }
    expect(ws().of("send").map((m) => m.id)).toEqual(ids.slice(0, 6));
    expect(net.pendingCount).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(ws().of("send").at(-1)?.id).toBe(ids[6]);
    const attempts = ws().of("send").length;
    ws().recv({ t: "error", code: "rate_limited", message: "slow down", id: ids[6] });
    expect(net.pendingCount).toBe(1);
    expect(ws().of("send")).toHaveLength(attempts);
    vi.advanceTimersByTime(10_000);
    expect(ws().of("send")).toHaveLength(attempts + 1);
    expect(ws().of("send").at(-1)?.id).toBe(ids[6]);
    ws().recv({ t: "ack", id: ids[6], seq: 7 });
    expect(net.pendingCount).toBe(0);
  });

  it("refreshes self from the joined roster and subsequent profile updates", () => {
    online();
    net.join(0);
    const restored = { ...me, nickname: "Restored", color: 4 };
    ws().recv({ t: "joined", room: 0, members: [restored, bob], seq: 0 });
    expect(net.me).toEqual(restored);
    const renamed = { ...me, nickname: "LongerName", color: 6 };
    ws().recv({ t: "member_update", room: 0, member: renamed });
    expect(net.me).toEqual(renamed);
    expect(net.members.find((m) => m.id === me.id)).toEqual(net.me);
  });

  it("goes back to the lobby if it left while offline", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me], seq: 0 });
    ws().serverClose();
    net.leave();
    vi.advanceTimersByTime(1000);
    online("token-aaaaaaaa", 0);
    expect(ws().of("leave")).toHaveLength(1);
    expect(ws().of("join")).toHaveLength(0);
  });

  it("detects a dead connection with ping timeout and reconnects", () => {
    online();
    const first = ws();
    vi.advanceTimersByTime(15_000);
    expect(first.of("ping")).toHaveLength(1);
    vi.advanceTimersByTime(6_000);
    expect(net.status).not.toBe("online");
    vi.advanceTimersByTime(1000);
    expect(FakeWS.all.length).toBe(2);
  });

  it("any server frame counts as a pong", () => {
    online();
    vi.advanceTimersByTime(15_000);
    ws().recv({ t: "pong", n: 1 });
    vi.advanceTimersByTime(6_000);
    expect(net.status).toBe("online");
    expect(FakeWS.all.length).toBe(1);
  });

  it("backs off with jitter and resets after a welcome", () => {
    const delays: number[] = [];
    for (let i = 0; i < 8; i++) {
      const before = FakeWS.all.length;
      ws().serverClose();
      let t = 0;
      while (FakeWS.all.length === before) {
        vi.advanceTimersByTime(50);
        t += 50;
      }
      delays.push(t);
    }
    expect(delays[0]).toBeLessThanOrEqual(450);
    expect(delays[5]).toBeGreaterThan(delays[0]);
    expect(Math.max(...delays)).toBeLessThanOrEqual(10_050);
  });

  it("drops its resume token when replaced by another tab", () => {
    online();
    ws().serverClose(4000);
    expect(store.get("pc:resume:SESS1")).toBeUndefined();
    vi.advanceTimersByTime(1000);
    ws().open();
    expect(ws().of("hello")[0].resume).toBeUndefined();
  });

  it("mutes members locally and persists per session", () => {
    online();
    net.join(0);
    ws().recv({ t: "joined", room: 0, members: [me, bob], seq: 0 });
    const sock = ws();
    net.mute(bob.id);
    expect(net.isMuted(bob.id)).toBe(true);
    ws().recv({ t: "message", msg: msg(1) });
    ws().recv({ t: "message", msg: msg(2, me) });
    expect(messages()).toEqual([2]);
    expect(JSON.parse(store.get("pc:mute:SESS1")!)).toEqual([bob.id]);
    net.mute(me.id); // can't mute yourself
    expect(net.isMuted(me.id)).toBe(false);
    // A new ChatNet for the same session (page reload) keeps the mute.
    const again = new ChatNet("SESS1", () => ({ nickname: "me", color: 1 }));
    expect(again.isMuted(bob.id)).toBe(true);
    again.close();
    net.unmute(bob.id);
    sock.recv({ t: "message", msg: msg(3) });
    expect(messages()).toEqual([2, 3]);
    expect(events.filter((e) => e.t === "mute")).toHaveLength(2);
  });

  it("sends reports", () => {
    online();
    expect(net.report(bob.id, 3)).toBe(true);
    expect(ws().of("report")).toEqual([{ t: "report", member: bob.id, seq: 3 }]);
  });

  it("falls back to seat-local mute when an older relay ignores private safety", async () => {
    net.close();
    const safety = new PrivateSafety("pc:private-safety:SESS1", { credential: "1".repeat(64), muted: {} });
    net = new ChatNet("SESS1", () => ({ nickname: "me", color: 1 }), undefined, async () => safety);
    ws().open();
    await Promise.resolve();
    expect(ws().of("hello")[0]?.privateSafety?.blocked).toEqual([]);
    ws().recv({ t: "welcome", you: me, resume: "token-aaaaaaaa", counts: [0, 0, 0, 0], room: null });
    expect(net.privateSafety?.supported).toBe(false);
    net.changeBlock("a".repeat(22), true);
    expect(ws().of("private_block")).toEqual([]);
    net.mute(bob.id);
    expect(net.isMuted(bob.id)).toBe(true);
  });

  it("keeps the latest block acknowledgement across same-invitation tabs", () => {
    const key = "pc:private-safety:SESS1";
    const saved = { credential: "1".repeat(64), muted: {} };
    const data = new Map([[key, JSON.stringify(saved)]]);
    let interleave = false;
    vi.stubGlobal("localStorage", {
      get length() { return data.size; },
      key: (index: number) => [...data.keys()][index],
      getItem: (name: string) => data.get(name) ?? null,
      setItem: (name: string, value: string) => {
        if (interleave) data.set(key + ":6", "{}");
        data.set(name, value);
      },
      removeItem: (name: string) => data.delete(name),
    });
    const first = new PrivateSafety(key, saved);
    const second = new PrivateSafety(key, saved);
    const peer = "a".repeat(22);
    first.syncBlocks({ blocked: [], revision: 2 }, []);
    second.syncBlocks({ blocked: [peer], revision: 1 }, []);
    expect(second.hello()).toMatchObject({ blocked: [], revision: 2 });
    first.syncBlocks({ blocked: [peer], revision: 4 }, []);
    second.syncBlocks({ blocked: [], revision: 3 }, []);
    expect(new PrivateSafety(key, saved).hello()).toMatchObject({ blocked: [peer], revision: 4 });
    expect([...data.keys()]).toEqual([key, key + ":4"]);
    interleave = true;
    first.syncBlocks({ blocked: [peer], revision: 5 }, []);
    expect(first.hello()).toMatchObject({ blocked: [], revision: 6 });
    expect([...data.keys()]).toEqual([key, key + ":6"]);
  });

  it("retries a failed private-safety load before sending a new handshake", async () => {
    net.close();
    const safety = new PrivateSafety("pc:private-safety:SESS1", { credential: "1".repeat(64), muted: {} });
    const load = vi.fn<() => Promise<PrivateSafety>>().mockRejectedValueOnce(new Error("asset unavailable")).mockResolvedValue(safety);
    net = new ChatNet("SESS1", () => ({ nickname: "me", color: 1 }), undefined, load);
    const initial = ws();
    initial.open();
    await Promise.resolve();
    expect(initial.of("hello")).toEqual([]);
    expect(initial.readyState).toBe(3);
    await vi.advanceTimersByTimeAsync(400);
    ws().open();
    await Promise.resolve();
    expect(ws()).not.toBe(initial);
    expect(ws().of("hello")[0]?.privateSafety?.revision).toBe(0);
  });
});
