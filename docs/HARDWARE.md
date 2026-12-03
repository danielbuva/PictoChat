# Hardware dimensions and lid positions

On the High models at 8639e41, the closed DS Lite and DSi XL meet the project’s ±1.0 mm limit on all three axes. The original DS is 5.27 mm too shallow. Both the DSi’s width and depth exceed the limit. These measurements come from the assembled models in Chromium. Physical hardware checks are pending.

## Closed envelope

Lengths are in millimetres, ordered side-to-side width × front-to-back depth × closed thickness. Each delta is model minus Nintendo’s published dimension.

| Model | Nintendo | High geometry | Signed delta | Result |
| --- | --- | --- | --- | --- |
| Original DS (NTR-001) | 148.7 × 84.7 × 28.9 | 148.70 × 79.43 × 28.08 | 0.00 / −5.27 / −0.82 | Depth outside tolerance |
| DS Lite (USG-001) | 133.0 × 73.9 × 21.5 | 133.03 × 73.82 × 22.05 | +0.03 / −0.08 / +0.55 | Pass |
| DSi (TWL-001) | 137.0 × 74.9 × 18.9 | 138.28 × 76.51 × 18.90 | +1.28 / +1.61 / 0.00 | Width and depth outside tolerance |
| DSi XL (UTL-001) | 161.0 × 91.4 × 21.2 | 161.80 × 91.40 × 21.20 | +0.80 / 0.00 / 0.00 | Pass |

Nintendo lists the dimensions with the lid closed. The project allows one millimetre per axis for the sculpted shell, seated controls and feet. This is a visual-model acceptance limit. Nintendo does not give a manufacturing tolerance or specify caliper contact points in these references. [Nintendo DS and DS Lite comparison](https://www.nintendo.co.jp/ds/spec/index.html), [DSi system specifications](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=56), [DSi XL system specifications](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=59).

## Active display proportions

The project allows ±0.5 mm per active LCD edge. This corresponds to roughly two original DS pixels at 0.24 mm pitch. The table measures the textured plane carrying the 256 × 192 image, excluding its frame, glass and digitizer margin.

| Model | Reference width × height, mm | High upper, mm | High lower, mm | Result |
| --- | --- | --- | --- | --- |
| Original DS | 61.44 × 46.08 | 61.44 × 46.08 | 58.41 × 43.81 | Lower undersized |
| DS Lite | 61.4 × 46.1 | 62.00 × 46.50 | 62.95 × 47.21 | Upper too wide, lower too wide and tall |
| DSi | 66.0 × 49.5 | 66.00 × 49.50 | 66.00 × 49.50 | Both pass |
| DSi XL | 85.25 × 63.94 | 85.25 × 63.94 | 85.25 × 63.94 | Both pass |

For the original DS, multiply the stated pixel counts by the stated pitch. The other manuals specify active width and height directly. The model’s original DS touch plane is shortened at the hinge-side lip and the Lite uses different widths for its two textured planes. Any correction must check the surrounding opening and touch hit area. [Original DS pitch and resolution](https://www.nintendo.co.jp/ds/spec/index.html), [Lite LCD specification](https://www.nintendo.co.jp/ds/support/pdf/dsLitemanual.pdf#page=36), [DSi specification](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=56), [XL specification](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=59).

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
| DS Lite | D-pad left, ABXY and START/SELECT right. Right-side power slider and stylus, front volume slider, two indicators on the right hinge, mic at the hinge. Rear shoulders, DS card and power connector. GBA slot and audio connectors at the front. The model puts its volume slider on the **left side**. | [DS Lite component drawings](https://assets.nintendo.eu/image/upload/v1635390384/NAL/Support/DSLiteInstructionBooklet.pdf#page=4), [Nintendo’s diagram of the volume slider](https://www.nintendo.co.jp/ds/support/pdf/dsLitemanual.pdf#page=13), [Lite body](../client/src/hardware/models/DSLite.tsx), [Lite underside](../client/src/hardware/models/liteUnderside.tsx) |
| DSi | D-pad and power left of the touch panel, ABXY and START/SELECT to the right. Left-side volume/brightness control, right-side SD flap and stylus. Three hinge indicators on the left, camera and mic at the hinge, outer camera on the lid. Rear shoulders, DS card and charging port, front audio connector. | [DSi component drawings](https://assets.nintendo.eu/image/upload/v1635390257/NAL/Support/DSiOperationsManual.pdf#page=5), [body](../client/src/hardware/models/Handheld.tsx), [lower shell](../client/src/hardware/models/dsiUnderside.tsx) |
| DSi XL | The same control, SD, camera and indicator arrangement as DSi, with larger screens and wider button spacing. Rear DS slot and charging port, front audio and no front GBA slot. | [XL component drawings](https://assets.nintendo.eu/image/upload/v1631838757/NAL/Support/DSiXLOperationsManual.pdf#page=6), [XL deck](../client/src/hardware/models/dsiXLDeck.ts), [body](../client/src/hardware/models/Handheld.tsx) |

## Hinge stops and travel

Angles are the included angle between the two inner screen planes, with closed defined as 0°. Nintendo’s hardware designer Yoneyama gives one normal stop around 155° for DSi and explains that XL adds another around 120° for tabletop use. The interview supplies neither an upper travel limit nor an angle for the original DS or Lite. [Nintendo’s hardware-team interview](https://www.nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-Nintendo-DSi-XL/Iwata-Asks-Nintendo-DSi-XL/4-Leaving-the-console-on-the-table-top/4-Leaving-the-console-on-the-table-top-211942.html).

| Model | Physical open stops supported by source | App behavior | Full physical travel |
| --- | --- | --- | --- |
| Original DS | Pending owner measurement | Existing 150° play and 180° fully open display poses | Pending |
| DS Lite | Pending owner measurement | Existing 155° play pose and interaction limit | Pending |
| DSi | About 155° | Drag release settles at 155° when open | Pending |
| DSi XL | About 120° and 155° | Drag release settles at the nearer of the two when open. Opening with the regular lid control selects 155°. | Pending |

A sideways book orientation requests the app’s fully open presentation pose. The 180° interaction limit for the DSi family is an app setting. A mechanical travel limit requires a separate observation. [Angle selection](../client/src/hardware/models/dimensions.ts), [lid drag and spring](../client/src/hardware/Stage.tsx), [release tests](../tests/unit/hardware/lidStops.test.ts).

A desktop Chromium pointer check on the High DSi XL at 170094f dragged the upper panel in Inspect mode. A release from 119.54° settled at 120.00°. Dragging back and releasing at 154.63° settled at 155.00°. The run read the final rotation of the assembled lid with reduced motion enabled. It verifies the browser input path and resting poses. Spring timing and hinge feel still need separate comparison.

For each available console, record the model code and hinge condition. Lay the base level, view the hinge end-on, and measure the included angle between straight edges parallel to the inner panels. Record every stable position reached on gentle opening and closing and the end of free travel separately. Repeat three times and record readings, tool resolution and spread. Stop at mechanical resistance. Record the numbers in the owner checklist. Reference photographs stay outside the repository. [Owner actions](OWNER_ACTIONS.md#physical-hardware).
