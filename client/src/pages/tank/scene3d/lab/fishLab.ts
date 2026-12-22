/**
 * The fish lab: every kind of fish side by side, out of the tank, under the
 * tank's own light. Driven by the address bar so a screenshot can be repeated
 * exactly.
 *
 *   /lab.html?view=fish&mode=tails&yaw=35&t=1.2
 *     mode      samples (the lab's 14 fish, the default) | bodies (one of each shape)
 *               | tails (every body × tail) | patterns (every body × pattern) | ills (every body × symptom)
 *               | shimmer (every body, plain beside pearly)
 *     body      keep only these body shapes, e.g. body=koi or body=koi,betta
 *     fin, pattern, shimmer (1|0), primary, secondary, accent (rrggbb)   override every fish's look
 *     disease   ich | fin_rot | bloat on every fish
 *     yaw       degrees the fish are turned on a turntable: 0 = side view, nose right; -90 = nose to the camera; 90 = tail to it
 *     pitch     degrees the camera is raised above the fish (90 = straight down on their backs)
 *     spin      1 = keep turning the turntable
 *     t         seconds of swimming, then freeze (the same picture every time)
 *     step      with t: each next fish is this many seconds further on, and all share one seed. A film strip of the motion.
 *     still     1 = motion off from the start: the pose a fish holds with reduced motion
 *     beat      tail-beat rate, 0.5 idling to 2.6 darting (default 1)     turn   -1 to 1
 *     light     aqua | sunset | moon        lit   1 | 0        murk   0–1
 *     cols      fish per row                zoom  1 = the whole grid fits
 *     cell      width of a grid cell, 1 = room for a fish side on; less packs head-on views closer
 *     labels    0 hides the names           ghost 1 draws the 2D sprite's outlines over each fish (side view only)
 *     seed      first fish's seed (each next fish adds one)
 */
import { Color, Mesh, NeutralToneMapping, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderer } from "three";

import type { BodyShape, DiseaseCode, FinKind, FishLook, PatternKind } from "../../../../api/types";
import { SHAPES, tailPath } from "../../../../fish/shapes";
import { lightTheme } from "../../tankLogic";
import type { FishActor } from "../contract";
import { createFishActor } from "../fish";
import { Rig } from "../rig";
import { SAMPLES } from "./fixtures";

const BODIES: BodyShape[] = ["guppy", "tetra", "betta", "angel", "goldfish", "koi", "discus", "arowana"];
const FINS: FinKind[] = ["round", "fork", "veil", "spike"];
const PATTERNS: PatternKind[] = ["plain", "stripes", "spots", "patches", "gradient"];
const ILLS: Array<DiseaseCode | null> = [null, "ich", "fin_rot", "bloat"];

/** One colourway per body shape, for the grids that are not about colour. */
const COLOURS: Record<BodyShape, [string, string, string, boolean]> = {
  guppy: ["#ff9f43", "#fff3d6", "#ff5e62", false],
  tetra: ["#5fd3c4", "#e9fff9", "#2f9fb8", false],
  betta: ["#ff6f91", "#ffe3ea", "#d6336c", true],
  angel: ["#8fb8ff", "#eef4ff", "#5a7fe0", false],
  goldfish: ["#ffb347", "#fff3d6", "#ff7d4d", true],
  koi: ["#f4f1ea", "#ff6b4a", "#ffb199", false],
  discus: ["#c9a8ff", "#f5edff", "#9b6dff", true],
  arowana: ["#e8c35a", "#fff4c2", "#b8862b", true],
};

type Entry = { name: string; look: FishLook; disease: DiseaseCode | null };

/** Width and height of one cell of the grid, in world units, for a fish two units long. */
const CELL_SIZE = { width: 2.25, height: 1.5 };
const FISH_SIZE = 2;
/** The fish hang as far from the camera as they would in the tank, so the haze is the tank's too. */
const DISTANCE = 17;

export function mountFishLab(root: HTMLElement, params: URLSearchParams) {
  const number = (name: string, fallback: number) => {
    const value = Number(params.get(name));
    return params.has(name) && Number.isFinite(value) ? value : fallback;
  };
  const hex = (name: string) => (/^[0-9a-f]{6}$/i.test(params.get(name) ?? "") ? `#${params.get(name)}` : null);

  // --- Which fish
  const mode = params.get("mode") ?? "samples";
  const base = (body: BodyShape, pattern: PatternKind, fin: FinKind): FishLook => {
    const [primary, secondary, accent, shimmer] = COLOURS[body];
    return { body, pattern, fin, primary, secondary, accent, shimmer };
  };
  let entries: Entry[] = [];
  let columns = 4;
  if (mode === "tails") {
    for (const body of BODIES) for (const fin of FINS) entries.push({ name: `${body} · ${fin}`, look: base(body, "plain", fin), disease: null });
    columns = FINS.length;
  } else if (mode === "patterns") {
    for (const body of BODIES) for (const pattern of PATTERNS) entries.push({ name: `${body} · ${pattern}`, look: base(body, pattern, "round"), disease: null });
    columns = PATTERNS.length;
  } else if (mode === "ills") {
    for (const body of BODIES) for (const disease of ILLS) entries.push({ name: `${body} · ${disease ?? "well"}`, look: base(body, "spots", "veil"), disease });
    columns = ILLS.length;
  } else if (mode === "shimmer") {
    for (const body of BODIES) for (const shimmer of [false, true]) entries.push({ name: `${body} · ${shimmer ? "shimmer" : "plain"}`, look: { ...base(body, "stripes", "fork"), shimmer }, disease: null });
    columns = 4;
  } else if (mode === "bodies") {
    entries = BODIES.map((body, index) => ({ name: body, look: base(body, PATTERNS[index % PATTERNS.length], FINS[index % FINS.length]), disease: null }));
  } else {
    entries = SAMPLES.map((sample) => ({ name: `${sample.name} · ${sample.look.body}`, look: sample.look, disease: sample.disease ?? null }));
    columns = 5;
  }
  const only = (params.get("body") ?? "").split(",").filter(Boolean);
  if (only.length > 0) entries = entries.filter((entry) => only.includes(entry.look.body));
  const fin = params.get("fin") as FinKind | null;
  const pattern = params.get("pattern") as PatternKind | null;
  const disease = params.get("disease") as DiseaseCode | null;
  for (const entry of entries) {
    if (fin && FINS.includes(fin)) entry.look = { ...entry.look, fin };
    if (pattern && PATTERNS.includes(pattern)) entry.look = { ...entry.look, pattern };
    if (params.has("shimmer")) entry.look = { ...entry.look, shimmer: params.get("shimmer") === "1" };
    entry.look = { ...entry.look, primary: hex("primary") ?? entry.look.primary, secondary: hex("secondary") ?? entry.look.secondary, accent: hex("accent") ?? entry.look.accent };
    if (disease && ILLS.includes(disease)) entry.disease = disease;
  }
  columns = Math.max(1, Math.min(entries.length, Math.round(number("cols", columns))));
  const CELL = { width: CELL_SIZE.width * number("cell", 1), height: CELL_SIZE.height };
  const rows = Math.max(1, Math.ceil(entries.length / columns));

  // --- Stage
  root.innerHTML = "";
  root.style.cssText = "position:fixed;inset:0;overflow:hidden";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:absolute;inset:0;pointer-events:none";
  const readout = document.createElement("div");
  readout.style.cssText = "position:absolute;left:10px;top:8px;font:500 11px/1.4 ui-monospace,monospace;color:rgba(236,247,244,.62)";
  root.append(canvas, overlay, readout);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = new Scene();
  const rig = new Rig(scene, renderer);
  rig.set(lightTheme(params.get("light") ?? "aqua"), params.get("lit") !== "0", number("murk", 0), true);

  // Water behind the fish: the tank's own colours, bright above and deep below. It is not lit, only tinted.
  const backdrop = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uTop: { value: new Color() }, uDeep: { value: new Color() } },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() {
          vAt = position.xy;
          gl_Position = vec4(position.xy, 1.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uDeep;
        varying vec2 vAt;
        void main() {
          float up = smoothstep(-1.1, 1.2, vAt.y + 0.25 * (1.0 - dot(vAt, vAt) * 0.5));
          gl_FragColor = vec4(mix(uDeep, uTop, up * up), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);

  const yaw = (number("yaw", 0) * Math.PI) / 180;
  const pitch = (number("pitch", 0) * Math.PI) / 180;
  const firstSeed = number("seed", 1);
  const step = number("step", 0);
  // The grid lies square to the camera, so raising the camera shows every fish from above, not the rows behind one another.
  const centre = new Vector3(0, 0, -2);
  const toCamera = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
  const upward = new Vector3(0, Math.cos(pitch), -Math.sin(pitch));
  const actors: FishActor[] = entries.map((entry, index) => {
    const actor = createFishActor({ look: entry.look, disease: entry.disease, seed: step > 0 ? firstSeed : firstSeed + index, renderer });
    const column = index % columns;
    const row = Math.floor(index / columns);
    actor.object.position.copy(centre).addScaledVector(upward, ((rows - 1) / 2 - row) * CELL.height);
    actor.object.position.x += (column - (columns - 1) / 2) * CELL.width;
    actor.object.scale.setScalar(FISH_SIZE);
    actor.object.rotation.set(0, yaw, 0);
    scene.add(actor.object);
    return actor;
  });

  // --- Camera: no perspective, so every fish in the grid is seen from exactly the same side; raised by `pitch`
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 80);
  const zoom = number("zoom", 1);
  let pixelsPerUnit = 1;
  const frame = () => {
    const width = Math.max(1, root.clientWidth);
    const height = Math.max(1, root.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    const tall = Math.max(rows * CELL.height, (columns * CELL.width) / (width / height)) / zoom;
    pixelsPerUnit = height / tall;
    camera.top = tall / 2;
    camera.bottom = -tall / 2;
    camera.right = (tall / 2) * (width / height);
    camera.left = -camera.right;
    camera.position.copy(centre).addScaledVector(toCamera, DISTANCE);
    camera.up.copy(upward);
    camera.lookAt(centre);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    label();
  };

  // --- Names, and the sprite's outlines for comparing silhouettes
  const point = new Vector3();
  const onScreen = (actor: FishActor, x: number, y: number) => {
    point.set(x, y, 0).applyMatrix4(actor.object.matrixWorld).project(camera);
    return { x: (point.x * 0.5 + 0.5) * root.clientWidth, y: (0.5 - point.y * 0.5) * root.clientHeight };
  };
  const label = () => {
    scene.updateMatrixWorld(true);
    let html = "";
    let ghosts = "";
    actors.forEach((actor, index) => {
      const entry = entries[index];
      const middle = onScreen(actor, 0, 0);
      const right = onScreen(actor, 0.5, 0);
      const up = onScreen(actor, 0, 0.3);
      if (params.get("labels") !== "0") {
        html += `<div style="position:absolute;left:${middle.x.toFixed(1)}px;top:${(middle.y + (CELL.height / 2) * pixelsPerUnit - 4).toFixed(1)}px;transform:translate(-50%,-100%);font:500 11px/1.2 'Be Vietnam Pro',system-ui,sans-serif;color:rgba(236,247,244,.7);white-space:nowrap">${entry.name}</div>`;
      }
      if (params.get("ghost") === "1") {
        const shape = SHAPES[entry.look.body];
        // Sprite (sx, sy) → screen: the centre (100, 60) and the two half-axes, as the camera sees them.
        const a = (right.x - middle.x) / 100;
        const b = (right.y - middle.y) / 100;
        const c = -(up.x - middle.x) / 60;
        const d = -(up.y - middle.y) / 60;
        const e = middle.x - 100 * a - 60 * c;
        const f = middle.y - 100 * b - 60 * d;
        const paths = [shape.body, tailPath(entry.look.fin, shape.tail, shape.tailScale), shape.dorsal, shape.ventral, shape.pectoral, ...(shape.whiskers ?? [])];
        ghosts += `<g transform="matrix(${a} ${b} ${c} ${d} ${e} ${f})">${paths.map((path) => `<path d="${path}"/>`).join("")}</g>`;
      }
    });
    if (ghosts) html += `<svg width="100%" height="100%" style="position:absolute;inset:0" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="0.5">${ghosts}</svg>`;
    overlay.innerHTML = html;
  };

  // --- Loop
  const still = params.get("still") === "1";
  const frozenAt = params.has("t") ? Math.max(0, number("t", 0)) : null;
  const spin = params.get("spin") === "1";
  const pose = { beat: number("beat", 1), turn: number("turn", 0) };
  if (frozenAt !== null && !still) {
    // Swim there in small steps, as the tank would, so eased values settle the same way.
    actors.forEach((actor, index) => {
      const until = frozenAt + index * step;
      for (let time = 0; time < until; time += 1 / 60) actor.update({ dt: Math.min(1 / 60, until - time), ...pose });
    });
  }
  const moving = !still && frozenAt === null;
  let last = 0;
  let turned = yaw;

  frame();
  window.addEventListener("resize", frame);
  renderer.setAnimationLoop((now) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    rig.update(dt);
    const material = backdrop.material;
    material.uniforms.uTop.value.copy(rig.state.mid).lerp(rig.state.top, 0.25).lerp(rig.state.room, 1 - rig.state.lit * 0.85);
    material.uniforms.uDeep.value.copy(rig.state.deep).lerp(rig.state.room, 0.45);
    if (spin) turned += dt * 0.7;
    for (const actor of actors) {
      if (spin) actor.object.rotation.y = turned;
      actor.update({ dt: moving ? dt : 0, ...pose });
    }
    if (spin) label();
    renderer.render(scene, camera);
    let triangles = 0;
    actors[0]?.object.traverse((part) => {
      if (part instanceof Mesh) triangles += (part.geometry.getIndex()?.count ?? 0) / 3;
    });
    readout.textContent = `${actors.length} fish · ${renderer.info.render.calls - 1} draw calls · first fish ${triangles} triangles · ${renderer.info.memory.geometries} geometries · ${renderer.info.memory.textures} textures`;
  });

  Object.assign(window, { lab: { renderer, scene, camera, actors, entries, rig } });
}
