import { useEffect, useState } from "react";
import type { Discovery } from "./usePublicRoom";

async function discover(signal?: AbortSignal): Promise<Discovery | undefined> {
  try {
    const response = await fetch("/api/public-rooms", { signal, cache: "no-store" });
    if (!response.ok) return;
    const value: Discovery = await response.json();
    if (Number.isSafeInteger(value.rulesVersion) && typeof value.siteKey === "string" &&
      /^[A-Za-z0-9_-]{10,100}$/.test(value.siteKey) && value.rooms.length && value.rooms.every(({ id, name }) =>
      (id === "public:lobby" || id === "public:sketch") && typeof name === "string")) return value;
  } catch {
    // Public discovery can be unavailable while the console and invite relay are usable.
  }
}

export function PublicRoomDiscovery({ available, setAvailable }: { available: boolean; setAvailable(value: boolean): void }) {
  const [opening, setOpening] = useState(false);
  const [panel, setPanel] = useState<{ View: typeof import("./PublicRoomPanel").default; discovery: Discovery }>();
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    const refresh = () => void discover(request.signal).then((rooms) => {
      if (!request.signal.aborted) setAvailable(Boolean(rooms));
    });
    const timer = window.setTimeout(refresh, 600);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      request.abort();
    };
  }, [setAvailable]);

  async function open() {
    setOpening(true);
    setError("");
    try {
      const discovery = await discover();
      if (!discovery) {
        setAvailable(false);
        setError("Public rooms are currently unavailable.");
        return;
      }
      const { default: View } = await import("./PublicRoomPanel");
      setPanel({ View, discovery });
    } catch {
      setError("Public rooms could not load. Try again.");
    } finally {
      setOpening(false);
    }
  }

  return <>
    {available && <button type="button" aria-haspopup="dialog" disabled={opening} onClick={() => void open()}>Public rooms</button>}
    {error && <span role="status">{error}</span>}
    {panel && <panel.View discovery={panel.discovery} close={() => setPanel(undefined)} />}
  </>;
}
