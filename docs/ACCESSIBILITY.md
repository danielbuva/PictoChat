# Flat View accessibility verification

On 2026-12-03, the production build was checked with axe-core 4.11.0 in Playwright Chromium and WebKit on macOS. The Flat View matrix used light and dark themes at 1280 × 800 and 320 × 568 CSS pixels with reduced motion enabled. The narrow viewport used simulated touch. The checks covered the surrounding web interface, including the named LCD elements and native controls.

## Automated results

Each engine ran seven Flat View states in every theme and viewport combination. They included the powered-off shell, System controls, Games with one lawful homebrew card and its More menu open, keyboard and controller mappings, private invitations with a QR code, the incoming invitation dialog, and Feedback with its diagnostic preview open. Feedback preparation used a local fixture and submitted nothing. Two additional desktop dark scans per engine covered the expanded Graphics dialog and the photography controls on the product’s Low preset. This yielded 60 scans. [Audit runner](../scripts/audit-accessibility.mjs)

| Finding | Before | After |
| --- | --- | --- |
| Light secondary text in the session strip, footer and Feedback launcher | 3.71:1 against the page background, flagged in 12 scans | 4.64:1 with a slightly darker light-theme text colour |
| Feedback diagnostic preview | The scrollable region was outside the keyboard tab order, flagged in 8 scans | A named region receives focus, shows an outline, and scrolls with Page Down in both engines |

The original 60-scan matrix returned zero automated violations for the selected WCAG A and AA tags. Axe requested further review for `bypass` in 16 scans and `color-contrast` in 46 scans. The scripts only report on rendered states where the selected axe rules apply. [Axe rule tags](https://github.com/dequelabs/axe-core/blob/v4.11.0/doc/API.md#axe-core-tags) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Keyboard checks

- Eight keyboard walks sampled Tab and Shift+Tab in the Flat shell and in the System, invitation and Feedback dialogs across both engines, themes and viewport sizes. They checked actual focus targets and visibility, using the browser’s native modal keyboard behavior.
- Appearance now selects and focuses its next radio with an arrow key, without sending that arrow to the virtual D-pad. Moving focus outside the group leaves the normal D-pad binding available. Orientation’s existing keyboard behavior still passes its regression tests.
- Escape from the private invitation dialog restores focus to the Invite a friend control, including when the dialog module loads for the first time. Feedback similarly returns focus to its launcher after scrolling the diagnostic preview. [Keyboard regressions](../tests/e2e/ui-accessibility.spec.ts) · [Flat controls](../tests/e2e/flat-accessibility.spec.ts) · [Orientation](../tests/e2e/orientation.spec.ts)

All 54 selected browser regressions, typecheck and the 78 download budgets passed.

## Reproduce locally

Build and serve the production app with the Playwright browsers installed. The pinned axe package can be extracted to a temporary directory independently of repository dependencies.

```sh
npm run build -w client -- --manifest
npx wrangler dev --local --env test --ip 127.0.0.1 --port 9018 --inspector-port 0
```

Run the checks from another terminal in the repository.

```sh
audit_dir=$(mktemp -d)
npm pack axe-core@4.11.0 --pack-destination "$audit_dir"
tar -xzf "$audit_dir/axe-core-4.11.0.tgz" -C "$audit_dir"
AXE_SOURCE="$audit_dir/package/axe.min.js" E2E_PORT=9018 node scripts/audit-accessibility.mjs
E2E_PORT=9018 E2E_PREBUILT=1 npx playwright test --workers=1 tests/e2e/ui-accessibility.spec.ts
```

## Release candidate follow-up

The build at `8a5b075` repeated all 60 scoped axe scans in headless Chromium and WebKit, with zero automated violations. A Device Data check at 320 × 568 CSS pixels applied the WCAG text-spacing overrides. The dialog fit horizontally in both themes. In Chromium, returning focus to Prepare backup after the lower controls put the center of the button under the sticky heading. Commit `ee55b3c` gave the title and scrollable content separate rows. With the spacing overrides applied, both engines and themes kept Close, Choose backup and Prepare backup reachable. The keyboard restore flow also focuses Reload DualScreen Space after the backup has finished. [Text spacing guidance](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) · [Device data tests](../tests/e2e/device-data.spec.ts)

An emulated live preference change finished a visible PictureChat slide in
Chromium, WebKit and Firefox. New arrivals stayed still with reduction enabled
and history moved again when it was disabled. In the same three desktop engines,
a live change also stopped decorative table sway and seated a changing model. Lid and orbit
gestures continued to follow the pointer. Native settings on real devices still
need verification. [Chat test](../tests/e2e/chat.spec.ts) · [3D scene tests](../tests/e2e/console-motion.spec.ts)

With Reduce Motion enabled, newly fitted charms and wrist straps sit still.
Changing the preference while they swing seats them on the next scene frame.
The instrumented browser test also checks that the cords stay pinned during
lid, orbit, model and book-orientation changes. A separate High scene capture
checked actual accessory mesh vertices against the table and both shell
colliders across four consoles, two lid positions and two accessory sets in
desktop Chromium and WebKit. Native device preference changes remain on the
device checklist. [Accessory motion test](../tests/e2e/hanging-motion.spec.ts)

At 320 × 256 CSS pixels, the earlier Flat layout collapsed both screen canvases.
The narrow layout now keeps its display and control sizes in a vertical scroll
container. Chromium and WebKit verified logical touch coordinates, access to the
System control and keyboard focus restoration. Both engines fitted the controls
with a simulated 17 px scrollbar. A Chromium emulated swipe starting on the
passive top display scrolled the shell. These are desktop reflow simulations.
[Flat reflow test](../tests/e2e/flat-accessibility.spec.ts)

The repeat at 1280 × 800 and 320 × 256 CSS pixels used 60 axe scans, including
28 at the shorter viewport. Both the initial and native-landmark builds returned
zero automated violations. The named main landmark eliminated 16 bypass review
flags in Flat View. Chromium and WebKit also verified that the renderer fallback
replaces the 3D landmark with the Flat landmark. Forty scans requested
color-contrast review. Computed idle glyph contrast on all 13 Flat controls measured 12.20:1 in
both engines and themes. The colors of other elements and interaction states
need review. [Startup fallback test](../tests/e2e/startup-poster.spec.ts)

The power prompt formerly faded to 55% opacity during its idle pulse. In
desktop Chromium and WebKit with normal motion, the composited light-theme
text measured 2.99:1 at 1280 × 800 and 3.44:1 at 320 × 568. The prompt now
stays at full opacity and measures 6.72:1 and 12.13:1 at those sizes. The
dark-theme prompt measures at least 11.74:1. Enter still powers on the
console. [Power prompt regression](../tests/e2e/flat-accessibility.spec.ts)

The real save-quota warning originally measured 2.37:1 in the dark Games
dialog. It now uses the theme foreground shared by the save-error text and its
warning glyph. In Chromium and WebKit the warning measured 6.26:1 in Light,
7.85:1 in Dark and 9.93:1 in OLED. The test also verifies that the saved game
can still be recovered. [Save recovery test](../tests/e2e/game.spec.ts)

The `b33774a` build repeated the original 1280 × 800 and 320 × 568 matrix
in desktop Chromium and WebKit. All 60 scans returned zero automated
violations and zero bypass review flags. Axe identified 46 scans for further
manual color-contrast review. [Audit runner](../scripts/audit-accessibility.mjs)

The narrow keyboard follow-up fixed three issues found during manual review.

- At 320 × 256, reverse tabbing previously focused Feedback's Category field
  entirely behind the sticky header. The form now scrolls below a separate
  header. Both desktop engines kept Category visible in Light and Dark,
  closed the dialog by keyboard and returned focus to Feedback. Firefox also
  passed, including the native tab stop on the scrollable form. [Feedback tests](../tests/e2e/feedback.spec.ts)
- Games → Controls now opens a native modal while Games retains its return
  target. Chromium, WebKit and Firefox focused the heading and kept the
  covered Flat controls inert during reverse tabbing. Escape returned focus
  to Controls in Games, and a second Escape returned it to Games. Short landscape touch dismissal and
  remapping via an emulated gamepad also passed. [Games tests](../tests/e2e/game.spec.ts) · [Touch test](../tests/e2e/ui-accessibility.spec.ts)
- At 320 × 568, the invite-code example measured 6.73:1 in Light, 4.51:1
  in Dark and 5.13:1 in OLED in both desktop engines. The example previously
  measured 2.85:1 in Chromium Dark and 2.35:1 in WebKit Light. The narrow
  contrast check also passed in desktop Firefox. [Invitation tests](../tests/e2e/invitations.spec.ts)

The integrated build repeated all 60 scoped Chromium and WebKit scans with
zero automated violations. Axe requested further color-contrast review in
42 scans. Four focused desktop Firefox cases passed for the dialog and
invite changes.

The unfocused, empty Feedback Description field had a border contrast of
1.26:1 in Light and 1.72–1.73:1 in Dark and OLED. Giving it the existing
secondary foreground colour raised those ratios to 6.45:1, 5.31:1 and
5.77:1 respectively in Chromium and WebKit. Firefox passed the same
three-theme threshold. The scoped test measures the composited border
against the dialog surface at 320 × 568. On `30a2199`, five focused Firefox
cases passed. Its 60 Chromium and WebKit axe scans produced zero automated
violations and 42 color-contrast review requests. [Feedback regression](../tests/e2e/feedback.spec.ts)

The 42 contrast review flags repeat 258 node instances across 56 targets.
The same 32 Controls dialog targets account for 128 of those instances.
Browser measurements cover idle Flat pad glyphs, the Power prompt, System
values, visible Games menu text, Feedback text and the incoming invitation’s
Join button. The authored dark Photo Exit palette measures 11.42:1.
Screenshots in Chromium and WebKit measured the composited background
under each visible Scrapbook glyph. At 1280 × 800 the minimum ratios were
7.36:1 in Light, 11.77:1 in Dark and 14.36:1 in OLED. At 320 × 568 each
theme remained above 11.7:1. The powered-off shell and Games with More
expanded both passed. [Scrapbook paint measurements](benchmarks/scrapbook-contrast-0fff5ab.json)

On desktop Chromium and WebKit, all 28 Controls tab stops remained visible
at 320 × 256 in each theme. Keyboard capture retained focus, changing a
binding reached the running homebrew and Space toggled the feedback
checkbox. Giving the native select its intrinsic width at compact sizes
kept binding names readable with zero horizontal scrolling. The author
focus outline measured 12.83:1 against the Light panel in WebKit. The
paired 1280 × 800 layouts kept the same measured widths. Native popup-list
paint and screen-reader announcements remain unverified. The integrated
`aa7a2d4` build returned zero automated violations across all 60 scans and
42 colour contrast review requests.
[Compact controls test](../tests/e2e/ui-accessibility.spec.ts) · [Paint and layout evidence](benchmarks/controls-compact-965046d.json)

At 320 × 256, WebKit hit Export save at the center of the focused Keep my
library button while a card’s More panel was open. The menu now closes
when focus moves to another button outside it. Chromium and WebKit verified
that Tab reaches an exposed Keep my library button, keyboard Export still
runs and a pointer can reopen the menu and use its local save file picker.
[Regression](../tests/e2e/library.spec.ts) · [Browser hit targets](benchmarks/games-menu-focus-0cb8ce4.json)

The open Games panel fully obscured six Flat buttons at 320 × 256, nine
at 320 × 568 and four at 568 × 280 when keyboard focus reached them.
Games now closes when keyboard focus moves to an overlapping hardware
button, retaining focus on that button. Both desktop engines found zero
fully obscured pads in the repeated forward and reverse keyboard walks.
Uncovered buttons and pointer operation kept the panel open.
[Focus geometry](benchmarks/games-pad-focus-152918c.json) · [Regression](../tests/e2e/ui-accessibility.spec.ts)

In a full 16-person private room at 568 × 280, People placed ten guest
rows entirely above the viewport. Its roster now scrolls within the
visible screen. Chromium, WebKit and Firefox followed all 45 guest
actions by Tab and used the wheel to reach the first Mute and last
Block and Report. The panel stays open during pointer drawing and closes
when an overlapping Flat button takes keyboard focus. [Roster checks](benchmarks/people-roster-focus-cb6ed0c.json) · [Regression](../tests/e2e/people-accessibility.spec.ts)

A separate browser accessibility-tree check at 320 × 256 confirmed the
Controls heading and loading status, keyboard capture and cancel focus,
and focus return to the launcher. Both named Flat System sliders took
keyboard focus and updated their value text on arrow input. During
rebinding, the visible button changed to Press a key and then to the new
binding. The separate status region was above the visual scroll viewport
in both engines, while Chromium exposed it as a polite live region.
[Browser semantics trace](benchmarks/controls-semantics-aa7a2d4.json)

At short heights the native Controls dialog now reserves space for the
existing status below its scrolling bindings. In both desktop engines at
320 × 256, the current press, rebind and cancel messages remained visible
through all 28 Tab stops. A reserved 17 px scrollbar gutter kept the
longest controller label readable. The same short layout passed the WCAG
text-spacing overrides and trusted coordinate taps on the binding and Back.
The 1280 × 800 geometry matched the previous build. Actual screen-reader
output remains pending. [Browser geometry](benchmarks/controls-status-layout-61b7a5b.json) · [Regression](../tests/e2e/ui-accessibility.spec.ts)

Firefox adds a native keyboard stop for the short scroll pane. It has a
2 px focus outline and responds to Page Down and Page Up before Tab enters
the mappings. Four focused bindings extended 1.5 px below the pane before
the margin adjustment. The latest 320 × 256 check kept all 28 controls
fully visible and reachable in order. [Firefox focus trace](benchmarks/controls-gecko-focus-0fff5ab.json)

The `0fff5ab` build repeated the 60-scan Chromium and WebKit matrix
with zero automated violations and 42 contrast reviews. A separate
320 × 256 audit of the bindings list, active capture and completed rebind
made 18 scans across Chromium, WebKit and Firefox in both themes. Those
scans returned zero automated violations, with contrast review requested
in each. [Scan summary](benchmarks/controls-status-axe-0fff5ab.json)

At 320 × 256 the original DS Display light checkbox stayed visible and
hittable in both states in Light, Dark and OLED. All 12 Chromium and
WebKit scans returned zero automated violations. [Display light scans](benchmarks/original-display-light-axe-4d5aa8f.json)

The combined `68f094c` build repeated all 90 scans across the main matrix,
short Controls and original DS display light. No automated violations
were reported. The main matrix and short Controls requested contrast
review in 38 and 18 scans. [Combined scan summary](benchmarks/accessibility-axe-68f094c.json)

## First-boot setup

Console setup opens the startup notice and a native profile form from the
HUD. The form names each field, announces an invalid nickname and returns
focus to that field. It uses the same profile validators and console
transition as the LCD setup.

Desktop Chromium, WebKit and Firefox verified the 320 × 568 keyboard sequence,
the nickname error and focus return, a February 29 birthday, the saved
profile, and the transition to the console menu. The native form opened
on its first use after a disconnected reload in all three engines.
Chromium and WebKit also completed the original LCD setup and sent an
invitation-room drawing.
[Onboarding regression](../tests/e2e/onboarding.spec.ts) · [Offline regression](../tests/e2e/offline.spec.ts)

## Private Workers candidate

The local private package exercised setup, invalid nickname feedback, private
invitations, readable chat, local report export and the legal pages along with
the existing Flat and 3D checks. Axe-core 4.11.0 reported zero violations in 88
scans across Chromium and desktop WebKit. It requested manual contrast review
in 58 scans. The shared legal stylesheet now gives links a 9.23:1 ratio in
light mode and 9.75:1 in dark mode. All 12 privacy, terms and licence scans
passed after the contrast fix. With enlarged text spacing at 320 × 256, the
contact links wrap within the page in Chromium, WebKit and Firefox.
[Audit runner](../scripts/audit-accessibility.mjs)

The two-peer chat test checks forward and reverse keyboard navigation and focus
after a reply. It verifies both typed text and a description on a drawing, and
the fallback label on a drawing sent without one. Ten targeted desktop Firefox
checks covered setup, chat, report export, invitations and save recovery on the
same application bundle. [Private chat test](../tests/e2e/chat.spec.ts)

At 320 × 256 with WCAG text spacing, WebKit could focus the read-only invitation
link below the dialog viewport. A drawing validation alert could also push the
still-focused Send drawing button below the viewport. Both panels now reveal
the focused control. Thirty Chromium and WebKit tests passed, including both
keyboard regressions. [Invitation checks](../tests/e2e/invitations.spec.ts) ·
[Private chat checks](../tests/e2e/chat.spec.ts)

The local report form now puts an invalid-description alert beside its field
and returns focus there, including when the diagnostics are expanded. Twelve
Chromium and WebKit tests passed in the private package, covering the keyboard
error path, explicit copy and first opening offline. [Feedback tests](../tests/e2e/feedback.spec.ts)

At 320 × 256 CSS pixels, desktop Chromium’s default 3D HUD covered the power
prompt and the Games button covered the System appearance radio. The short
3D shell now scrolls vertically, with power above the scene controls at the
bottom and camera insets anchored to the shell. Chromium and WebKit hit the
power and System controls at their centers, powered on, and scrolled to open
Games without horizontal overflow. The six wide poster cases still pass.
[3D reflow tests](../tests/e2e/startup-preload.spec.ts)

The editable invitation-code field previously had a 1.26:1 boundary in Light.
Its border now measures 6.45:1 in Light, 5.31:1 in Dark and 5.77:1 in OLED.
All 20 focused invitation checks passed in Chromium and desktop WebKit.
[Invitation tests](../tests/e2e/invitations.spec.ts)

## Open verification

The assessment remains partial. The LCD contents, the rest of the retro firmware, other app features and unsampled errors were outside this audit. Real iPhone and Android runs, VoiceOver, TalkBack, NVDA or JAWS, and switch access remain pending. Complete route coverage for zoom and text spacing, bypass of repeated content, focus order and visibility, nontext contrast, physical touch target spacing and spoken announcements still needs manual evaluation. [Physical device checklist](DEVICE_CHECKLIST.md) · [WCAG 2.2 conformance requirements](https://www.w3.org/TR/WCAG22/#conformance)
