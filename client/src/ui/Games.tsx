import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HOME_SCREEN_HINT_KEY } from "../device/keys";
import { useLibrary } from "../library/useLibrary";
import { useRevealFocusedFlatPad } from "./useRevealFocusedFlatPad";

const HomebrewCatalog = lazy(() => import("./HomebrewCatalog").catch(() => ({
  default: () => <p className="games-note" role="alert">Couldn’t load free homebrew. Reconnect and reload.</p>,
})));

export interface InsertRequest {
  /** In 3D, play the physical insert animation; resolves through the shelf's onInsert. */
  insert(cartridgeId: string): boolean;
  eject(): boolean;
}

function canShowHomeScreenHint() {
  const { userAgent, maxTouchPoints, standalone } = navigator as Navigator & { standalone?: boolean };
  // iPad Safari can use the desktop macOS user agent on a multitouch device.
  return standalone === false && (/iPhone|iPad|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) &&
    /Version\/[\d.]+(?: Mobile\/\w+)? Safari\/[\d.]+$/.test(userAgent) && !matchMedia("(display-mode: standalone)").matches;
}

export function Games({ physical }: { physical: React.RefObject<InsertRequest | null> }) {
  const lib = useLibrary();
  const [open, setOpen] = useState(false);
  const [Cards, setCards] = useState<typeof import("./GameCards").default>();
  const [failed, setFailed] = useState(false);
  const [homeScreenHint, setHomeScreenHint] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!lib.loaded) void lib.refresh();
  }, [lib]);

  useEffect(() => {
    if (!canShowHomeScreenHint()) return;
    const timer = setTimeout(() => {
      if (document.hidden) return;
      try {
        if (localStorage.getItem(HOME_SCREEN_HINT_KEY)) return;
        localStorage.setItem(HOME_SCREEN_HINT_KEY, "1");
        setHomeScreenHint(true);
      } catch { /* When the one-time flag cannot be stored, avoid repeated tips. */ }
    }, 2_500);
    return () => clearTimeout(timer);
  }, []);

  const closeFlyout = useCallback(() => {
    setOpen(false);
    setHomeScreenHint(false);
  }, []);
  useRevealFocusedFlatPad(open || homeScreenHint, trigger, closeFlyout);

  useEffect(() => {
    if (!open && !homeScreenHint) return;
    const games = trigger.current?.parentElement;
    const outside = (event: MouseEvent) => games && !event.composedPath().includes(games)
      && !(event.target instanceof Element && event.target.closest(".home-screen-tip, dialog"));
    let startedOutside = false;
    const onPointerDown = (event: PointerEvent) => {
      startedOutside = !!(event.isPrimary && event.button === 0 && outside(event));
    };
    const onPointerCancel = () => { startedOutside = false; };
    const onClick = (event: MouseEvent) => {
      if (event.detail && startedOutside && outside(event)) closeFlyout();
      startedOutside = false;
    };
    const controller = new AbortController();
    const capture = { capture: true, signal: controller.signal };
    document.addEventListener("pointerdown", onPointerDown, capture);
    document.addEventListener("pointercancel", onPointerCancel, capture);
    document.addEventListener("click", onClick, capture);
    return () => controller.abort();
  }, [open, homeScreenHint, closeFlyout]);

  function dismissFlyout() {
    closeFlyout();
    const button = trigger.current;
    if (button?.closest("[hidden], [inert]")) document.querySelector<HTMLButtonElement>(".menu-toggle")?.focus();
    else button?.focus();
  }

  const toggle = () => {
    setHomeScreenHint(false);
    setOpen(!open);
    if (!open && !Cards) {
      setFailed(false);
      void import("./GameCards").then(({ default: Panel }) => setCards(() => Panel), () => setFailed(true));
    }
  };

  return (
    <div className="games" onKeyDown={(e) => {
      if (open || homeScreenHint || e.key === "Enter" || e.key === " ") e.stopPropagation();
      if ((open || homeScreenHint) && e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        dismissFlyout();
      }
    }}>
      <button ref={trigger} className="games-chip" onClick={toggle} aria-expanded={open} data-testid="games-chip">
        Games{lib.cartridges.length ? ` · ${lib.cartridges.length}` : ""}
        {lib.saveError && <span className="games-alert" aria-label="Save problem"> ⚠</span>}
      </button>
      {homeScreenHint && !open && createPortal(<div className="games-panel home-screen-tip" role="dialog" aria-label="Home Screen tip">
        <p className="games-note">Add to Home Screen to keep your console saved</p>
        <p className="games-note">In Safari, open Share and choose Add to Home Screen.</p>
        <button type="button" onClick={dismissFlyout}>Dismiss tip</button>
      </div>, document.body)}
      {Cards ? <Cards physical={physical} open={open}>
        <Suspense fallback={<p className="games-note" role="status">Loading free homebrew…</p>}>
          <HomebrewCatalog />
        </Suspense>
      </Cards> : open && (
        <div className="games-panel" role="dialog" aria-label="Your game cards">
          {failed ? <p role="alert">Couldn’t load your game cards. Reconnect and reload.</p> : <p role="status">Loading game cards…</p>}
        </div>
      )}
    </div>
  );
}
