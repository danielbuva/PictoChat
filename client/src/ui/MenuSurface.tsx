import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";

const MenuOpen = createContext(true);
export const useMenuOpen = () => useContext(MenuOpen);

export function MenuSurface({ open, children }: { open: boolean; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = content.current!;
    const observer = new ResizeObserver(() => {
      frame.current?.style.setProperty("--menu-height", `${panel.offsetHeight}px`);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  return <div ref={frame} className="menu-motion" data-open={open} inert={!open}>
    <div ref={content} className="menu-content"><MenuOpen.Provider value={open}>{children}</MenuOpen.Provider></div>
  </div>;
}
