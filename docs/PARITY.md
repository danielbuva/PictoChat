# PictureChat feature parity

PictureChat uses original artwork, glyphs and sounds. The comparison below covers the DS, DS Lite, DSi and DSi XL behavior described in Nintendo's manuals. Where manuals omit a detail, the implementation choice is recorded separately from the documented behavior.

## Primary sources

- [DS] [Nintendo DS Instruction Booklet](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/ds_english#page=10), printed pp. 16–18. See also [birthday and wireless range](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/ds_english#page=7) and [profile limits](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/ds_english#page=13).
- [Lite] [Nintendo DS Lite Japanese instruction manual](https://www.nintendo.co.jp/ds/support/pdf/dsLitemanual.pdf#page=24), printed pp. 46–49. See also [DS Lite UK manual](https://www.nintendo.com/eu/media/downloads/support_1/nintendo_ds_lite/NDSLite_Manual_UK_DE_FR.pdf#page=7), printed p. 14, for the birthday greeting.
- [DSi] [Nintendo DSi Operations Manual](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/DSi_English#page=30) and [Nintendo DSi XL Operations Manual](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/UTL_ops_eng#page=30), printed pp. 58–60.
- [Flip book] [Nintendo PictureChat booklet](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/pictochat_tri#page=2), the flip-book example.
- [Copy] [Nintendo Support on copying a previous message](https://en-americas-support.nintendo.com/app/answers/detail/a_id/3919).
- [Profile] [Nintendo Support on viewing a personal message](https://en-americas-support.nintendo.com/app/answers/detail/a_id/4126).
- [Exit] [Nintendo Support on starting and exiting PictureChat](https://en-americas-support.nintendo.com/app/answers/detail/a_id/3913).
- [Overview] [Nintendo Support on PictureChat](https://en-americas-support.nintendo.com/app/answers/detail/a_id/3806/p/696/c/286), including the birthday greeting on DSi.

## Room and drawing controls

| Feature | Documented behavior in the app | Implementation details |
| --- | --- | --- |
| Room list | Four lettered rooms A–D show occupancy and accept up to 16 people each. Tap a panel to enter. The Camera-era instructions also show D-pad selection and an A-button shortcut. [DS], [DSi] | The frame, header, footer, buttons, and selected-room outline derive from the live favorite color. The upper LCD shows an original title card and the private session code. The footer pages to rooms E–H. |
| Leaving | The upper-right close control leaves a room. The room list has its own control to return to the console menu. [Lite], [DSi], [Exit] | The browser keyboard also supports Escape while composing in a room. |
| Member roster and profile | Nicknames appear along the touch screen. Tap a name to read that person's profile message, then Close to return. [DS], [Lite], [Profile] | The roster pages using an arrow when needed. The shared profile allows up to 26 message characters across models. The original DS manual specifies 18. |
| Message display | The upper LCD shows drawings in order with a signal indicator above the backlog and the room letter below it. Message ticks show the sender's color. Touch arrows and shoulders scroll the history. [DS], [Lite], [DSi] | Cards use original ruled paper, a profile-colored tag with a cut corner, and a thin outline for the selected drawing. The log follows new arrivals at the bottom and holds the current row while reviewing history. Original profile-colored join, leave, and birthday notices occupy their own rows. |
| Draw and erase | The input board takes pen strokes and typed characters. Pen and eraser both offer two widths. [DS], [Lite], [DSi] | The five-line board reserves space for the first-line name tag. Pen widths are 1 and 2 logical pixels. Eraser footprints are 2×2 and 4×4. The tool stack groups scrolling, pen and eraser, thickness, and keyboard pages. Send, Copy, and Clear use original symbols and text labels. |
| Send, copy and clear | Send shares the draft. Copy takes the lowest visible drawing, which can be edited and sent again. Clear erases the draft. [DS], [Lite], [Copy] | Room notices do not replace the copyable drawing above them. As a web adaptation, Copy moves the whole drawing the shortest distance right or down if its ink would overlap your name tag. When neither move fits, it keeps your draft and shows a notice. An empty draft gives an error cue when sent. [Two-peer copy replay](benchmarks/dualscreen-copy-attribution.json) |
| Birthday greeting | The room can show a birthday greeting on the stored birthday. [DS], [Lite], [Overview] | It appears on a fresh join using the virtual console's date. The app sends a boolean greeting flag and keeps the stored month and day in the browser. |
| Rainbow pen | On the later handhelds, tapping the pen icon switches between black and rainbow ink. Earlier handhelds can display the resulting colors. [DSi] | All four DualScreen Space models can draw and display the app's rainbow palette. Color advances every four raster steps so a fast stylus sweep cycles through the same sequence. Rainbow drawings have an original receive cue. |

## Keyboard and physical buttons

| Input | Behavior | Source and limits |
| --- | --- | --- |
| Keyboard pages | Alphanumeric, international, kana, symbols and pictures. Y advances through the on-screen pages and wraps to the first. | [DS], [Lite], [DSi]. The Roman letter row has a half-key stagger and a compact Backspace. The international, symbol, and drawing pages use original glyphs and character sets. Pages and tool art load when PictureChat opens. |
| D-pad, A and B | The D-pad moves between keys. A enters the selected key. B erases the previous typed character. | [Lite], [DSi]. |
| X | On the alphanumeric page, X cycles through one-shot Shift, Caps Lock and lowercase. On the kana page, it cycles the last typed kana through available variants. | [Lite] describes Shift/Caps and kana variants. [DSi] describes uppercase without specifying the cycle. The app uses the same cycle across models. The international page has its own touch Shift and Caps keys. |
| Keyboard touch controls | Shift affects the next character. Caps Lock holds the shifted layout. Backspace erases the last typed glyph, Return moves down one line, and Space adds a space. A character can also be dragged to the board. | [DS], [Lite], [DSi]. A lifted key leaves its slot empty and pops back when placed or cancelled. Kana includes hiragana, katakana and modifier keys. The glyphs, blinking cursor and stamp placement are original. |
| R and L | R goes back toward older entries. L returns toward newer entries. Hold L and press R, keeping both down, to advance the log like a flip book. | [Lite], [DSi], [Flip book]. The app chooses a 150 ms cadence for held playback. |
| START and SELECT | START sends. Tap SELECT to copy. Hold SELECT to clear the draft. | [Lite], [DSi]. The app chooses a 500 ms hold threshold. |
| Computer keyboard | Matching characters, Shift, Caps Lock, Backspace, Enter, and Space acknowledge input on the corresponding canvas key. Enter starts a new line. Arrow keys move the console cursor. The console's Start and the canvas Send button send the draft. | Browser extensions. The active page determines which characters are available, and focused HTML form fields receive their own input. |

## Timing

- Each arrow press advances one log row over 67 ms. Holding starts the next step after 200 ms, then shortens the repeat interval from 83 ms to 33 ms. Reversals begin at the current position. The touch screen adds a scrub rail whose thumb follows the stylus and settles to the nearest row on release.
- Own messages slide into the upper log when confirmed by the relay. Peer drawings and room notices use the same 133 ms slide. The title or log has a short vertical settle when leaving or entering a room. A key depresses immediately and the selected tool briefly shows the same pressed state. Reduced-motion mode presents log, room, and drag-return positions immediately.
- Desktop Safari frame captures measured about 80 frames for a full card and 20 for a one-line card before the change. The revised steps settled in six and five captured frames respectively. Original handheld timing and real phone touch feel still need physical checks.

## Browser substitutions

- The originals used local wireless. The DS booklet estimates about 65 ft. Accountless sessions over a WebSocket relay use invite codes and links so users can join across the Internet. Room capacity and membership are still enforced per room. [DS], [DSi], [Network architecture](NETWORKING.md).
- The signal display represents relay connection state. The list may show a connecting indicator and queue a room choice until ready. The exact handheld scan timing, full-room wording and signal animation were not verified.
- The app uses original synthesized cues for keyboard, drawing, scroll and chat events. The manuals describe the operations but do not specify the complete original sound set or timing.
