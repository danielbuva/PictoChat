# Optional 3D environments

Open **Graphics → Environments** in the 3D console. Desk places the handheld beside a ruled journal, pencil and mug. Bedroom places it on a checked duvet below a pair of pillows. Both rooms offer Day, Sunset and Night. The scene and lighting are saved on this browser. Minimal is the default and follows the existing page theme. Choose **None** to keep the console in place and orbit underneath it with the floor and ground shadows hidden.

![The same powered DS Lite in daylight, sunset and night on a writing desk and on a checked duvet](media/environments.webp)

The room modules build the geometry and paint a deterministic repeating texture entirely in the browser. The presets reuse the existing scene lights and reflection probe. The lighting changes the probe intensity without recapturing the cube map. Each room replaces the Minimal table and uses the existing console shadow policy. The duvet stays flat beneath the open handheld and its props are outside the normal and book play area.

## Transfer costs

Production manifest sizes count the additional precompressed bytes after the 3D view has loaded. The total for each room includes the picker, shared builder and selected room. The browser reuses the builder when switching rooms. All geometry and texture data is generated locally.

| Newly requested module | Brotli bytes | gzip bytes |
| --- | ---: | ---: |
| Open Environments | 357 | 413 |
| Shared room builder and lighting | 1,815 | 2,052 |
| Desk | 990 | 1,075 |
| Bedroom | 841 | 919 |
| **Total for first Desk selection** | **3,162** | **3,540** |
| **Total for first Bedroom selection** | **3,013** | **3,384** |

Chromium and WebKit requested zero room or picker files during a fresh Minimal launch and when opening Graphics alone. A returning user who saved a room downloads only that room and the shared builder. Its startup skips the Minimal stock poster. The existing on-demand Graphics dialog grew from 1,234 to 1,515 Brotli bytes to expose the disclosure and handle a failed request. The transfer gate has a measured exception for that dialog and separate budgets for both complete rooms.

## Rendering costs

These counts cover the room subtree. The buffer column counts vertex attributes and indices. Texture bytes are RGBA8 including each mip level, before driver allocation overhead. All four cases allocate one texture, zero additional lights and zero shadow maps. Low geometry follows the Model detail setting. The texture anisotropy obeys the active graphics limit.

| Scene | Detail | Meshes / main-pass draw calls | Triangles | Geometry bytes | Texture pixels | Texture bytes |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Desk | High | 4 | 2,036 | 219,432 | 256 × 256 | 349,524 |
| Desk | Low | 4 | 892 | 95,880 | 128 × 128 | 87,380 |
| Bedroom | High | 2 | 8,784 | 456,800 | 256 × 256 | 349,524 |
| Bedroom | Low | 2 | 2,016 | 136,608 | 128 × 128 | 87,380 |

The GPU query timed the entire powered DS Lite scene. Each series uses four warm-up renders and 31 valid GPU timer samples with the same camera at a 1,100 × 760 drawing buffer. These figures were measured on Chromium with ANGLE Metal on an Apple M2 Pro. CPU submission, display scheduling and presentation time are outside the GPU query.

| Scene | High median / p95 ms | Low median / p95 ms |
| --- | ---: | ---: |
| Minimal | 2.66 / 4.78 | 0.67 / 1.23 |
| Desk · Day | 3.20 / 4.86 | 1.06 / 1.94 |
| Bedroom · Day | 3.48 / 4.84 | 1.78 / 1.91 |

## Reproduce

Build and serve the diagnostic production client, then capture the six High lighting combinations and two Low examples. The output directory also receives the buffer counts and GPU samples summary. A browser without the WebGL2 timer extension reports an unsupported timer.

```sh
VITE_SCENE_HOOK=1 npm run build -w client -- --manifest
npx wrangler dev --local --env test --ip 127.0.0.1 --port 9005 --inspector-port 0
# In another terminal
node scripts/environment-views.mjs http://127.0.0.1:9005 /tmp/environment-views
```

Six frozen-clock High views were compared with the preceding hardware correction captures using the cameras in `docs/benchmarks/hardware-cameras.json`. Original DS lower face and left profile, DS Lite lower face, upper face and front edge, and DSi left profile each had zero changed RGB pixels.

Build the release client without the diagnostic hook to run the budget and interaction tests. The browser checks also compare both LCDs’ projected corners in book mode before and after swapping rooms and send a pointer tap through the Bedroom touch surface. Physical iPhone, iPad and Android GPU timing, temperature and touch feel remain unmeasured.

```sh
npm run build -w client -- --manifest
node scripts/check-downloads.mjs
E2E_PORT=9005 E2E_PREBUILT=1 npx playwright test tests/e2e/environments.spec.ts tests/e2e/graphics.spec.ts tests/e2e/orientation.spec.ts --workers=1
```
