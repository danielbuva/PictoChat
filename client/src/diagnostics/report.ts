import {
  diagnosticFrame, DIAGNOSTIC_FRAME_LIMIT, DIAGNOSTIC_REPORT_PATH, parseDiagnosticReport, type DiagnosticCategory,
  type DiagnosticFrame, type DiagnosticReport, type DiagnosticScriptGroup,
} from "../../../shared/src/diagnosticReport";
import { useGraphics } from "../graphics/store";
import { useStore } from "../store/profile";

const approvedScripts: Readonly<Record<string, DiagnosticScriptGroup>> = {
  index: "app", Stage: "console", Handheld: "console", ChatControlsPanel: "chat", InvitePanel: "chat",
  DeviceData: "device", ConfigurationPanel: "device",
};

// Engines differ in their leading function labels. Neither the label nor its URL leaves this parser.
export function diagnosticStack(stack: unknown, origin: string): DiagnosticFrame[] {
  if (typeof stack !== "string") return [];
  const frames: DiagnosticFrame[] = [];
  for (const raw of stack.slice(0, 8192).split("\n", 32)) {
    const match = /^(?:\s*at\s+(?:[^\n]*?\()?|[^@\r\n]*@)(https:\/\/[^\s()]+):(\d{1,6}):(\d{1,7})\)?\s*$/.exec(raw);
    if (!match) continue;
    let url: URL;
    try { url = new URL(match[1]); } catch { continue; }
    if (url.origin !== origin || url.username || url.password || url.search || url.hash) continue;
    const base = /^\/assets\/([A-Za-z]+)-[\w-]{8,16}\.js$/.exec(url.pathname)?.[1];
    if (!base || !Object.hasOwn(approvedScripts, base)) continue;
    const frame = diagnosticFrame(approvedScripts[base], Number(match[2]), Number(match[3]));
    if (frame) frames.push(frame);
    if (frames.length === DIAGNOSTIC_FRAME_LIMIT) break;
  }
  return frames;
}

function browserFamily(ua: string): DiagnosticReport["browser"] {
  if (/Edg(?:A|iOS)?\//.test(ua)) return "Edge";
  if (/(?:Firefox|FxiOS)\//.test(ua)) return "Firefox";
  if (/(?:Chrome|CriOS)\//.test(ua)) return "Chrome";
  return /Version\/[^\s]+.*Safari\//.test(ua) ? "Safari" : "Other";
}

export async function submitDiagnostic(category: DiagnosticCategory, stack: unknown) {
  const report = parseDiagnosticReport({
    category, stack: diagnosticStack(stack, location.origin), browser: browserFamily(navigator.userAgent),
    model: useStore.getState().hardware.model, preset: useGraphics.getState().prefs.preset,
  });
  if (!report) return;
  // Keep the destination on this origin. CORS mode retains Origin when Referer is suppressed.
  await fetch(location.origin + DIAGNOSTIC_REPORT_PATH, {
    method: "POST", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
    cache: "no-store", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(report),
  });
}

export function registerDiagnosticReports() {
  let queued = false;
  const capture = (category: DiagnosticCategory, error: unknown) => {
    if (queued || !(error instanceof Error)) return;
    queued = true;
    // Faults in the reporter do not generate another report.
    void submitDiagnostic(category, error.stack).catch(() => {});
  };
  window.addEventListener("error", (event) => capture("runtime", event.error));
  window.addEventListener("unhandledrejection", (event) => capture("rejection", event.reason));
}
