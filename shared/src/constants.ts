/** Logical DS display resolution (each screen). */
export const SCREEN_W = 256;
export const SCREEN_H = 192;

/**
 * PictureChat composition area. The message box is 5 ruled lines of 16px,
 * the first line partly occupied by the sender's name tag.
 */
export const COMPOSE_W = 228;
export const COMPOSE_LINE_H = 16;
export const COMPOSE_LINES = 5;
export const COMPOSE_H = COMPOSE_LINE_H * COMPOSE_LINES; // 80

export const ROOM_NAMES = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export const ROOM_COUNT = ROOM_NAMES.length;
export const ROOM_CAPACITY = 16;

export const NICKNAME_MAX = 10;

/** Max encoded (RLE) payload bytes for one composed message. */
export const MAX_ENCODED_BYTES = COMPOSE_W * COMPOSE_H * 2 + 16;
/** Max raw websocket frame we accept. */
export const MAX_FRAME_BYTES = 64 * 1024;

/** Messages a client may send per window. */
export const RATE_LIMIT_MESSAGES = 6;
export const RATE_LIMIT_WINDOW_MS = 10_000;

/** How long the server keeps a disconnected member's seat for resume. */
export const RESUME_GRACE_MS = 15_000;
/** Per-room ring buffer used only to replay missed messages on resume. */
export const ROOM_REPLAY_BUFFER = 64;

/**
 * DS "favorite colour" palette (16 entries, firmware order).
 * Values approximate the DS firmware's RGB15 profile colours.
 */
export const FAVORITE_COLORS: readonly string[] = [
  "#61829a", // 0 grey
  "#ba4900", // 1 brown
  "#fb0018", // 2 red
  "#fb8afb", // 3 pink
  "#fb9200", // 4 orange
  "#f3e300", // 5 yellow
  "#aafb00", // 6 lime
  "#00fb00", // 7 green
  "#00a238", // 8 dark green
  "#49db8a", // 9 sea green
  "#30baf3", // 10 turquoise
  "#0059f3", // 11 blue
  "#000092", // 12 navy
  "#8a00d3", // 13 purple
  "#d300eb", // 14 violet
  "#fb0092", // 15 magenta
];

/**
 * Ink palette for composed messages. Index 0 = no ink (paper).
 * 1 = standard black pen. 2..15 = DSi rainbow pen cycle.
 */
export const INK_COLORS: readonly string[] = [
  "transparent",
  "#000000",
  "#fb0018",
  "#fb5a00",
  "#fb9200",
  "#f3c300",
  "#f3e300",
  "#aafb00",
  "#00fb00",
  "#00db8a",
  "#30baf3",
  "#0059f3",
  "#3a00f3",
  "#8a00d3",
  "#d300eb",
  "#fb0092",
];
export const INK_NONE = 0;
export const INK_BLACK = 1;
export const INK_RAINBOW_FIRST = 2;
export const INK_RAINBOW_LAST = 15;
