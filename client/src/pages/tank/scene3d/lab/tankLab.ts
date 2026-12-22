/**
 * The tank lab: the 3D view on its own, with no server and no React, driven
 * by the address bar so a screenshot can be repeated exactly.
 *
 *   /lab.html?n=8&light=sunset&plants=coral&toy=castle&murk=0.4&lit=0
 *     n        fish in the tank (0–14)
 *     light    aqua | sunset | moon        lit      1 | 0
 *     plants   kelp | coral | lotus        toy      hoop | castle | chest
 *     murk     0–1                         bubbles  1 | 0
 *     air      0–2 (air pump level)        heater   none | holding | heating
 *     clog     1 = clogged filter
 *     w, ratio stage width in px and its shape (default 16/10; try 4/3)
 *     eye      "x,y" holds the eye at that offset from its rest, in world units
 *     warm     seconds the tank lives before the first frame (default 8)
 *     still    1 = freeze after warming up (as with reduced motion)
 *     select   id of the selected fish     cue      feed | play (acted out after warming up)
 *     fish, env  "stub" swaps in the plain stand-ins from stubs.ts
 */
import type { EnvSettings } from "../contract";
import { TankView } from "../view";
import { lightTheme, plantTheme, toyTheme } from "../../tankLogic";
import { labFish } from "./fixtures";
import { createStubEnvironment, createStubFish } from "./stubs";

export function mountTankLab(root: HTMLElement, params: URLSearchParams) {
  const number = (name: string, fallback: number) => {
    const value = Number(params.get(name));
    return params.has(name) && Number.isFinite(value) ? value : fallback;
  };
  const [ratioW, ratioH] = (params.get("ratio") ?? "16/10").split("/").map(Number);
  const width = number("w", Math.min(1180, window.innerWidth - 32));
  const height = Math.round((width * (ratioH || 10)) / (ratioW || 16));

  root.innerHTML = "";
  const stage = document.createElement("div");
  stage.style.cssText = `position:relative;width:${width}px;height:${height}px;margin:16px auto;border-radius:22px;overflow:hidden;background:#083f5a;touch-action:pan-y;user-select:none`;
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  const ring = document.createElement("div");
  ring.style.cssText = "position:absolute;top:0;left:0;border:1.5px solid rgba(236,247,244,.72);border-radius:50%;pointer-events:none;visibility:hidden";
  const tag = document.createElement("div");
  tag.style.cssText = "position:absolute;top:0;left:0;padding:3px 10px;border-radius:999px;background:rgba(6,28,38,.76);color:#ecf7f4;font:600 12px/1.4 'Be Vietnam Pro',system-ui,sans-serif;white-space:nowrap;pointer-events:none;visibility:hidden";
  stage.append(canvas, ring, tag);
  root.append(stage);

  const fish = labFish(number("n", 8));
  let selected: number | null = params.has("select") ? number("select", 1) : null;

  const view = new TankView({
    canvas,
    factories: { fish: params.get("fish") === "stub" ? createStubFish : undefined, env: params.get("env") === "stub" ? createStubEnvironment : undefined },
    onFrame(marker) {
      if (!marker) {
        ring.style.visibility = tag.style.visibility = "hidden";
        return;
      }
      ring.style.visibility = tag.style.visibility = "visible";
      ring.style.width = `${marker.width.toFixed(1)}px`;
      ring.style.height = `${marker.height.toFixed(1)}px`;
      ring.style.transform = `translate3d(${(marker.x - marker.width / 2).toFixed(1)}px,${(marker.y - marker.height / 2).toFixed(1)}px,0)`;
      tag.textContent = fish.find((entry) => entry.id === selected)?.name ?? "";
      tag.style.transform = `translate3d(${marker.x.toFixed(1)}px,${(marker.y - marker.height / 2 - 8).toFixed(1)}px,0) translate(-50%,-100%)`;
    },
  });

  const heater = params.get("heater");
  const settings: EnvSettings = {
    light: lightTheme(params.get("light") ?? "aqua"),
    lit: params.get("lit") !== "0",
    plants: plantTheme(params.get("plants") ?? "kelp"),
    toy: toyTheme(params.get("toy") ?? "hoop"),
    murk: number("murk", 0),
    bubbles: params.get("bubbles") !== "0",
    airPump: number("air", 1),
    heater: heater === "none" || heater === "holding" ? heater : "heating",
    filterClogged: params.get("clog") === "1",
  };

  view.resize(width, height);
  view.setSettings(settings);
  view.setFish(fish);
  view.setSelected(selected);
  if (params.has("eye")) {
    const [x, y] = (params.get("eye") ?? "0,0").split(",").map(Number);
    view.holdEye({ x: x || 0, y: y || 0 });
  }
  view.advance(number("warm", 8));
  const cue = params.get("cue");
  if (cue === "feed") view.cue({ seq: 1, kind: "feed", ids: fish.map((entry) => entry.id) });
  if (cue === "play") view.cue({ seq: 1, kind: "play", ids: [selected ?? 1] });
  if (cue) view.advance(number("after", 2.5));
  if (params.get("still") === "1") view.setMotion(false);

  const place = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, box };
  };
  stage.addEventListener("pointermove", (event) => {
    const { x, y, box } = place(event);
    view.look(x / box.width, y / box.height);
    stage.style.cursor = view.pick(x, y) === null ? "" : "pointer";
  });
  stage.addEventListener("pointerleave", () => view.look(null, null));
  stage.addEventListener("click", (event) => {
    const { x, y } = place(event);
    const id = view.pick(x, y);
    if (id === null) return;
    selected = id;
    view.setSelected(id);
  });

  Object.assign(window, { lab: { view, fish, settings } });
}
