# Performance benchmarks

From the repository root, with the existing dependencies and Playwright Chromium installed:

```sh
node scripts/bench/run.mjs
```

The script builds production, serves a private copy of the client bundle from the built Node server on loopback port 8920, and shuts down the server at the end. It prints JSON followed by a Markdown table. Allow about two to three minutes. The script raises the server's per-IP connection limit because all 200 clients share loopback.

## Method

- **Initial load.** Each viewport starts in a fresh browser context. Navigation and Resource Timing provide the transfer sizes through the load event, including Chromium's estimated response-header overhead. The first-frame probe reads back the Three.js canvas inside the animation frame where pixels first differ from the clear colour. This includes readback time.
- **3D play view.** The benchmark powers on to the console menu, waits one second, and samples five seconds of animation-frame intervals. The mobile profile emulates a 390 × 844 CSS viewport at device scale factor 3 on the same Mac. Draw calls are unavailable through the production canvas and test hook.
- **Flat-view latency.** Ink timing starts at the browser's pointer event timestamp and ends when animation-frame polling sees the target pixel change on the logical bottom canvas. Message timing starts at `getNet().send()` and ends at the receiver's message callback in a second browser context. The 50 sends are spaced at least 1.7 seconds apart, within the six-per-10-second limit.
- **Server load.** Before Chromium starts, a fresh server handles 200 raw WebSockets across 13 sessions and 52 rooms. Each client sends a one-pixel message once per 10 seconds for 30 seconds. The script staggers the sends and measures the time until the last expected room delivery, including sender echo. It samples server RSS and CPU once per second. CPU is expressed as a percentage of one logical core.

## Results

Measured on 2026-12-01 on an Apple M2 Pro Mac (12 logical CPUs, 16 GiB RAM, macOS 26.6.2 arm64) with Node v26.11.0 and Playwright 1.65.1's headless Chromium 159.0.8154.6. ANGLE reported Vulkan SwiftShader for software and the Apple M2 Pro Metal renderer for hardware. All four runs served the same `index-Czttujf4.js` bundle.

Each initial page transferred **1,301,964 bytes** (942 HTML, 1,298,032 JavaScript, 2,990 CSS, 0 other). The canvas backing sizes were 1280 × 800 and 780 × 1688. The app capped rendering DPR at 2 in the emulated mobile viewport.

| Backend | CSS viewport | DCL (ms) | Load (ms) | First 3D frame (ms) | Mean frame (ms) | p95 frame (ms) | Frames |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SwiftShader | 1280 × 800 | 657.7 | 658.5 | 6453.6 | 223.32 | 433.30 | 25 |
| SwiftShader | 390 × 844 (emulated) | 98.0 | 98.0 | 5279.0 | 389.98 | 849.90 | 15 |
| Metal | 1280 × 800 | 72.0 | 72.2 | 2393.7 | 16.67 | 16.80 | 301 |
| Metal | 390 × 844 (emulated) | 71.3 | 71.3 | 329.1 | 16.67 | 16.70 | 301 |

| Latency | Samples | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Pointer move to ink (flat view) | 60 | 47.25 | 100.20 |
| Browser message (loopback) | 50 | 0.50 | 1.60 |
| Complete server fanout (loopback) | 600 | 0.41 | 2.07 |

The server processed **600 sends and 2,328 deliveries** in 30.00 s. RSS was **21.82 MiB idle**, **31.65 MiB mean loaded**, and **34.79 MiB p95 loaded**. CPU averaged **0.56% of one core** and peaked at **1.06%** over one sampling interval.

| Bitmap fixture | Dimensions | RLE bytes | Base64 bytes | Send JSON bytes |
| --- | --- | ---: | ---: | ---: |
| Empty one-liner | 228 × 16 | 30 | 40 | 109 |
| Zigzag scribble | 228 × 64 | 768 | 1,024 | 1,093 |
| Dense two-colour checkerboard | 228 × 80 | 36,322 | 48,432 | 48,501 |
| Typed `Hello PictoChat!` | 228 × 16 | 568 | 760 | 829 |

JavaScript made up 99.7% of the initial transfer. Metal held roughly 60 fps at both sizes. SwiftShader struggled at both sizes and yielded only 15 frames in the mobile sample, so its p95 is sensitive to individual stalls. Ink had a wider tail than loopback delivery. The network and server figures describe this local workload with small messages and 3–4 clients per room.

## Optimisation priorities

1. Enable Brotli or gzip at the serving layer. Audit the production chunk for large Three.js and Drei imports, and lazy-load the 3D scene. Moving the system subscription out of `Stage.tsx` and deferring screen texture construction would let flat view avoid importing the renderer at startup.
2. Benchmark a lower render DPR and cheaper shadows for software rendering. Profile screen uploads while drawing and test updating only the screen whose pixels changed.
3. Compare RLE with a packed 4-bit palette representation for high-entropy drawings. The two-colour checkerboard exercises short runs, which inflate both the RLE and Base64 sizes.
