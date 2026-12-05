import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

const MenuOpen = createContext(true);
export const useMenuOpen = () => useContext(MenuOpen);

export function MenuSurface({ open, view, trigger, children }: {
  open: boolean; view: "flat" | "3d"; trigger: RefObject<HTMLButtonElement | null>; children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = frame.current!;
    const button = trigger.current!;
    function alignPivot() {
      const host = panel.offsetParent;
      if (!host) return;
      const { right } = host.getBoundingClientRect();
      const { left, width } = button.getBoundingClientRect();
      panel.style.setProperty("--menu-pivot", `${right - left - width / 2}px`);
    }
    alignPivot();
    const observer = new ResizeObserver(alignPivot);
    observer.observe(button.closest(".hud")!);
    observer.observe(button);
    return () => observer.disconnect();
  }, [open, view, trigger]);
  return <div ref={frame} className="menu-motion" data-state={open ? "open" : "closed"} inert={!open}>
    <MenuOpen.Provider value={open}>{children}</MenuOpen.Provider>
  </div>;
}
