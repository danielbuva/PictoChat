// Tiny always-bundled switch for the lazy developer trace (trace.ts).
const KEY = "pictochat:dev-trace";

export function setTraceEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: the trace stays off */ }
}

/** ?trace=on / ?trace (enable and remember), ?trace=off (forget); otherwise the remembered choice. */
export function traceEnabled(search = location.search) {
  const value = new URLSearchParams(search).get("trace");
  if (value !== null) setTraceEnabled(value !== "off" && value !== "0");
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
