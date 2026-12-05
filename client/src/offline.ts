import type { ConsoleModel } from "./store/profile";

let started = false;
let registration: ServiceWorkerRegistration | undefined;
let model: ConsoleModel | null = null;
let detail: "low" | "final" = "final";
let emulator: "standard" | "simd" | undefined;
let sent = new WeakMap<ServiceWorker, Set<string>>();
let waiting = false;
const listeners = new Set<() => void>();

export function subscribeOfflineUpdate(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const hasOfflineUpdate = () => waiting;

function refreshRegistration() {
  const next = Boolean(registration?.active && registration.waiting?.state === "installed");
  if (next !== waiting) {
    waiting = next;
    listeners.forEach((listener) => listener());
  }
  for (const worker of [registration?.active, registration?.waiting]) {
    if (!worker || worker.state === "redundant") continue;
    let warmed = sent.get(worker);
    if (!warmed) sent.set(worker, warmed = new Set());
    const selection = `${model}/${detail}`;
    if (model && !warmed.has(selection)) {
      worker.postMessage({ type: "warm-console", model, detail });
      warmed.add(selection);
    }
    if (emulator && !warmed.has(emulator)) {
      worker.postMessage({ type: "warm-emulator", variant: emulator });
      warmed.add(emulator);
    }
  }
}

async function register() {
  try {
    const workers = navigator.serviceWorker;
    registration = await workers.register(`${import.meta.env.BASE_URL}service-worker.js`, { updateViaCache: "none" });
    const watch = () => {
      registration?.installing?.addEventListener("statechange", refreshRegistration);
      refreshRegistration();
    };
    registration.addEventListener("updatefound", watch);
    workers.addEventListener("controllerchange", refreshRegistration);
    watch();
    void workers.ready.then(refreshRegistration);
    window.addEventListener("online", () => {
      sent = new WeakMap();
      refreshRegistration();
      void registration?.update().catch(() => {});
    });
  } catch {
    // The running page stays usable when registration is denied or storage is unavailable.
    window.addEventListener("online", () => void register(), { once: true });
  }
}

/** Called once the flat view or a final 3D frame is usable. */
export function prepareOfflineConsole(displayed: ConsoleModel | null, shownDetail: "low" | "final" = "final") {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  model = displayed;
  detail = shownDetail;
  refreshRegistration();
  if (started) return;
  started = true;
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => void register(), { timeout: 1500 });
  else setTimeout(() => void register(), 0);
}

/** Pick a core only after the user launches a game. */
export function prepareOfflineEmulator(simd: boolean) {
  if (!import.meta.env.PROD) return;
  emulator = simd ? "simd" : "standard";
  refreshRegistration();
}
