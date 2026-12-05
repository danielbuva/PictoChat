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
