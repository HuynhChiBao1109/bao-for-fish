/**
 * The 3D tank on the stage.
 *
 * This component is small and always loaded; the 3D code itself
 * (`scene3d/view` and three.js) is fetched the first time a tank is shown.
 * Until its first frame is painted the stage shows plain lit water, then the
 * tank fades in.
 *
 * React tells the view what the tank holds; the view paints, and after every
 * frame reports where the selected fish is so the ring and the name tag, which
 * are ordinary elements, can follow it without a React render.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import type { EnvSettings } from "./scene3d/contract";
import type { Marker, TankFish, TankView } from "./scene3d/view";
import type { ElementSize } from "./useElementSize";
import type { StageCue } from "./useSwimmers";
import styles from "./stage.module.css";

type Stage3DProps = {
  size: ElementSize;
  reducedMotion: boolean;
  settings: EnvSettings;
  fish: TankFish[];
  selectedId: number | null;
  selectedName: string | null;
  cue: StageCue | null;
  /** Absent on a hands-off stage. */
  onSelect?: (fishId: number) => void;
  /** The 3D tank cannot run here; the caller shows the flat stage instead. */
  onFail: () => void;
};

export default function Stage3D({ size, reducedMotion, settings, fish, selectedId, selectedName, cue, onSelect, onFail }: Stage3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<TankView | null>(null);
  const layout = useRef({ width: 0, tagHalf: 0, tagAbove: true });
  const lastCue = useRef(0);
  const [ready, setReady] = useState(false);
  const fail = useEffectEvent(onFail);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let view: TankView | null = null;
    // A canvas of its own for every mount: a context that was handed back cannot be reused.
    const canvas = document.createElement("canvas");
    canvas.className = styles.canvas;
    host.prepend(canvas);

    const paint = (marker: Marker | null) => {
      if (host.dataset.live !== "true") host.dataset.live = "true";
      const ring = markerRef.current;
      const tag = tagRef.current;
      if (!ring || !tag) return;
      if (!marker) {
        ring.dataset.on = "false";
        tag.style.visibility = "hidden";
        return;
      }
      const state = layout.current;
      ring.dataset.on = "true";
      ring.style.width = `${marker.width.toFixed(1)}px`;
      ring.style.height = `${marker.height.toFixed(1)}px`;
      ring.style.transform = `translate3d(${(marker.x - marker.width / 2).toFixed(1)}px,${(marker.y - marker.height / 2).toFixed(1)}px,0)`;
      // Above the fish, unless the tag would leave the stage: then below it.
      // It only moves back once there is room to spare, so it never flickers between the two.
      const lift = marker.height / 2 + 8;
      const room = marker.y - lift - 30;
      if (state.tagAbove ? room < 0 : room > 22) state.tagAbove = !state.tagAbove;
      const x = Math.min(state.width - state.tagHalf - 10, Math.max(state.tagHalf + 10, marker.x));
      const y = state.tagAbove ? marker.y - lift : marker.y + lift;
      tag.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,${state.tagAbove ? "-100%" : "0"})`;
      tag.style.visibility = "visible";
    };

    import("./scene3d/view")
      .then(({ TankView }) => {
        if (cancelled) return;
        view = new TankView({ canvas, onFrame: paint, onLost: () => fail() });
        viewRef.current = view;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) fail();
      });

    return () => {
      cancelled = true;
      view?.dispose();
      viewRef.current = null;
      canvas.remove();
      delete host.dataset.live;
    };
  }, []);

  // Everything below hands the tank's state to the view, in the order it needs it: size first.
  useEffect(() => {
    layout.current.width = size.width;
    if (ready) viewRef.current?.resize(size.width, size.height);
  }, [ready, size]);

  useEffect(() => {
    if (ready) viewRef.current?.setMotion(!reducedMotion);
  }, [ready, reducedMotion]);

  useEffect(() => {
    if (ready) viewRef.current?.setSettings(settings);
  }, [ready, settings]);

  useEffect(() => {
    if (ready) viewRef.current?.setFish(fish);
  }, [ready, fish]);

  useEffect(() => {
    if (ready) viewRef.current?.setSelected(selectedId);
  }, [ready, selectedId]);

  useEffect(() => {
    if (!ready || !cue || cue.seq === lastCue.current) return;
    lastCue.current = cue.seq;
    viewRef.current?.cue(cue);
  }, [ready, cue]);

  useLayoutEffect(() => {
    layout.current.tagHalf = tagRef.current ? tagRef.current.offsetWidth / 2 : 0;
  }, [selectedName]);

  const at = (event: ReactPointerEvent<HTMLDivElement> | ReactMouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, box };
  };

  return (
    <div
      ref={hostRef}
      className={styles.deep}
      aria-hidden="true"
      onPointerMove={(event) => {
        const view = viewRef.current;
        if (!view) return;
        const { x, y, box } = at(event);
        // Moving the pointer is looking around: the eye follows it.
        view.look(x / box.width, y / box.height);
        if (onSelect && event.pointerType === "mouse") event.currentTarget.style.cursor = view.pick(x, y) === null ? "" : "pointer";
      }}
      onPointerLeave={() => viewRef.current?.look(null, null)}
      onPointerCancel={() => viewRef.current?.look(null, null)}
      onPointerUp={(event) => {
        if (event.pointerType !== "mouse") viewRef.current?.look(null, null);
      }}
      onClick={(event) => {
        if (!onSelect) return;
        const { x, y } = at(event);
        const id = viewRef.current?.pick(x, y);
        if (id != null) onSelect(id);
      }}
    >
      <div ref={markerRef} className={styles.marker} data-on="false">
        <span className={styles.markerRing} />
      </div>
      <div ref={tagRef} className={styles.nameTag}>
        {selectedName}
      </div>
    </div>
  );
}
