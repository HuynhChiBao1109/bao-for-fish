import { useEffect, useState } from "react";
import type { RefObject } from "react";

export type ElementSize = { width: number; height: number };

/** The element's content box in px, kept up to date. Both are 0 until the first measurement. */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize {
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      setSize((previous) => (Math.abs(previous.width - box.width) < 0.5 && Math.abs(previous.height - box.height) < 0.5 ? previous : { width: box.width, height: box.height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}
