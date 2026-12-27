import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";

/** Przewijany element, który po powrocie do widoku pokazuje to samo miejsce. */
export function useSavedScroll(saved: number, onLeave: (scroll: number) => void): RefObject<HTMLDivElement | null> {
  const scroller = useRef<HTMLDivElement>(null);
  const restore = useEffectEvent(() => {
    if (scroller.current) scroller.current.scrollTop = saved;
  });
  const leave = useEffectEvent(onLeave);
  useLayoutEffect(() => {
    const element = scroller.current;
    restore();
    return () => leave(element?.scrollTop ?? 0);
  }, []);
  return scroller;
}
