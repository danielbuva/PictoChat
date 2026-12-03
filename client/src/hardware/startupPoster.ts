import { DEFAULT_SHELL } from "./palettes";
import { hudInsets } from "./posterLayout";
import manifest from "./consolePosters.json";
import type { Hardware, ConsoleModel } from "../store/profile";
import type { Orientation } from "../orientation";
import type { ThemeMode } from "../ui/theme";
import type { CameraMode } from "./Stage";

type Insets = ReturnType<typeof hudInsets>;
interface StaticPoster {
  model: ConsoleModel;
  file: string;
  width: number;
  height: number;
  insets: Insets;
}
const posters: readonly StaticPoster[] = manifest as StaticPoster[];
const STORE = "poster";
const LAST = "last-dark-frame";

export function startupPosterSpec(hardware: Hardware, orientation: Orientation, theme: ThemeMode, lidOpen: boolean, mode: CameraMode) {
  const { model, shell, buttons, stylus, charms, strap, stickers } = hardware;
  const insets = hudInsets();
  const width = innerWidth;
  const height = innerHeight;
  const dpr = Math.max(1, Math.min(2, devicePixelRatio));
  const key = JSON.stringify([model, shell, buttons, stylus, charms, strap, stickers, orientation, theme, lidOpen, mode,
    width, height, dpr, insets.top, insets.bottom, insets.side]);
  // The stock assets show this exact play framing and contain no personal accessories.
  const plain = shell === DEFAULT_SHELL[model] && buttons === "default" && stylus === "default" &&
    !charms.length && !strap && !stickers.length && orientation === "normal" && theme === "light" && lidOpen && mode === "play";
  const stock = plain ? posters.find((poster) => poster.model === model && poster.width === width && poster.height === height &&
    poster.insets.top === insets.top && poster.insets.bottom === insets.bottom && poster.insets.side === insets.side) : undefined;
  return { key, width, height, dpr, stock: stock && `${import.meta.env.BASE_URL}console-posters/${stock.file}` };
}

function openPosterDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("pictochat-console-poster", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Only the last eligible frame is kept, so storage is bounded across layout changes. */
export async function readStartupPoster(key: string): Promise<Blob | undefined> {
  let db: IDBDatabase | undefined;
  try {
    db = await openPosterDb();
    const entry = await new Promise<{ key: string; bytes: ArrayBuffer } | undefined>((resolve, reject) => {
      const read = db!.transaction(STORE, "readonly").objectStore(STORE).get(LAST);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    if (entry?.key === key && entry.bytes instanceof ArrayBuffer) return new Blob([entry.bytes], { type: "image/webp" });
  } catch {
    // Storage may be disabled by the browser.
  } finally {
    db?.close();
  }
}

export function saveStartupPoster(canvas: HTMLCanvasElement, key: string) {
  function store(bytes: ArrayBuffer) {
    if (bytes.byteLength > 512 * 1024) return;
    void openPosterDb().then((db) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.oncomplete = tx.onabort = () => db.close();
        tx.objectStore(STORE).put({ key, bytes }, LAST);
      } catch {
        db.close();
      }
    }).catch(() => {});
  }
  // The drawing buffer is readable here, immediately after the visible render.
  try {
    canvas.toBlob((blob) => {
      if (blob?.type === "image/webp") {
        void blob.arrayBuffer().then(store, () => {});
        return;
      }
      if (blob?.type !== "image/png") return;
      try {
        const worker = new Worker(new URL("./posterEncode.worker.ts", import.meta.url), { type: "module" });
        const stop = () => { clearTimeout(timeout); worker.terminate(); };
        const timeout = setTimeout(stop, 10_000);
        worker.onerror = stop;
        worker.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
          stop();
          if (data) store(data);
        };
        worker.postMessage(blob);
      } catch {
        // The application can start without a saved poster.
      }
    }, "image/webp", 0.9);
  } catch {
    // Capture is optional, including after a lost WebGL context.
  }
}
