# Physical-device checklist

Complete the iPhone Safari and Android Chrome checks on the trusted v1 preview before merging. Physical reference measurements and tests that require separate hardware can follow after v1.

Record the date, device, OS, browser, connection and pass or fail. All physical results remain pending.

## Stylus reference hardware

- [ ] On an original NTR-001 with an NTR-004, measure the cap-to-tip length, shaft diameter, grip flats and seated cap position. Compare the rear extraction direction, visible writing-tip clearance and release feel against the model. Record the device revision and measurement method.
- [ ] On a DS Lite USG-001 with a USG-004, measure the shaft and grip profile, seated cap position and finger recess depth. Compare right-side extraction, full release and tip clearance with the virtual holder. [DS Lite reference](HARDWARE.md#ds-lite-stylus).
- [ ] On a DSi with a TWL-004 and a DSi XL with a UTL-004, record the shaft diameter, grip cross-section, tip taper and seated cap position. Compare the extraction direction, writing-tip clearance and release feel against the model. [DSi reference](HARDWARE.md#dsi-stylus) · [DSi XL reference](HARDWARE.md#dsi-xl-stylus).

## Phones and tablets

### Before approving the v1 preview

Run this checklist on real iPhone Safari and Android Chrome. Send the revision, device, OS and browser with an explicit approve or hold decision. Use a temporary invitation and the repository’s lawful homebrew fixture.

- [ ] Open the preview as a fresh visitor. Complete setup and enter a private room without an account. Record the time from opening the page to the first echoed drawing.
- [ ] On separate networks, send and receive drawings in both directions. Background one browser, return, and verify that missed drawings resume in order. Rotate each phone and repeat a stroke at the edge of the lower screen.
- [ ] Open Console setup, Chat controls and the Flat controls in portrait and landscape. Check that every visible control can be reached and that the keyboard leaves the send or save action usable.
- [ ] Launch the homebrew, create an in-game save, switch offline, close and reopen the app. Check that the console loads and the same game and save reopen.
- [ ] On the fresh iPhone Safari tab, check that the Add to Home Screen tip appears once. Dismiss it, reload and confirm it stays dismissed. Add the site from Safari, open it standalone and check that the tip stays hidden. When permanent storage is unconfirmed, use the Games reminder to reach Device data and save a backup to Files or Downloads.
- [ ] Save a chat drawing to Scrapbook. Share its PNG where file sharing is supported and download a PNG on each phone. Check that the image opens and that cancelling the share leaves the original drawing available.
- [ ] Copy or download a local feedback report while offline. Open Privacy and Terms while online and check that they describe the private preview.

### Extended device checks

The checks below give additional device coverage. Record failures that affect the v1 journey before approving the preview.


- [ ] In Accessories → Design shell, use the native colour picker and drag two stickers to overlap near a rounded lid edge. Check layer order, rotation and scale on the closed 3D lid. Repeat on iPhone Safari and Android Chrome in portrait and landscape.

- [ ] On iPhone Safari and Android Chrome, switch between Minimal, Desk and Bedroom in Graphics. Try Day, Sunset and Night, rotate into both book orientations and verify taps land on the lower screen. Record device, graphics preset and scene frame pacing.
- [ ] On a disposable preview profile with a lawful test ROM, prepare and save a Device data backup to Files or Downloads. Restore it in a separate browser profile, verify the shell, environment, saved drawing and homebrew save are restored, and check that both operations work offline after opening Device data online. Erase the restored profile through Device data and verify the next launch starts fresh. Use only the disposable profile.

- [ ] In iPhone Safari and Android Chrome, open Accessories → Photograph console with a cartridge playing. Compose with touch, hide controls and save a 1920 × 1080 PNG. Check the blank displays and photo dimensions in Photos or Files. Share to a chosen local app, cancel a second share, then exit and check game input.

- [ ] On physical iPhone Safari and Android Chrome, compare Auto, High, Medium and Low in the same room, cartridge and orientation. Record device, GPU if known, OS, thermal state, first model time, drawing frame pacing and battery use. Check that changing detail during a stroke keeps the room and that antialiasing changes after leaving and reopening 3D view.
- [ ] Fresh 3D visit on iPhone Safari and Android Chrome over Wi-Fi and cellular. Record whether a stock poster appears, the visible wait for the live console, and any jump when it appears.
- [ ] Return at the same viewport and appearance after a powered-off loading frame. Check that the saved frame appears and aligns with the live console. Rotate the phone and change the shell or theme to check that an out-of-date image is skipped.
- [ ] Repeat with Low Power Mode, a warm device, and private browsing. Note poster storage, visible pauses, and any browser memory reloads.
- [ ] Switch from DS Lite to original DS for the first time over Wi-Fi and cellular. Record the wait for the first visible change and for final detail. Try the same switch again with both models already displayed in the tab.
- [ ] While a switch is loading, draw or tap on the visible console. Select two other models quickly and check that the last selection stays on screen. In PictureChat, check that your room and drawing survive the lightweight-to-final swap.
- [ ] Switch DSi → DS Lite → DSi while on the home menu and while viewing Settings or the boot notice. Check the displayed model, matching screen style and preserved selection or draft.
- [ ] On an original DS, switch the display light off and on from the menu. Compare the unlit LCDs with the simulation under ordinary room light, then check the Flat View **Display light** checkbox.
- [ ] On DSi and DSi XL in 3D, hold Select with one finger and tap each end of the volume rocker with another. Check all five brightness levels, the power and active wireless indicators, and that the draft and volume survive the chord. Release Select and check that the rocker adjusts volume. Verify the five-level slider in Flat View.
- [ ] Return from background or rotate during startup. Check that the poster aligns or disappears, the final view becomes interactive, and the browser keeps its WebGL context.
- [ ] iPhone (Safari): 3D console renders, close-up play camera readable, drawing in PictureChat feels immediate (no visible lag behind the finger)
- [ ] Android (Chrome): same as above
- [ ] Touch: drawing never rotates the camera; two-finger gestures don't zoom the page
- [ ] Audio: UI sounds play after the first tap (autoplay unlock) and respect the console volume slider and the phone's mute switch. On each phone, try the 3D face buttons, power control, lid stop, stylus and DS card. Record sound timing, whether the browser exposes vibration, and whether the hardware feedback preference and the system's reduced-motion setting suppress vibration.
- [ ] With PictureChat open, enable the device's reduced-motion setting, return without reloading and receive a new drawing. Check that the drawing appears without sliding. In Inspect, move the lid and orbit the console. Check that the lid and camera follow the gesture while the console stays on the table. Fit a charm and wrist strap and confirm they stay still and attached. Disable reduced motion and confirm that chat, the decorative table reaction and accessory movement resume.
- [ ] Rotation portrait ↔ landscape keeps the console framed and input aligned
- [ ] With Safari or Chrome bars visible in landscape, open Games → Controls and scroll the bindings. Check that the heading, Back button and current rebind prompt or result stay visible. Cancel a rebind, tap Back and check that focus returns to Controls. In 3D, pull and return the stylus on all four models by touch and through Accessories.
- [ ] Backgrounding the browser and returning reconnects PictureChat and resumes the console
- [ ] iPhone Safari: on a slow connection, enter PictureChat and tap a room once before it finishes connecting. Verify that the room opens as soon as the connection is ready. Repeat and leave the room picker before it connects. Verify that the room stays closed.
- [ ] iPhone Safari: switch from Wi-Fi to cellular while PictureChat is connecting. Check that the connection recovers and the most recent room choice opens. Repeat after returning from the background.
- [ ] iPhone Safari: draw a continuous stroke in both 3D and flat views, including a fast stroke that crosses the screen edge. Verify that the browser neither pans nor zooms, and that the next stroke starts at the intended point.
- [ ] With People open in a test room in landscape, scroll the roster by touch and check that the first and last guest actions are reachable. Draw on an exposed part of the lower display and confirm the roster stays open.
- [ ] Battery/thermal: 10 minutes in PictureChat (3D view) — note warmth and battery drop
- [ ] Install from Safari's Add to Home Screen on iPhone and Chrome's install menu on Android. Record the original app icon, standalone launch, and safe-area layout.
- [ ] On each installed app, open a 3D model and import one of the repository's lawful test ROMs while online. Launch it, turn on airplane mode, close the app completely, and reopen it. Check that the same model and cartridge are available, the fixture plays, and a new save is still there after another reopen.
- [ ] Open two windows on one release while a preview deploy publishes another. Verify the update notice, then close every DualScreen Space tab and installed app window, reopen to the new release, and check that local personalization and saves survive.

## Game emulation (once integrated)
- [ ] Sustained full speed on a mid-range phone with the lawful test ROMs (note fps / speed shown by the dev overlay)
- [ ] Same with one of your own games (representative gameplay) — note which kind (2D/3D), not the title
- [ ] Audio stays in sync without crackle for 5 minutes
- [ ] Touch-screen input in a game lands where you touch
- [ ] A physical Bluetooth controller powers on the console, browses the 3D HUD and Flat system dialog, and returns to the game with every held action released. Remap the right stick click to a DS button and check the announced spare button and right-stick hold.
- [ ] Save in a game, close the tab, reopen: the save is there
- [ ] Storage: the browser doesn't evict your library after a week (check the storage panel says "persistent")

## Desktop with real GPUs (beyond the dev machine)
- [ ] A Windows laptop with integrated graphics: 3D console at 60 fps, game full speed
- [ ] Stock Firefox and Edge on a real desktop GPU: render all four consoles, rejoin a private room after a network drop, and run the homebrew fixture. Headless Playwright Firefox checks have exercised Low graphics, homebrew saves, private mute, first opening of People after a disconnect, offline updates, and local device backup, keyboard restore and erasure.
- [ ] With VoiceOver, TalkBack, or NVDA, navigate by landmark to the named console in both views. With a screen reader or switch control, navigate the Flat View pad and system dialog, adjust volume and brightness, and return focus to the console after closing the dialog.
