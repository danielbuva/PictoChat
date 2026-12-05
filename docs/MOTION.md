# Motion

## Shell

The shell uses the timing and easing in `client/src/motion/tokens.ts`. CSS mirrors the durations and curves in `styles.css`, and panel states use transform and opacity transitions. Disclosure and drawer content becomes inert as soon as it closes. Reduced motion removes travel and stagger, keeps opacity changes to 33 ms, and switches the model carousel to instant programmatic scrolling. Panel motion styles load on demand when a panel or the model picker loads. Until those styles load, including on an uncached offline first open, the model picker uses a two-column grid and dialogs and form controls use native behavior.

| Surface | Motion and input |
| --- | --- |
| Console menu | The drawer folds out from the Menu button in 133 ms and folds back in 83 ms. Its first seven rows have a 16 ms entrance stagger. The same trigger works when the toolbar moves to the bottom. |
| Theme and controls settings | Section content enters from the right and moves back to the right on close. The trigger stays in place. A new click retargets the same transition. |
| Model picker and shell swatches | The model rail uses native horizontal momentum and snaps to two-card pages. The step buttons and individual model buttons remain keyboard accessible. The selected card scales slightly, and swatches retain an outline and pressed state. |
| Accessories and shell editor | The accessories disclosure follows the menu's horizontal travel. The design dialog rises. Sliders ease through keyboard adjustments in 83 ms and follow the pointer during a drag. Sticker placement follows the existing canvas input. |
| Graphics | The settings body moves horizontally under a stationary heading and Close button. Presets and selects apply immediately. |
| Private invitations | The modal rises and its backdrop fades independently. QR reveal uses a short opacity change so the code keeps its position once visible. |
| People | The roster opens under its room button. The saved mutes and blocks list uses the native disclosure, with its expanded state exposed to assistive technology. |
| Scrapbook | The title and Close button stay in place while the drawing list moves horizontally. The exit immediately removes the list from keyboard and assistive-technology navigation. |
| Console setup | The boot notice and profile form share one modal heading. Continuing to the profile slides the form in under that heading. The OS takes focus when setup finishes. |
| Device data | The dialog opens and dismisses through the native modal. Progress, validation and restore confirmation remain in the normal reading order. The busy state still prevents dismissal. |
| Feedback and public rooms | Feedback, public rooms and guest data use the native modal transition. Public Draw and Type move in opposite directions beneath the message-type buttons. Validation and submission statuses update immediately. |
| Dialogs and backdrops | The shell dialogs rise 10 px over 200 ms with ease-out. The backdrop fades over 83 ms. Dismissal releases modality and focus immediately, while an inert popover paints the 83 ms exit. Other native dialogs get the shared entrance when launched from the drawer. |
| Flat view | D-pad, face and system controls acknowledge pointer and keyboard presses on the same frame. The system dialog has native slider and checkbox semantics, with visually eased thumbs. Screen ordering and touch coordinates change together. |
| Toasts | The offline update notice and the Home Screen tip travel a short distance on entrance. Their status and dismiss controls are available immediately. |
| Buttons, toggles and tabs | Buttons depress immediately and release with ease-out. Selected cards, swatches and segments have an immediate visual state. Reversible transitions use CSS state changes, with native focus and activation retained. |

## System (canvas OS)

The frame counts assume a 60 Hz display. Both LCDs use the same progress for handoffs, wake, shutdown, and Settings page changes.

| Interaction | Before | Target | Shared tokens |
| --- | --- | --- | --- |
| Cold boot and welcome notice | 350 ms backlight ramp, then a long white hold before the notice and input | Both LCDs light together, the original startup chime plays, and the original welcome art appears promptly | `medium`, `stagger`, `long`, `out` |
| DualScreen and Lite home selection | Pulsing border jumps between tiles and the lower LCD redraws every frame | A crisp frame glides between adjacent large tiles over about five frames and snaps to the other rows. The clock and calendar stay in place | `quick`, `out` |
| Camera and Camera XL home selection | Exponential row settle, instant title swap, timed rising entrance | Tap, drag, or flick the icon row, then settle onto a slot. The icon lifts and scales slightly at center, and the title rolls with the row position | `short`, `medium` for longer flicks, `out` |
| Open an app or continue from the notice | Generic half-second fade. Camera models lift the icon before starting a separate fade | Synchronized white cover and reveal. Camera models enlarge the selected icon during the cover. Clock and calendar do not shift | `quick`, `short + stagger`, `inOut` |
| Return home | Settings and Wireless Search fade. PictureChat and the game runner can switch directly | The same two-LCD handoff reveals the previous home selection | `quick`, `short + stagger`, `inOut` |
| Settings pages, subpages, and first-boot steps | Instant page cut, with several pulsing focus treatments | A deeper page slides in from the right. Back and Cancel slide it out to the right. The top header shares the movement, and the footer stays fixed | `short`, `instant` minimum on reversal, `out` |
| Touchscreen buttons and keyboard | Some buttons tint on press, while Settings spinners, swatches, calendar cells, and keys act on pointer-down | The control depresses one pixel or darkens on pointer-down. Release over it applies the action. Drag-off and cancellation release it | Immediate |
| D-pad, steppers, date, and alarm toggle | A focus pulse and a reused tap sound. Values already snap | Focus and values update immediately. Cursor audio is rate-limited, with separate open, close, and selection cues | `instant` cue interval |
| Display light, brightness and volume sliders | Stepped brightness, physical rocker chord, and native sliders in Flat view | Keep discrete backlight steps on both LCDs. The firmware editor responds immediately and the native sliders retain their platform feedback | Immediate |
| Setup and System controls dialogs | Browser-native dialogs with focus and keyboard controls | Retain native dialog behavior. The canvas underneath continues its own boot or page sequence | Native |
| Alarm alert and dismissal | Original-model banner shakes continuously, Camera banner is static | The original-model icon ticks briefly with its beep and rests between beeps. Both banners dismiss immediately | `instant`, `short` |
| Wireless Search and card error | Search redraws both LCDs continuously. Card error presents once | Search advances in discrete steps and paints only when a step or press changes. Card error stays still | `ceremony` |
| Lid sleep and wake | Sleep cuts the backlight. Wake snaps to full brightness and plays a chime | Sleep cuts the backlight and cancels held input. Wake fades both LCDs up over the app's current frame and plays the wake cue | `short`, `out` |
| Power off and rapid power toggles | Generic linear fade to black with no firmware cue. Another toggle is ignored until it ends | Both LCDs dim to black over 333 ms with a shutdown cue. Another power toggle during the fade restores the running app from the current darkness | `long + instant`, `short`, `inOut` |

With reduced motion, focus and page changes snap into place. Boot, app handoffs, wake and power-off switch immediately, and the repeating Search and alarm indicators remain still.

The firmware artwork loads under the boot ramp and is precached for offline use.
