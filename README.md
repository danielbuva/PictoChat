# PictoChat — browser fan recreation

An interactive 3D dual-screen handheld in the browser, with a faithful recreation of its picture-chat app and real-time multiplayer.

> Unofficial, independently developed fan project. Not affiliated with, endorsed by, or connected to Nintendo. "Nintendo DS" and "PictoChat" are trademarks of their owner and are used descriptively.

## Develop

```bash
npm install
npm run dev        # server :8787 + client :5173 (proxied /ws)
npm test           # unit tests
npm run test:e2e   # real-browser multiplayer tests (Chromium + WebKit)
```

Open http://localhost:5173 in two browsers with the same `?s=CODE` to chat.

## Layout

| Path | Concern |
| --- | --- |
| `shared/` | Protocol types, validation, message bitmap codec, constants |
| `server/` | Node WebSocket server: sessions → 4 rooms → seats, rate limits, resume |
| `client/src/hardware` | 3D console models and scene (Three.js / React Three Fiber) |
| `client/src/screens` | 256×192 canvas-backed screens and pixel font |
| `client/src/os` | Virtual console: power, sleep, input routing, system apps |
| `client/src/apps/pictochat` | PictoChat: rooms, composer, keyboard, log, networking |
| `client/src/input` | Pointer→screen mapping, keyboard, gamepad |
