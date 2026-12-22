/**
 * Drives the fish in a tank stage.
 *
 * React renders one element per fish (marked with `data-swimmer`); this hook
 * owns their positions. A requestAnimationFrame loop steps the `SwimEngine`
 * and writes transforms straight to the elements, so swimming never causes a
 * React render. The loop stops while the tab is hidden or the stage is off
 * screen, and with `prefers-reduced-motion` the fish are placed once in a
 * still arrangement instead.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { SCENE, SwimEngine } from "./swim";
import type { SwimmerSpec } from "./swim";
import type { ElementSize } from "./useElementSize";

/** Something that just happened to fish in the tank and should be acted out. */
export type StageCue = {
  /** Increases with every cue so the same fish can be fed twice in a row. */
  seq: number;
  kind: "feed" | "play";
  ids: number[];
};

type Options = {
  /** The stage element and its measured size (see `useElementSize`). */
  stageRef: RefObject<HTMLElement | null>;
  size: ElementSize;
  reducedMotion: boolean;
  specs: SwimmerSpec[];
  selectedId: number | null;
  cue: StageCue | null;
  /** Where the ornament stands, in scene units. Must be a stable object. */
  toy: { x: number; y: number };
  /** Class for food pellets, which this hook creates itself. */
  pelletClass: string;
};

type Node = { root: HTMLElement; pose: HTMLElement | null; animations: Animation[]; rate: number };

type View = {
  scale: number;
  left: number;
  width: number;
  height: number;
  nodes: Map<number, Node>;
  pellets: Map<number, HTMLElement>;
  pelletLayer: HTMLElement | null;
  pelletClass: string;
  label: HTMLElement | null;
  labelHalf: number;
  /** Whether the name tag currently sits above its fish. */
  labelAbove: boolean;
  selectedId: number | null;
};

function paint(engine: SwimEngine, view: View) {
  const { scale, left } = view;
  if (!scale) return;

  for (const swimmer of engine.swimmers) {
    const node = view.nodes.get(swimmer.id);
    if (!node) continue;
    const x = (swimmer.x - left) * scale;
    const y = (swimmer.y + swimmer.bob) * scale;
    node.root.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    if (node.pose) node.pose.style.transform = `scaleX(${swimmer.flip.toFixed(3)}) rotate(${swimmer.pitch.toFixed(1)}deg)`;
    if (node.animations.length > 0 && Math.abs(swimmer.beat - node.rate) > 0.1) {
      node.rate = swimmer.beat;
      for (const animation of node.animations) animation.playbackRate = swimmer.beat;
    }

    if (swimmer.id === view.selectedId && view.label) {
      const lift = swimmer.size * scale * 0.33 + 8;
      // Above the fish, unless the tag would cross the waterline: then below it.
      // It only moves back once there is room to spare, so it never flickers between the two.
      const room = y - lift - 26 - SCENE.surface * scale;
      if (view.labelAbove ? room < 0 : room > 22) view.labelAbove = !view.labelAbove;
      const above = view.labelAbove;
      const labelX = Math.min(view.width - view.labelHalf - 10, Math.max(view.labelHalf + 10, x));
      const labelY = above ? y - lift : y + lift;
      view.label.style.transform = `translate3d(${labelX.toFixed(1)}px,${labelY.toFixed(1)}px,0) translate(-50%,${above ? "-100%" : "0"})`;
      view.label.style.visibility = "visible";
    }
  }

  if (view.label && (view.selectedId === null || !view.nodes.has(view.selectedId))) view.label.style.visibility = "hidden";

  const layer = view.pelletLayer;
  if (!layer) return;
  for (const pellet of engine.pellets) {
    let element = view.pellets.get(pellet.id);
    if (pellet.gone) {
      element?.remove();
      view.pellets.delete(pellet.id);
      continue;
    }
    if (!pellet.visible) continue;
    if (!element) {
      element = document.createElement("i");
      element.className = view.pelletClass;
      layer.appendChild(element);
      view.pellets.set(pellet.id, element);
    }
    element.style.transform = `translate3d(${((pellet.x - left) * scale).toFixed(1)}px,${(pellet.y * scale).toFixed(1)}px,0)`;
  }
  if (view.pellets.size > engine.pellets.length) {
    const alive = new Set(engine.pellets.map((pellet) => pellet.id));
    for (const [id, element] of view.pellets) {
      if (alive.has(id)) continue;
      element.remove();
      view.pellets.delete(id);
    }
  }
}

export function useSwimmers({ stageRef, size, reducedMotion, specs, selectedId, cue, toy, pelletClass }: Options): void {
  // The engine, the bound elements and the pellets are only touched inside effects.
  const engineRef = useRef<SwimEngine | null>(null);
  const viewRef = useRef<View | null>(null);
  const pelletsRef = useRef<Map<number, HTMLElement> | null>(null);
  const lastCue = useRef(0);
  const ready = size.height > 0;

  // Bind the model to the elements React just rendered, then paint once so
  // nothing is ever seen at the origin.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !size.height) return;
    const engine = (engineRef.current ??= new SwimEngine());
    const pellets = (pelletsRef.current ??= new Map());
    const scale = size.height / SCENE.height;
    const visible = size.width / scale;
    const left = Math.max(0, SCENE.width / 2 - visible / 2);
    engine.setView(left, SCENE.width / 2 + visible / 2);
    engine.sync(specs);
    if (reducedMotion) engine.arrange();

    const nodes = new Map<number, Node>();
    stage.querySelectorAll<HTMLElement>("[data-swimmer]").forEach((root) => {
      const known = viewRef.current?.nodes.get(Number(root.dataset.swimmer));
      const animations = reducedMotion ? [] : root.getAnimations({ subtree: true });
      nodes.set(Number(root.dataset.swimmer), { root, pose: root.querySelector<HTMLElement>("[data-pose]"), animations, rate: known?.root === root && known.animations.length === animations.length ? known.rate : 1 });
    });
    const label = stage.querySelector<HTMLElement>("[data-name-tag]");
    viewRef.current = {
      scale,
      left,
      width: size.width,
      height: size.height,
      nodes,
      pellets,
      pelletLayer: stage.querySelector<HTMLElement>("[data-pellets]"),
      pelletClass,
      label,
      labelHalf: label ? label.offsetWidth / 2 : 0,
      labelAbove: viewRef.current?.labelAbove ?? true,
      selectedId,
    };
    // A rebuilt node starts at the sprite's default tail rate.
    for (const node of nodes.values()) if (node.rate === 1) for (const animation of node.animations) animation.playbackRate = 1;
    paint(engine, viewRef.current);
  }, [stageRef, specs, size, reducedMotion, selectedId, pelletClass]);

  useEffect(() => {
    if (!ready || reducedMotion) return;
    const stage = stageRef.current;
    const engine = engineRef.current;
    if (!stage || !engine) return;

    let frame = 0;
    let last = 0;
    let running = false;
    let onScreen = true;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      engine.step(dt);
      if (viewRef.current) paint(engine, viewRef.current);
      frame = window.requestAnimationFrame(tick);
    };
    const update = () => {
      const shouldRun = !document.hidden && onScreen;
      if (shouldRun && !running) {
        running = true;
        last = performance.now();
        frame = window.requestAnimationFrame(tick);
      } else if (!shouldRun && running) {
        running = false;
        window.cancelAnimationFrame(frame);
      }
    };

    const watcher = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
      update();
    });
    watcher.observe(stage);
    document.addEventListener("visibilitychange", update);
    update();

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      watcher.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [stageRef, ready, reducedMotion]);

  useEffect(() => {
    if (!cue || cue.seq === lastCue.current) return;
    lastCue.current = cue.seq;
    const engine = engineRef.current;
    if (reducedMotion || !engine) return;
    if (cue.kind === "feed") engine.feed(cue.ids);
    else if (cue.ids.length > 0) engine.play(cue.ids[0], toy.x, toy.y);
  }, [cue, reducedMotion, toy]);

  // Pellets live outside React; take them along when the stage goes away.
  useEffect(() => {
    const pellets = (pelletsRef.current ??= new Map());
    return () => {
      for (const element of pellets.values()) element.remove();
      pellets.clear();
    };
  }, []);
}
