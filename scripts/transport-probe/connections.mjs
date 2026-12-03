import assert from "node:assert/strict";
import { ConvexClient } from "convex/browser";
import WebSocket from "ws";

// Each participant gets its own socket on both backends, so the draw reaches
// the sender and other participants through the same path as it would in chat.
export function relayConnection(url, version, { room, seat, resume }, receive) {
  const socket = new WebSocket(`${url.replace("http:", "ws:")}/ws`, { origin: url });
  const ready = Promise.withResolvers();
  const acks = new Map();
  let identity;
  let closing = false;
  let failure;
  const send = (frame) => socket.send(JSON.stringify(frame));
  const fail = (error) => {
    failure ??= error;
    ready.reject(error);
    for (const ack of acks.values()) ack.reject(error);
    acks.clear();
  };

  socket.on("error", fail);
  socket.on("close", (code) => {
    if (!closing) fail(new Error(`Relay socket closed (${code})`));
  });
  socket.once("open", () => send({
    t: "hello", v: version, session: room, nickname: `Ink${seat}`, color: 3,
    ...(resume ? { resume: resume.token } : {}),
  }));
  socket.on("message", (raw) => {
    const at = performance.now();
    const frame = JSON.parse(raw);
    switch (frame.t) {
      case "welcome":
        identity = { token: frame.resume, id: frame.you.id };
        send({ t: "join", room: 0, ...(resume ? { since: resume.since } : {}) });
        break;
      case "joined": ready.resolve(identity); break;
      case "message": receive(frame.msg, at); break;
      case "ack": acks.get(frame.id)?.resolve(frame.seq); acks.delete(frame.id); break;
      case "error":
      case "full": fail(new Error(`Relay ${frame.t}: ${frame.code ?? "room full"}`)); break;
    }
  });
  return {
    ready: ready.promise,
    append(drawing) {
      if (failure) return Promise.reject(failure);
      const ack = Promise.withResolvers();
      acks.set(drawing.id, ack);
      send({ t: "send", ...drawing });
      return ack.promise;
    },
    close() {
      closing = true;
      socket.terminate();
    },
  };
}

export function convexConnection(url, api, { room, resume }, receive) {
  const client = new ConvexClient(url, { webSocketConstructor: WebSocket, logger: false });
  const ready = Promise.withResolvers();
  let since = resume?.since ?? 0;
  let failure;
  const unsubscribe = client.onUpdate(api.rooms.tail, { room }, (drawings) => {
    const at = performance.now();
    try {
      for (const drawing of drawings) {
        if (drawing.seq <= since) continue;
        assert.equal(drawing.seq, since + 1, "Convex tail has a sequence gap");
        since = drawing.seq;
        receive(drawing, at);
      }
      ready.resolve(null);
    } catch (error) {
      failure = error;
      ready.reject(error);
    }
  }, (error) => {
    failure = error;
    ready.reject(error);
  });

  return {
    ready: ready.promise,
    append: (drawing) => failure ? Promise.reject(failure) : client.mutation(api.rooms.append, { room, ...drawing }),
    close() {
      unsubscribe();
      return client.close();
    },
  };
}
