import {
  createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject,
} from "react";
import { curve, duration, prefersReducedMotion } from "../motion/tokens";
import { arrows, flipFrom, revealFrom, spatialTarget, type Bounds } from "./menuGeometry";

type Route = "layout" | "theme" | "controls" | "graphics" | "accessories" | "games" | "people" | "scrapbook";
type Navigation = { open: boolean; route?: Route };
type Navigate = (next: Navigation, key?: HTMLButtonElement, focusEntry?: boolean) => void;

const MenuNavigation = createContext<{ nav: Navigation; navigate: Navigate } | null>(null);
const dialogLaunchers = new WeakMap<Element, HTMLButtonElement>();

export function menuDialogLauncher(dialog: HTMLDialogElement) {
  const deck = dialog.closest(".side-menu");
  const launcher = deck ? dialogLaunchers.get(deck) : undefined;
  return launcher?.closest("[hidden], [inert]") ? undefined : launcher;
}

export function MenuBranch({ route, button, children, className = "", onEnter }: {
  route: Route;
  button: ComponentProps<"button"> & { "data-testid"?: string };
  children: (active: boolean, back: () => void) => ReactNode;
  className?: string;
  onEnter?(): void;
}) {
  const menu = useContext(MenuNavigation)!;
  const panelId = useId();
  const active = menu.nav.open && menu.nav.route === route;
  const current = menu.nav.route === route;
  return <div className={`menu-branch ${className}`} hidden={!!menu.nav.route && !current}>
    <button type="button" {...button} className={`menu-key ${button.className ?? ""}`}
      aria-expanded={active} aria-controls={panelId} aria-description={active ? "Back to Console menu" : undefined} onClick={(event) => {
        menu.navigate({ open: true, route: active ? undefined : route }, event.currentTarget);
        if (!active) onEnter?.();
      }} />
    <div className="menu-branch-body" id={panelId} hidden={!current}>
      {children(current, () => menu.navigate({ open: true }))}
    </div>
  </div>;
}

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const { key, target, currentTarget } = event;
  const arrow = arrows.find((direction) => direction === key);
  if (!arrow || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !(target instanceof HTMLElement) || !currentTarget.contains(target) || target.closest("dialog") ||
      !target.matches("button, a[href], summary") ||
      target.matches('[role="radio"], .controls-body button[aria-pressed="true"]')) return;
  const selector = 'button, a[href], summary';
  const candidates = [...currentTarget.querySelectorAll<HTMLElement>(selector)].filter(element =>
    element !== target && element.tabIndex >= 0 && !element.matches(':disabled, [aria-disabled="true"]') &&
    !element.closest("[hidden], [inert], dialog") && element.getClientRects().length);
  const index = spatialTarget(target.getBoundingClientRect(), candidates.map(element => element.getBoundingClientRect()), arrow);
  event.preventDefault();
  event.stopPropagation();
  candidates[index]?.focus();
}

type Snapshot = {
  plate: Bounds;
  mask: string;
  opacity: string;
  contentOpacity: string;
  key?: HTMLButtonElement;
  keyBounds?: Bounds;
  focusEntry?: boolean;
};

const motion = { duration: duration.medium, easing: curve.out };

export function MenuSurface({ trigger, label, children }: {
  trigger: RefObject<HTMLButtonElement | null>;
  label: ReactNode;
  children(close: () => void, visited: boolean): ReactNode;
}) {
  const [nav, setNav] = useState<Navigation>({ open: false });
  const [visited, setVisited] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const plastic = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const snapshot = useRef<Snapshot>(null);
  const lastLayout = useRef<DOMRect>(null);
  const animations = useRef<Animation[]>([]);
  const rootScroll = useRef(0);
  const branchKey = useRef<HTMLButtonElement>(null);

  const navigate: Navigate = (next, key, focusEntry) => {
    const chrome = plate.current!;
    const opener = trigger.current!;
    const opacity = getComputedStyle(chrome).opacity;
    const foldingFromToggle = !nav.open && Number(opacity) === 0;
    const activeKey = key ?? branchKey.current ?? undefined;
    snapshot.current = {
      plate: foldingFromToggle ? opener.getBoundingClientRect() : chrome.getBoundingClientRect(),
      mask: foldingFromToggle ? "inset(0px round 9px)" : getComputedStyle(plastic.current!).clipPath,
      opacity,
      contentOpacity: getComputedStyle(content.current!).opacity,
      key: activeKey,
      keyBounds: activeKey?.getBoundingClientRect(),
      focusEntry,
    };
    if (!nav.route && next.route) rootScroll.current = content.current!.scrollTop;
    if (next.route && key) branchKey.current = key;
    if (!nav.open) setVisited(true);
    if (!next.open && (focusEntry || content.current?.contains(document.activeElement))) opener.focus({ preventScroll: true });
    setNav(next);
  };

  useLayoutEffect(() => {
    const first = snapshot.current;
    if (!first) return;
    snapshot.current = null;
    animations.current.forEach(animation => animation.cancel());
    animations.current = [];
    const chrome = plate.current!;
    const deck = content.current!;
    const last = frame.current!.getBoundingClientRect();
    lastLayout.current = last;
    if (nav.open) {
      deck.scrollTop = nav.route ? 0 : rootScroll.current;
      if (first.key && first.key.getClientRects().length) first.key.focus({ preventScroll: true });
      else if (first.focusEntry) deck.querySelector<HTMLButtonElement>("button:not([hidden] *):not(:disabled)")?.focus();
    }
    if (!nav.route) branchKey.current = null;
    const reduced = prefersReducedMotion();
    const fade = { duration: reduced ? duration.instant : duration.short, easing: curve.out };
    const key = first.key;
    const keyBounds = first.keyBounds;
    const body = nav.route && key?.nextElementSibling;
    if (!reduced && last.width && last.height) {
      const end = nav.open ? last : trigger.current!.getBoundingClientRect();
      animations.current.push(
        chrome.animate([
          { transform: flipFrom(first.plate, last), opacity: first.opacity },
          { transform: nav.open ? "none" : flipFrom(end, last), opacity: nav.open ? 1 : 0 },
        ], motion),
        plastic.current!.animate([
          { clipPath: first.mask }, { clipPath: nav.open ? getComputedStyle(plastic.current!).clipPath : "inset(0px round 9px)" },
        ], motion),
      );
      if (nav.open && key && keyBounds?.width && key.getClientRects().length) {
        animations.current.push(key.animate([
          { transform: flipFrom(keyBounds, key.getBoundingClientRect()) }, { transform: "none" },
        ], motion));
      }
      if (nav.open && body && keyBounds?.width) {
        const bounds = body.getBoundingClientRect();
        if (bounds.width && bounds.height) animations.current.push(body.animate([
          { clipPath: revealFrom(keyBounds, bounds), opacity: .35 }, { clipPath: "inset(0px round 0px)", opacity: 1 },
        ], motion));
      }
    } else {
      animations.current.push(chrome.animate([{ opacity: first.opacity }, { opacity: nav.open ? 1 : 0 }], fade));
    }
    if (!body || reduced || !nav.open) animations.current.push(deck.animate([
      { opacity: nav.open ? (Number(first.contentOpacity) < 1 ? first.contentOpacity : .75) : first.contentOpacity },
      { opacity: nav.open ? 1 : 0 },
    ], fade));
  }, [nav, trigger]);

  useLayoutEffect(() => {
    if (!nav.open) return;
    const element = frame.current!;
    const chrome = plate.current!;
    const observer = new ResizeObserver(() => {
      if (nav.route && !branchKey.current?.isConnected) {
        navigate({ open: true }, undefined, true);
        return;
      }
      const previous = lastLayout.current;
      const next = element.getBoundingClientRect();
      lastLayout.current = next;
      if (!previous || !next.height || !next.width || prefersReducedMotion() ||
          (previous.width === next.width && previous.height === next.height)) return;
      const style = getComputedStyle(chrome);
      const matrix = new DOMMatrixReadOnly(style.transform);
      const from = {
        left: previous.left + matrix.e, top: previous.top + matrix.f,
        width: previous.width * matrix.a, height: previous.height * matrix.d,
      };
      const opacity = style.opacity;
      chrome.getAnimations().forEach(animation => animation.cancel());
      animations.current = animations.current.filter(animation =>
        animation.playState !== "idle" && animation.playState !== "finished");
      animations.current.push(chrome.animate([
        { transform: flipFrom(from, next), opacity }, { transform: "none", opacity: 1 },
      ], motion));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [nav]);

  useEffect(() => {
    if (!nav.open) return;
    let start: PointerEvent | undefined;
    function outside(event: Event) {
      return event.target instanceof Element && !event.composedPath().includes(surface.current!) &&
        !event.target.closest("dialog[open]");
    }
    function pointerDown(event: PointerEvent) {
      start = outside(event) && event.isPrimary && event.button === 0 ? event : undefined;
    }
    function pointerUp(event: PointerEvent) {
      if (start?.pointerId !== event.pointerId) return;
      const tap = Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) < 8;
      start = undefined;
      if (tap && outside(event)) navigate({ open: false, route: nav.route });
    }
    function revealFlatPad({ target }: FocusEvent) {
      if (!(target instanceof HTMLElement) || !target.matches(".flat-controls .pad:focus-visible")) return;
      const area = content.current!.getBoundingClientRect();
      const pad = target.getBoundingClientRect();
      if (pad.left < area.right && pad.right > area.left && pad.top < area.bottom && pad.bottom > area.top)
        navigate({ open: false, route: nav.route });
    }
    function escapeFromPage(event: globalThis.KeyboardEvent) {
      // Safari leaves focus on the page after a click, so Escape would otherwise miss the menu.
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]") ||
          (document.activeElement && document.activeElement !== document.body)) return;
      event.preventDefault();
      if (nav.route) navigate({ open: true }, undefined, true);
      else navigate({ open: false }, undefined, true);
    }
    const controller = new AbortController();
    const { signal } = controller;
    document.addEventListener("keydown", escapeFromPage, { signal });
    document.addEventListener("focusin", revealFlatPad, { signal });
    document.addEventListener("pointerdown", pointerDown, { capture: true, signal });
    document.addEventListener("pointerup", pointerUp, { capture: true, signal });
    document.addEventListener("pointercancel", () => { start = undefined; }, { signal });
    return () => controller.abort();
  }, [nav]);

  function back(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Element) || !event.currentTarget.contains(event.target) ||
        event.target.closest('dialog, .games-label-input, .controls-body button[aria-pressed="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    const disclosure = event.target.closest<HTMLDetailsElement>("details[open]");
    if (disclosure) {
      disclosure.open = false;
      disclosure.querySelector("summary")?.focus();
    } else if (nav.route) {
      const close = content.current?.querySelector<HTMLButtonElement>(".menu-branch-body:not([hidden]) [data-controller-back]");
      if (close) close.click();
      else navigate({ open: true });
    } else {
      navigate({ open: false }, undefined, true);
    }
  }

  return <div ref={surface} className="menu-surface" data-open={nav.open}>
    <button className="menu-toggle" ref={trigger} type="button" aria-expanded={nav.open} aria-controls="side-menu"
      data-testid="side-menu-toggle" onKeyDown={event => { if (nav.open) back(event); }}
      onClick={event => {
        const reversing = !nav.open && nav.route && Number(getComputedStyle(plate.current!).opacity) > 0;
        navigate({ open: !nav.open, route: nav.open || reversing ? nav.route : undefined }, undefined, event.detail === 0);
      }}>
      {label}
    </button>
    <div ref={frame} className="menu-motion" data-state={nav.open ? "open" : "closed"}
      data-route={nav.route} inert={!nav.open}>
      <div ref={plate} className="menu-plate" aria-hidden="true"><div ref={plastic} className="menu-plastic" /></div>
      <aside id="side-menu" className="side-menu" aria-label="Console menu" aria-hidden={!nav.open} ref={content}
        onKeyDownCapture={event => { back(event); moveFocus(event); }}
        onKeyDown={event => {
          // Keys typed inside a destination's workspace stay there; from the top-level deck, console
          // bindings still reach a running game.
          if (event.key !== "Tab" && event.target instanceof HTMLElement && event.currentTarget.contains(event.target) &&
              event.target.closest(".menu-branch-body")) event.stopPropagation();
        }}
        onClickCapture={event => {
          if (!(event.target instanceof Element)) return;
          const launcher = event.target.closest<HTMLButtonElement>('button[aria-haspopup="dialog"]');
          if (!launcher || !event.currentTarget.contains(launcher)) return;
          dialogLaunchers.set(event.currentTarget, launcher);
          launcher.focus({ preventScroll: true });
        }}>
        <div className="menu-grid">
          <MenuNavigation.Provider value={{ nav, navigate }}>
            {children(() => navigate({ open: false, route: nav.route }, undefined, true), visited)}
          </MenuNavigation.Provider>
        </div>
      </aside>
    </div>
  </div>;
}
