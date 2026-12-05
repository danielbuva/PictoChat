import { afterEach, expect, test, vi } from "vitest";
import { usePublicRoom } from "../../client/src/publicRooms/usePublicRoom";

const hooks: unknown[] = [];
let index = 0;
vi.mock("react", () => ({
  useCallback: (callback: unknown) => callback,
  useEffect: () => {},
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
  useRef: (current: unknown) => hooks[index++] ??= { current },
  useState: (initial: unknown) => {
    const i = index++;
    if (!(i in hooks)) hooks[i] = initial;
    return [hooks[i], (value: unknown) => { hooks[i] = value; }];
  },
}));

function render() {
  index = 0;
  return usePublicRoom();
}

afterEach(() => {
  hooks.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("sends a public-room request without crypto.randomUUID on LAN HTTP", () => {
  vi.useFakeTimers();
  const socket = Object.assign(new EventTarget(), { readyState: 1, send: vi.fn() });
  vi.stubGlobal("WebSocket", Object.assign(vi.fn(function () { return socket; }), { OPEN: 1 }));
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("location", new URL("http://192.168.1.20"));
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });

  const room = "public:lobby";
  render().join(room, "Guest", 1, "test-token");
  socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({
    t: "welcome", room, member: { guestId: "guest000", nickname: "Guest", color: 0 },
    credential: "a".repeat(64), preferences: [],
  }) }));
  const request = { t: "preference", targetGuestId: "guest001", muted: true, blocked: false } as const;
  render().request(request);

  expect(socket.send).toHaveBeenCalledOnce();
  expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({
    ...request, id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  });
});
