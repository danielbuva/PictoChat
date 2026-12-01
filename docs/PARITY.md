# PictoChat feature parity

How this recreation compares with the original DS / DS Lite PictoChat, plus the DSi additions.

**Status values**
- **verified**: a source documents the behaviour, and it is implemented as documented.
- **implemented**: implemented from gameplay memory or footage, but no written source confirms the detail.
- **unimplemented**: not built. The reason is given.

**Sources**
- [DS] Nintendo DS Instruction Booklet (NOA): PictoChat pp. 16-17, Using the On-Screen Keyboard p. 18, User settings p. 22.
- [SUP] Nintendo support article a_id 3806 (DSi PictoChat).
- [WP] Wikipedia, "PictoChat".
- [MEM] Gameplay memory and footage descriptions, not checked against a primary source.

All artwork, glyphs and sounds are original. Nothing is copied from Nintendo assets.

| Feature | Original behaviour | Status | Model-specific notes | Source |
| --- | --- | --- | --- | --- |
| Four chat rooms | Rooms A, B, C and D | verified | — | [WP] |
| Room capacity | Up to 16 people per room. A full room (16/16) cannot be joined | verified | Server enforces `ROOM_CAPACITY` = 16 | [DS] p.16, [DS] troubleshooting |
| Room panel count | "The number in each panel indicates how many people are in that chat room" (shown as `n/16`) | verified | — | [DS] p.16 |
| Room panel signal icon | Signal-strength icon on the right side of each room box | implemented | No radio here: 4 bars when the room has people, 3 when it is empty, scanning while offline | [DS] p.16 |
| Searching for rooms | Rooms are scanned before they can be joined | implemented | "Searching for Chat Rooms…" on the top screen until the server connection is online | [MEM] |
| Full room message | The room cannot be entered | implemented | Error sound plus the popup "This chat room is full." The original's exact wording is unknown | [DS] p.16 |
| Leaving room select | Return to the DS menu | implemented | X button (top right) or B → `ctx.launch("menu")` | [MEM] |
| Top screen: signal icon | Signal strength for your chat room | verified | Shows connection state (4 bars online, 1 connecting, 0 offline) | [DS] p.17 #1 |
| Top screen: message display | Messages and pictures sent or received, newest at the bottom | verified | — | [DS] p.17 #2 |
| Top screen: scroll bar | "Displays messages or pictures by user color. Each line represents one message" | verified | Left strip: one coloured tick per message, with a ► marker on the selected message | [DS] p.17 #3 |
| Top screen: room letter | Shows which of the four rooms you are in | verified | Teal letter tile in the left strip | [DS] p.17 #4 |
| Chat member bar | Lists the nicknames of everyone in the room | verified | Top strip of the top screen, with chips in each member's colour. Overflow shows `+n` | [DS] p.17 #5 |
| Touch nickname → member's message | Touching a nickname shows that participant's profile message | unimplemented | The protocol carries no profile message (only nickname and colour), and the bar sits on the non-touch screen | [DS] p.17 #5 |
| Entering / leaving banners | "Now entering ■: name" / "Now leaving ■: name", tinted in the member's colour | implemented | ■ is drawn as a room-letter tile | [SUP] (names appear on entry), [MEM] (wording) |
| New-message scroll animation | The log slides up when a message arrives | implemented | About 0.24 px/ms ease. Off under automation (`navigator.webdriver`) or with prefers-reduced-motion, so pixel tests stay deterministic | [MEM] |
| Scroll buttons | Scroll up or down through the message history | verified | Steps one entry at a time and highlights the selected entry with a double teal frame | [DS] p.17 #6 |
| Pen tool | Draw on the input board | verified | — | [DS] p.17 #7 |
| Eraser tool | Erase lines from the input board | verified | Thin = 2×2 px, thick = 4×4 px | [DS] p.17 #8 |
| Pen thickness | Thick or thin line | verified | Thin 1 px, thick 2×2 px | [DS] p.17 #10, [WP] |
| Input board | Text or lines appear here before SEND. Five ruled lines with your name tag in your colour | verified | 228×80 px ink area. The name tag area cannot take ink | [DS] p.17 #9 |
| Typed text becomes ink | Keyboard characters are rasterized into the drawing | implemented | Bitmap font stamped into the ink bitmap. Messages stay ink bitmaps on the wire | [MEM] |
| Text cursor | Blinking insertion point in the input board | implemented | Teal 1×12 bar, 500 ms blink | [MEM] |
| Drag-and-drop characters | Drag a key onto the message area to place it anywhere | verified | Dragging a character key out of the keyboard shows it under the stylus. Dropping it in the box stamps it there, and the cursor follows it | [WP] |
| Keyboard styles | Five styles: Alphanumeric, International, Japanese Hiragana/Katakana, Symbols, Pictures | implemented (4 of 5) | Built: A (alphanumeric), Á (international), & (symbols), ☺ (pictures). The kana page is not built because the font has no kana glyphs. The symbols page stands in for it | [DS] p.18 |
| Shift / Caps / Backspace / Enter / Space | Shift switches capitals or symbols for one key. CAPS locks. ← erases a character. ↵ moves to the next line. Space adds a space | verified | Shift releases after one character. Backspace erases exactly the last typed glyph cell | [DS] p.18 |
| SEND | Send the message or picture | verified | Trimmed to whole 16 px lines. An empty board plays the error sound | [DS] p.17 #14 |
| COPY | "Copy the last message or picture from the Message Display to your Input Board" | verified | When scrolled back, COPY copies the highlighted message instead (remixing) | [DS] p.17 #15, [MEM] |
| CLEAR | Clear the input board | verified | — | [DS] p.17 #16 |
| Exit button | Leave the current chat room | verified | X button above SEND. Returns to room select | [DS] p.17 #13 |
| Exit location | — | implemented | Exact position on the original screen is not confirmed | [MEM] |
| +Control Pad / A / B on the keyboard | "Use the stylus or the +Control Pad and A/B Buttons to select letters" | verified | The D-pad moves a key cursor, A presses the key, B is backspace (B's exact role is unverified) | [DS] p.17 #12, p.18 |
| L / START = SEND, X / Y = scroll, R = COPY | Shortcut buttons | implemented | Mapping not confirmed by the manual | [MEM] |
| Room select buttons | D-pad picks a room, A joins, B goes back | implemented | — | [MEM] |
| Sounds | Chimes for join, leave, receive and send. Clicks for keys and tools. Error buzz | implemented | Uses the OS synth (`ctx.sound`): join, leave, receive (not for your own echo), send, key, tap, pen (stroke start), select (join / copy), back (clear / exit), error | [WP], [MEM] |
| Birthday join message | Special sound and message when someone joins on their birthday | unimplemented | The protocol does not share birthdays | [WP], [SUP] |
| DSi rainbow pen | Tap the selected pen again to toggle the rainbow pen. Colours cycle along the stroke | verified | Only on `dsi` / `dsixl` hardware (`composer.rainbow`). DS and DS Lite users see the colours too. Typed text stays black | [WP] |
| DSi rainbow receive sound | A special sound plays for messages drawn by a DSi user | unimplemented | No distinct sound name exists in `SoundName` | [WP] |
| Bitmap font | System font with about 12 px lines and proportional widths | implemented | Original hand-drawn glyphs (ASCII, Latin-1 accents, symbols, pictures). Unknown characters render as a box | [MEM] |
| Range / local wireless | About 65 ft (manual) or 10 m (Wikipedia) | unimplemented | Replaced by invite-code sessions over WebSocket | [DS] p.10, [WP] |
