# Hardware dimensions and lid positions

All four assembled High models meet the project’s ±1.0 mm closed-shell tolerance and ±0.5 mm active LCD tolerance. The largest remaining shell difference is the DSi width at +0.85 mm. These are geometry measurements in desktop Chromium. Physical hardware checks are pending.

## Closed envelope

Lengths are in millimetres, ordered side-to-side width × front-to-back depth × closed thickness. Each delta is model minus Nintendo’s published dimension.

| Model | Nintendo | High geometry | Signed delta | Result |
| --- | --- | --- | --- | --- |
| Original DS (NTR-001) | 148.7 × 84.7 × 28.9 | 148.70 × 85.16 × 28.08 | 0.00 / +0.46 / −0.82 | Pass |
| DS Lite (USG-001) | 133.0 × 73.9 × 21.5 | 133.00 × 74.09 × 22.05 | 0.00 / +0.19 / +0.55 | Pass |
| DSi (TWL-001) | 137.0 × 74.9 × 18.9 | 137.85 × 75.58 × 18.90 | +0.85 / +0.68 / 0.00 | Pass |
| DSi XL (UTL-001) | 161.0 × 91.4 × 21.2 | 161.80 × 92.02 × 21.20 | +0.80 / +0.62 / 0.00 | Pass |

Nintendo lists the dimensions with the lid closed. The project allows one millimetre per axis for the sculpted shell, seated controls and feet. This is a visual-model acceptance limit. Nintendo does not give a manufacturing tolerance or specify caliper contact points in these references. [Nintendo DS and DS Lite comparison](https://www.nintendo.co.jp/ds/spec/index.html), [DSi system specifications](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=56), [DSi XL system specifications](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=59).

## Active display proportions

The project allows ±0.5 mm per active LCD edge. This corresponds to roughly two original DS pixels at 0.24 mm pitch. The table measures the textured plane carrying the 256 × 192 image, excluding its frame, glass and digitizer margin.

| Model | Reference width × height, mm | High upper, mm | High lower, mm | Result |
| --- | --- | --- | --- | --- |
| Original DS | 61.44 × 46.08 | 61.44 × 46.08 | 61.44 × 46.08 | Both pass |
| DS Lite | 61.4 × 46.1 | 61.44 × 46.08 | 61.44 × 46.08 | Both pass |
| DSi | 66.0 × 49.5 | 66.00 × 49.50 | 66.00 × 49.50 | Both pass |
| DSi XL | 85.25 × 63.94 | 85.25 × 63.94 | 85.25 × 63.94 | Both pass |

For the original DS, multiply the stated pixel counts by the stated pitch. The other manuals specify active width and height directly. The original and Lite active planes use that pitch at their native 4:3 aspect ratio. [Original DS pitch and resolution](https://www.nintendo.co.jp/ds/spec/index.html), [Lite LCD specification](https://www.nintendo.co.jp/ds/support/pdf/dsLitemanual.pdf#page=36), [DSi specification](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=56), [XL specification](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=59).

## Changes from the previous High geometry

- The original DS measured 79.43 mm deep. The longer case now keeps its existing hinge axis and preserves the front lip profile, LED and microphone inset, corner bumpers and cartridge-slot alignment. The lower LCD grew from 58.41 × 43.81 mm to match the upper LCD. Its molded surround clears the full active area.
- The Lite’s former 62.00 mm upper and 62.95 mm lower LCD widths now match. The lower digitizer surround still extends past the active pixels. The volume switch moved from the left wall to the front edge, left of Slot-2, as depicted in Nintendo’s manual. Its travel remains 6.2 mm.
- The DSi’s rear shoulders and side volume caps set the previous 76.51 mm depth and 138.28 mm width. Seating those parts closer to the shell corrects the envelope. The DSi screens retained their published dimensions.

Each row below shows the same camera, crop, lighting, frozen menu clock and Metal renderer before and after the correction. The controls and displays come from this project’s own models and software. For each model, pass its named views and the saved camera file to `scripts/model-views.mjs --gpu --freeze-clock --camera-file docs/benchmarks/hardware-cameras.json`. [Fixed cameras](benchmarks/hardware-cameras.json), [capture script](../scripts/model-views.mjs).

![Paired High renders of the original DS depth and lower LCD, Lite front volume switch and LCDs, and DSi shoulder and volume controls](media/hardware-accuracy.webp)

The desktop Chromium pointer check dragged the Lite knob to both endpoints and read volume 1 at the right and 0 at the left. On both the original and Lite models the input bridge reported the requested logical pixel within 0.001 px at each of (8, 8), (247, 8), (8, 183), (247, 183) and (128, 96). The High mesh Brotli/gzip sizes in bytes were 1,282,771/1,498,155 for original DS, 1,627,786/1,886,039 for Lite, and 418,057/515,294 for DSi. Their preview pairs were 61,624/63,111, 63,529/64,789 and 45,788/46,735 respectively. All stayed within the 5% model budget. [Download baseline](benchmarks/download-baseline.json).

### Startup posters

The stock generator captured the corrected High models from the integrated HUD in Chromium/Metal and desktop WebKit at 1100 × 760, 1440 × 900 and 390 × 635. Fourteen of the 24 WebP files changed. Four DSi captures and all six XL captures reproduced their prior bytes exactly. All 24 retain their previous HUD insets and fit both the 40 KiB generator cap and their individual download budgets. [Stock capture tool](../scripts/console-posters.mjs), [recorded layouts](../client/src/hardware/consolePosters.json).

| Model | Smallest stock WebP, bytes | Largest stock WebP, bytes | Largest increase over its individual budget baseline |
| --- | ---: | ---: | ---: |
| Original DS | 18,078 | 26,150 | +1.59% |
| DS Lite | 16,310 | 25,098 | +1.66% |
| DSi | 12,592 | 19,296 | +0.19% |
| DSi XL | 15,260 | 22,202 | 0.00% |

A locally saved poster now includes the model-builder source revision in its lookup key. Returning visitors get a fresh frame when those sources change, including updates to part placement that leave the baked mesh bytes identical. [Poster selection](../client/src/hardware/startupPoster.ts), [revision regression test](../tests/unit/hardware/startupPoster.test.ts).

## Reproduce the measurements

With workspace dependencies and Playwright Chromium installed, run the client and the check in separate terminals.

```sh
npm run dev -w client -- --host 127.0.0.1 --port 9005 --strictPort
node scripts/hardware-dimensions.mjs http://127.0.0.1:9005 --check
```

The script opens each High model in a fresh browser context with defaults, waits for the final body, sets the hinge rotation to exactly zero and resolves the scene matrices. It transforms the referenced vertices of visible solid meshes, including instanced parts, into body coordinates. Taking the extrema of those points captures the shoulders, feet and seated hardware. The table, cartridge shelf, accessories outside the body and transparent overlays with depth writes disabled are excluded. The physical screen glass is included. One scene unit is one centimetre. The LCD dimensions come from the transformed edge lengths of the two meshes bound to the running screen canvases. Camera angle and viewport size do not enter either calculation. Comparisons use unrounded values. The check prints every result before exiting with status 1 if a component exceeds tolerance. [Measurement script](../scripts/hardware-dimensions.mjs).

## Layout audit

Directions below assume the open system faces the player. Nintendo’s component drawings establish which face or side a part occupies. They provide no dimensioned button centres, port profiles or LED spacing, so sub-millimetre placement remains unverified.

| Model | Layout compared in the builders and component drawings | Evidence |
| --- | --- | --- |
| Original DS | D-pad and power on the left, ABXY and START/SELECT on the right. Charge and power windows on the front part of the deck. Front volume, GBA slot and audio connectors. Rear shoulders, card slot, stylus holder and charge connector. | [Nintendo DS component drawings](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_19/NDS_Manual_UK_DE_FR.pdf#page=4), [deck](../client/src/hardware/models/originalDSDeck.ts), [shell and controls](../client/src/hardware/models/Handheld.tsx), [underside](../client/src/hardware/models/originalDSUnderside.tsx) |
| DS Lite | D-pad left, ABXY and START/SELECT right. Right-side power slider and stylus, front volume slider, two indicators on the right hinge, mic at the hinge. Rear shoulders, DS card and power connector. GBA slot and audio connectors at the front. The slider increases volume when dragged to the player’s right. | [DS Lite component drawings](https://assets.nintendo.eu/image/upload/v1635390384/NAL/Support/DSLiteInstructionBooklet.pdf#page=4), [Nintendo’s diagram of the volume slider](https://www.nintendo.co.jp/ds/support/pdf/dsLitemanual.pdf#page=13), [Lite body](../client/src/hardware/models/DSLite.tsx), [Lite underside](../client/src/hardware/models/liteUnderside.tsx) |
| DSi | D-pad and power left of the touch panel, ABXY and START/SELECT to the right. Left-side volume/brightness control, right-side SD flap and stylus. Three hinge indicators on the left, camera and mic at the hinge, outer camera on the lid. Rear shoulders, DS card and charging port, front audio connector. | [DSi component drawings](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=5), [body](../client/src/hardware/models/Handheld.tsx), [lower shell](../client/src/hardware/models/dsiUnderside.tsx) |
| DSi XL | The same control, SD, camera and indicator arrangement as DSi, with larger screens and wider button spacing. Rear DS slot and charging port, front audio and no front GBA slot. | [XL component drawings](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=6), [XL deck](../client/src/hardware/models/dsiXLDeck.ts), [body](../client/src/hardware/models/Handheld.tsx) |

## Original DS stylus

Nintendo specifies an NTR-004 stylus approximately 75.0 mm long and 4.0 mm in diameter. Its manual shows the right-hand rear holder beside Slot-1, the short writing tip and the flat-sided grip. The model uses the existing finger recess and extends the narrow chamber behind it. Drag the grip toward the rear in Inspect mode or choose **Remove stylus** in Accessories. [Nintendo specifications](https://www.nintendo.co.jp/ds/spec/index.html), [Nintendo’s component drawing](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_19/NDS_Manual_UK_DE_FR.pdf#page=4).

The High and Preview models measure 75.0 mm from grip to tip with a 4.0 mm maximum diameter. The model travels 76.0 mm so the writing tip clears the opening by 1.0 mm. A mesh test traces the full stored profile through the actual tray. The grip flats, tip taper, insertion clearance and release feel still need measurements on a physical NTR-001 with an NTR-004. [Geometry checks](../tests/unit/hardware/originalStylus.test.ts), [pointer and keyboard checks](../tests/e2e/stylus-accessibility.spec.ts).

In Chromium with Metal and in desktop WebKit, 15 of 19 fixed High views matched the earlier model pixel for pixel. The underside and three rear views show the newly seated grip, chamber and their shading. The detail below shows the previous empty holder on the left and the seated grip on the right.

![Original DS rear holder before and after adding the stored pen](media/original-stylus-holder.webp)

![Original DS stylus fully withdrawn from the rear of the closed Platinum Silver console](media/original-stylus.webp)

## DS Lite stylus

Nintendo lists the USG-004 at approximately 87.5 mm long and 4.9 mm in diameter. The model’s cap sits flush with the right sidewall. The pen travels 88.5 mm to the player’s right and leaves a 1.0 mm gap between the tip and holder. Drag the grip in Inspect mode or use **Remove stylus** and **Return stylus** in Accessories. [Nintendo specifications](https://www.nintendo.co.jp/ds/spec/index.html), [DS Lite components and stylus](https://assets.nintendo.eu/image/upload/v1635390384/NAL/Support/DSLiteInstructionBooklet.pdf#page=4).

The baked High and Low meshes both measure 87.50 mm from cap to tip. The diameters of the smallest coaxial cylinders enclosing their grips are 4.90 mm and 4.92 mm respectively. A full-length cylinder of that diameter clears the shell and sleeve by at least 0.16 mm radially in High and 0.14 mm in Low. These are model measurements. The cross-section, pocket depth, taper and release feel still need comparison with a physical USG-004. [Geometry checks](../tests/unit/hardware/liteStylus.test.ts).

The previous stop left 36.5 mm of the High pen inside the case. The paired High renders show the seated and fully withdrawn positions at the same cameras before and after correction. Nine of twelve fixed seated views matched pixel for pixel in each of Chromium/Metal and desktop WebKit. Differences in the other three views fell within the right-side grip and holder. Both browsers covered keyboard removal, a detail change with the pen withdrawn, and pointer dragging to the midpoint, full removal and return. [Browser checks](../tests/e2e/stylus-accessibility.spec.ts).

![DS Lite grip seated above and withdrawn below, before correction on the left and after correction on the right](media/lite-stylus.webp)

## DSi stylus

Nintendo lists the TWL-004 stylus at approximately 92 mm and shows its holder on the player's right. The seated model uses the original pull tab, exposed shaft and shell finger recess. Dragging the tab along the right-hand axis or choosing **Remove stylus** in Accessories withdraws the same part. Returning it covers the shaft again. [Nintendo DSi specifications](https://www.nintendo.co.jp/ds/series/dsi/spec/index.html), [Nintendo DSi main unit diagram](https://en-americas-support.nintendo.com/app/answers/detail/a_id/6796/~/nintendo-dsi-main-unit-diagram).

The generated Preview and High meshes each measure 92.0 mm from cap to tip. The app moves the stylus 92.8 mm, leaving the tip 1.2 mm clear of the outer sidewall. The shaft profile, tip taper, clearance and release feel need comparison with a physical TWL-004. [Mesh measurements](../tests/unit/hardware/dsiStylus.test.ts), [pointer and keyboard checks](../tests/e2e/stylus-accessibility.spec.ts).

The seated DSi matched the earlier High render pixel for pixel in front, rear, right and underside views on Chromium with Metal and desktop WebKit. The images below show the same white console from below before and after keyboard removal.

![White Nintendo DSi underside with the stylus seated above and fully withdrawn below](media/dsi-stylus.webp)

## DSi XL stylus

The UTL-004 that fits inside the DSi XL measures approximately 96.0 mm. Nintendo also supplied a separate 129.3 mm pen. In the model, the original underside grip pulls out from the right side. Drag it in Inspect mode or use **Remove stylus** and **Return stylus** in Accessories. [Nintendo DSi XL specifications](https://www.nintendo.co.jp/ds/dsiLL/spec.html), [Nintendo’s two XL styluses](https://www.nintendo.co.jp/ds/dsiLL/touchpen.html).

The High and Preview meshes each measure 96.0 mm from grip to tip. Full travel is 97.2 mm, leaving 1.2 mm between the tip and the shell. The taper, cross-section and release feel still need a physical comparison. All 19 fixed High views of the seated XL matched the previous model pixel for pixel in Chromium with Metal and desktop WebKit. Both engines covered dragging halfway, withdrawing, returning and changing graphics detail after keyboard removal. [Mesh measurements](../tests/unit/hardware/xlStylus.test.ts), [browser checks](../tests/e2e/stylus-accessibility.spec.ts).

![The writing tip just outside the right-side holder of the Natural White DSi XL](media/xl-stylus.webp)

## Hinge stops and travel

Angles are the included angle between the two inner screen planes, with closed defined as 0°. Nintendo’s hardware designer Yoneyama gives one normal stop around 155° for DSi and explains that XL adds another around 120° for tabletop use. The interview supplies neither an upper travel limit nor an angle for the original DS or Lite. [Nintendo’s hardware-team interview](https://www.nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-Nintendo-DSi-XL/Iwata-Asks-Nintendo-DSi-XL/4-Leaving-the-console-on-the-table-top/4-Leaving-the-console-on-the-table-top-211942.html).

| Model | Physical open stops supported by source | App behavior | Full physical travel |
| --- | --- | --- | --- |
| Original DS | Pending owner measurement | Existing 150° play and 180° fully open display poses | Pending |
| DS Lite | Pending owner measurement | Existing 155° play pose and interaction limit | Pending |
| DSi | About 155° | Drag release settles at 155° when open | Pending |
| DSi XL | About 120° and 155° | Drag release settles at the nearer of the two when open. Opening with the regular lid control selects 155°. | Pending |

A December 2004 launch-day hands-on of a Japanese original DS observed an intermediate click and a second click that held near 180° at full opening. The intermediate angle and measurement tolerance remain unknown. Nintendo publishes closed dimensions for both NTR-001 and USG-001. The original DS and Lite still need the physical measurements below. [Original DS hands-on](https://game.watch.impress.co.jp/docs/20041202/ndsr.htm), [Nintendo’s model specifications](https://www.nintendo.co.jp/ds/spec/index.html)

The original DS manual describes closing and reopening the lid for sleep and wake. The DS Lite booklet discusses keeping fingers clear of the hinge. Open-stop measurements for both model codes remain pending. [Original DS manual](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_19/NDS_Manual_UK_DE_FR.pdf#page=4), [DS Lite booklet](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/DSLite_english#page=4)

A sideways book orientation requests the app’s fully open presentation pose. The 180° interaction limit for the DSi family is an app setting. A mechanical travel limit requires a separate observation. [Angle selection](../client/src/hardware/models/dimensions.ts), [lid drag and spring](../client/src/hardware/Stage.tsx), [release tests](../tests/unit/hardware/lidStops.test.ts).

A desktop Chromium pointer check on the High DSi XL at 170094f dragged the upper panel in Inspect mode. A release from 119.54° settled at 120.00°. Dragging back and releasing at 154.63° settled at 155.00°. The run read the final rotation of the assembled lid with reduced motion enabled. It verifies the browser input path and resting poses. Spring timing and hinge feel still need separate comparison.

For each available console, record the model code and hinge condition. Lay the base level, view the hinge end-on, and measure the included angle between straight edges parallel to the inner panels. Record every stable position reached on gentle opening and closing and the end of free travel separately. Repeat three times and record readings, tool resolution and spread. Stop at mechanical resistance. Record the numbers in the owner checklist. Reference photographs stay outside the repository. [Owner actions](OWNER_ACTIONS.md#physical-hardware).

## Original DS display light and DS Lite brightness

The lower-left sun icon in the original DS (NTR-001) home menu toggles **Display Light ON/OFF**. The DS Lite (USG-001) calls the same control **Display Brightness** and cycles through four levels. Flat View provides a **Display light** checkbox for the original and a brightness slider for the Lite. [Original DS manual, section 8, printed p. 16, item 7](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_19/NDS_Manual_UK_DE_FR.pdf#page=8) · [DS Lite manual, section 8, printed p. 16, item 7](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_lite/NDSLite_Manual_UK_DE_FR.pdf#page=8) · [Nintendo Support, step 4](https://en-americas-support.nintendo.com/app/answers/detail/a_id/7464)

Nintendo specifies transflective LCDs for the original DS. In the simulation, the awake console uses full intensity with its lamp on and 0.42 with the lamp off to keep the content visible under ambient light. The unlit appearance awaits physical comparison. Older profiles and backups start with the original lamp on. Toggling it saves an independent choice and preserves the selected Lite or DSi brightness. [Nintendo display specifications](https://www.nintendo.co.jp/ds/spec/index.html)

Chromium and desktop WebKit exercised the menu icon by tapping the 3D
LCD and pressing the virtual A control with the keyboard. Both rendered
LCD materials followed the setting while the console stayed awake.
Separate Flat tests covered the checkbox, reload and switching models.
[3D browser measurements](benchmarks/original-display-light-124ae0a.json) · [Flat regression](../tests/e2e/flat-accessibility.spec.ts)

## DSi and DSi XL rocker

With the console awake, hold SELECT and press the left-side volume rocker. Plus raises brightness and minus lowers it. Pressing the rocker on its own adjusts volume. The five brightness steps stop at either end. The Flat View **System controls** slider and firmware **Settings → Brightness** page expose the same steps. The power and active wireless indicators follow the display setting. [Nintendo Support](https://en-americas-support.nintendo.com/app/answers/detail/a_id/3816/p/50) · [DSi manual, printed p. 15](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/DSi_English#page=9) · [DSi XL manual, printed pp. 6 and 15](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/UTL_ops_eng#page=9)

The DSi models use an app-rendered intensity of 0.25 for their additional dim step. Their other four levels share the DS Lite settings of 0.42, 0.60, 0.80 and 1.00. Physical luminance and rocker repeat timing remain unmeasured. [Physical rocker regression](../tests/e2e/hardware-feedback.spec.ts) · [Flat keyboard controls](../tests/e2e/flat-accessibility.spec.ts)

On a touch screen, use Inspect to expose both controls, hold Select with one
finger and press the rocker with a second. The second contact must hit an
exposed rocker cap. The camera still handles a second contact on the LCD
or elsewhere. A desktop Chromium simulation exercised the chord at 390 × 844
and 844 × 390 with trusted touch input. It checked both release orders, a
third contact and a return after window blur. A portrait run at the existing
zoom-out limit exposed both controls by viewing the left side from above. [Touch regression](../tests/e2e/hardware-feedback.spec.ts) · [Phone checks](DEVICE_CHECKLIST.md)

## Mechanical sounds and vibration

The 3D console synthesizes brief filtered-noise and sine transients through the existing volume control. The original DS and XL have a lower shell resonance than the Lite and DSi. These are original acoustic design choices. No recording or physical measurement was used to tune them.

| Direct interaction | Cue timing | Requested vibration |
| --- | --- | ---: |
| Face, shoulder or D-pad button | Initial depression. Rolling a held D-pad into another direction stays quiet. | 6 ms |
| Power switch or face power/reset button | The accepted power or reset action | 9 ms |
| Hinge | The spring reaches its stop after a direct lid drag or a tap on the closed shell | 12 ms |
| Game card | The insertion animation seats the card. Restoring an inserted game on reload stays quiet. | 10 ms |
| Original DS, DS Lite, DSi and DSi XL stylus | The moving stylus reaches its withdrawn or stored position | 5 ms |

**Games → Controls → Hardware sounds and vibration** saves the choice on this browser. A reduced-motion preference suppresses vibration. Muting the volume silences the sound. Unsupported or denied vibration leaves the hardware controls usable. The existing PictureChat sound set and game audio path retain their own behavior.

On the production Chromium and WebKit clients, a physical button press scheduled one noise transient and requested one vibration. Drag movement, cancellation and reload produced no extra requests. The tests observed the native Web Audio filter and **simulated the vibration API**. Actual pointer presses on the A meshes produced filter centres of 1,909 Hz on the original DS, 2,438 Hz on Lite, 2,300 Hz on DSi and 2,047 Hz on XL. On the DS Lite side controls, a tap activated the power switch after release (4 ms Chromium, 2 ms WebKit) and the stylus arrived in 480–496 ms across both browsers. These measurements describe browser event timing. Actuator strength, sound quality and perceived synchrony on a physical handset still require device review.

The initial integration measured 317 additional Brotli bytes in the Flat entry and 644 bytes in the default DS Lite 3D group. The mechanical cue synthesis now loads with the Stage or Controls panel. Sound and vibration use browser APIs and create no asset requests. The High DS Lite front-edge and inner-bottom reference images matched pixel for pixel.

```sh
npm run build -w client -- --manifest
node scripts/check-downloads.mjs
E2E_PORT=9005 E2E_PREBUILT=1 npx playwright test tests/e2e/hardware-feedback.spec.ts tests/e2e/sounds.spec.ts --workers=1
# The side-view pointer probe requires a diagnostic production build served on port 9005.
VITE_SCENE_HOOK=1 npm run build -w client -- --manifest
node scripts/check-hardware-feedback.mjs http://127.0.0.1:9005
```

## Surface audit

| Model | Visible issue | Fix |
| --- | --- | --- |
| DualScreen | The rear trigger thinned at the corner and exposed the lower housing during travel. | A closed cap follows the sloped silver parting line. The lower tray turns inward behind the cap, with a matte lining between its upper and lower returns. |
| DualScreen Lite | The pressed cap opened a bright seam along the rear band and underside. | A round-ended solid cap turns on an inboard pivot. A dark liner backs the joint above and below the travel path. |
| DualScreen Camera | The short rear cap sat over the same surface as the case wall. | The lower case steps forward behind the button. The cap has clearance inside a shallow, backed recess. |
| DualScreen Camera XL | The cap and sidewall shared a plane and relied on polygon offset. The audio socket relied on a back-face material. | The rounded cap and sidewall have separate edges, with clearance in the lower pan. The audio socket has inward-facing walls, an open mouth and a closed floor using front-face rendering. |
| Camera and Camera XL | Overlapping surrounds left small steps along the cartridge mouth. | A shallow socket insert matches the cartridge opening, with inward-facing walls and a dark floor. |
| Camera and Camera XL | The lower sidewall included a top face under the deck. | The deck closes the top of the lower sidewall. The buried cap is omitted and the perimeter still casts shadows. |
| All four | The shoulder legends were missing. | Small original L and R reliefs are part of the button mesh, so they move with the caps and use the same finish. |

The shape review used the supplied DualScreen close-up and rear photos of the physical Lite, Camera and Camera XL. The solid caps follow each version’s corner shape and use the original placement of the underside-facing letters. Cap clearances and pivot travel are model estimates. [Lite rear controls](https://retrorevolution.shop/products/repair-service-for-ds-lite-broken-buttons-abxy-dpad-l-r), [Camera rear controls](https://www.pawnamerica.com/Product/Nintendo_TWL_001_Dual_Screen_Handheld_Video_Game_System_DSi_1696_23222051696), [Camera XL shoulder assembly](https://www.ifixit.com/Guide/Nintendo%2BDSi%2BXL%2BRight%2BShoulder%2BButton%2BReplacement/3244).

The orbit checks cover open and closed lids, both book orientations, pressed shoulder and face buttons, the cartridge mouth, stylus opening, ports and underside. The stylus travel tests also check the chambers with the pen withdrawn. The two-sided stylus pointer hint remains an intentional overlay. Closure and winding of the shoulder solids are checked by their triangle edges, including around the molded letters. [Surface tests](../tests/unit/hardware/shoulders.test.ts), [stylus travel tests](../tests/e2e/stylus-accessibility.spec.ts).
