# Deferred physical-device checklist

Only scenarios that automation in this repo **cannot** verify. Headless desktop browsers (Chromium, WebKit) cover everything else; their results are not evidence of phone performance. Nothing here has been verified on a physical device yet.

Record results inline: date, device, OS, browser, pass/fail, notes.

## Phones and tablets
- [ ] iPhone (Safari): 3D console renders, close-up play camera readable, drawing in PictoChat feels immediate (no visible lag behind the finger)
- [ ] Android (Chrome): same as above
- [ ] Touch: drawing never rotates the camera; two-finger gestures don't zoom the page
- [ ] Audio: UI sounds play after the first tap (autoplay unlock) and respect the console volume slider and the phone's mute switch
- [ ] Rotation portrait ↔ landscape keeps the console framed and input aligned
- [ ] Backgrounding the browser and returning reconnects PictoChat and resumes the console
- [ ] Battery/thermal: 10 minutes in PictoChat (3D view) — note warmth and battery drop

## Game emulation (once integrated)
- [ ] Sustained full speed on a mid-range phone with the lawful test ROMs (note fps / speed shown by the dev overlay)
- [ ] Same with one of your own games (representative gameplay) — note which kind (2D/3D), not the title
- [ ] Audio stays in sync without crackle for 5 minutes
- [ ] Touch-screen input in a game lands where you touch
- [ ] Physical controller (Bluetooth gamepad) controls the game
- [ ] Save in a game, close the tab, reopen: the save is there
- [ ] Storage: the browser doesn't evict your library after a week (check the storage panel says "persistent")

## Desktop with real GPUs (beyond the dev machine)
- [ ] A Windows laptop with integrated graphics: 3D console at 60 fps, game full speed
- [ ] Firefox (not covered by the automated suite): console, PictoChat, game
