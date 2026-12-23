/**
 * The 3D tank view: one canvas, one loop.
 *
 * It owns the renderer, the keeper's eye, the swim model and the frame loop,
 * and puts the pieces together: the rig lights the box, `env/` fills it and
 * `fish/` supplies the animals. React only tells it what the tank holds
 * (`setSettings`, `setFish`, `setSelected`, `cue`) and where the pointer is.
 *
 * The swim model (`../swim`) stays two-dimensional: it decides where a fish is
 * on the pane and how it feels. This file adds the third axis: each fish keeps
 * a preferred depth, drifts to a new one with every trip, steers around solid
 * ornaments and turns its whole body through the water when it changes
 * direction.
 */
import { CircleGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, MeshStandardMaterial, NeutralToneMapping, Object3D, OneFactor, OneMinusSrcColorFactor, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer, ZeroFactor } from "three";

import type { DiseaseCode, FishLook } from "../../../api/types";
import { layerOf, SCENE, SwimEngine, trait } from "../swim";
import type { SwimmerSpec } from "../swim";
import type { StageCue } from "../useSwimmers";
import { EYE_REACH, EYE_REST, WindowCamera } from "./camera";
import { FLOOR_GLSL, floorHeight, PANE_HEIGHT, SURFACE_Y, TANK_DEPTH, UNIT } from "./contract";
import type { EnvSettings, Environment, EnvironmentFactory, FishActor, FishFactory, TankDims } from "./contract";
import { createEnvironment } from "./env";
import { createFishActor } from "./fish";
import { Rig } from "./rig";

/** A fish in the display tank, as the view needs it. */
export type TankFish = { id: number; look: FishLook; disease: DiseaseCode | null; spec: SwimmerSpec };

/** Where the selected fish is on the stage, in CSS px from the stage's top left corner. */
export type Marker = { x: number; y: number; width: number; height: number };

export type TankViewOptions = {
  canvas: HTMLCanvasElement;
  /** Called after every painted frame with the selected fish's place, or null when none is selected. */
  onFrame?: (marker: Marker | null) => void;
  /** The graphics context is gone for good; show the 2D stage instead. */
  onLost?: () => void;
  /** Stand-ins for the fish and the scenery, used by the lab. */
  factories?: { fish?: FishFactory; env?: EnvironmentFactory };
};

/** Fish are a touch larger than on the 2D stage, to make up for the ones swimming at the back. */
const FISH_SCALE = 1.3;
const MAX_PIXEL_RATIO = 2;
const SHADOW_SLOTS = 40;
const PELLET_SLOTS = 48;

type Entry = {
  id: number;
  actor: FishActor;
  lookKey: string;
  disease: DiseaseCode | null;
  /** Preferred depth, 0 = at the back, 1 = right behind the pane. */
  lane: number;
  /** Which way it swings round: 1 = nose past the pane, -1 = nose past the back wall. */
  side: 1 | -1;
  z: number;
  zGoal: number;
  zSpeed: number;
  /** The swim target this depth was chosen for. */
  trip: number;
  /** Depth held while eating, so the food and the fish stay together. */
  feedZ: number | null;
  yaw: number;
  bank: number;
  placed: boolean;
  /** Last painted place on the stage, for picking. */
  sx: number;
  sy: number;
  sw: number;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

function turnBetween(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class TankView {
  private renderer: WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private scene = new Scene();
  private window = new WindowCamera();
  private rig: Rig;
  private env: Environment;
  private engine = new SwimEngine();
  private fishGroup = new Group();
  private entries = new Map<number, Entry>();
  private makeFish: FishFactory;

  private shadows: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private shadowSpots = new Float32Array(SHADOW_SLOTS * 4);
  private shadowStrength = new Float32Array(SHADOW_SLOTS);
  private pellets: InstancedMesh<SphereGeometry, MeshStandardMaterial>;
  private pelletDepth = new Map<number, number>();

  private dims: TankDims = { halfWidth: 8, depth: TANK_DEPTH };
  private settings: EnvSettings;
  private width = 0;
  private height = 0;
  private ratioCap = MAX_PIXEL_RATIO;
  private slowFrames = 0;

  private motion = true;
  private selectedId: number | null = null;
  private gaze: { x: number; y: number } | null = null;
  private fixedEye: { x: number; y: number } | null = null;
  private time = 0;
  private last = 0;
  private raf = 0;
  private settle = 0;
  private visible = true;
  private disposed = false;
  private watcher: IntersectionObserver;
  private onFrame?: (marker: Marker | null) => void;
  private onLost?: () => void;

  private point = new Vector3();
  private dummy = new Object3D();

  constructor(options: TankViewOptions) {
    this.canvas = options.canvas;
    this.onFrame = options.onFrame;
    this.onLost = options.onLost;
    this.makeFish = options.factories?.fish ?? createFishActor;

    // Throws when the browser has no WebGL, or only a software one: the caller falls back to the 2D stage.
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: "default", failIfMajorPerformanceCaveat: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    // Keeps a fish's own colours close to what its genes say, where filmic curves would wash them out.
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;

    this.settings = { light: "aqua", lit: true, plants: "kelp", toy: "hoop", murk: 0, bubbles: false, airPump: 0, heater: "none", filterClogged: false };
    this.rig = new Rig(this.scene, this.renderer);
    this.env = (options.factories?.env ?? createEnvironment)({ renderer: this.renderer, dims: this.dims, settings: this.settings });
    this.shadows = this.buildShadows();
    this.pellets = this.buildPellets();
    this.scene.add(this.env.object, this.shadows, this.fishGroup, this.pellets);

    this.canvas.addEventListener("webglcontextlost", this.handleLost);
    document.addEventListener("visibilitychange", this.handleVisibility);
    this.watcher = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1]?.isIntersecting ?? true;
      this.wake();
    });
    this.watcher.observe(this.canvas);
  }

  // ---------------------------------------------------------------- Inputs

  /** The stage's size in CSS px. */
  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    this.dims = { halfWidth: (PANE_HEIGHT / 2) * (width / height), depth: TANK_DEPTH };
    this.window.setDims(this.dims);
    this.rig.setDims(this.dims);
    this.env.setDims(this.dims);
    this.shadows.material.uniforms.uDepth.value = this.dims.depth;
    this.engine.setView(SCENE.width / 2 - this.dims.halfWidth * UNIT, SCENE.width / 2 + this.dims.halfWidth * UNIT);
    this.applyPixelRatio();
    this.wake();
  }

  setSettings(settings: EnvSettings) {
    const first = this.time === 0 && this.last === 0;
    this.settings = settings;
    this.rig.set(settings.light, settings.lit, settings.murk, first);
    this.env.setSettings(settings);
    this.wake();
  }

  setFish(list: TankFish[]) {
    const seen = new Set<number>();
    for (const fish of list) {
      seen.add(fish.id);
      const lookKey = JSON.stringify(fish.look);
      let entry = this.entries.get(fish.id);
      if (entry && entry.lookKey !== lookKey) {
        this.fishGroup.remove(entry.actor.object);
        entry.actor.dispose();
        entry.actor = this.makeFish({ look: fish.look, disease: fish.disease, seed: fish.id, renderer: this.renderer });
        entry.lookKey = lookKey;
        entry.disease = fish.disease;
        this.fishGroup.add(entry.actor.object);
      }
      if (!entry) {
        const actor = this.makeFish({ look: fish.look, disease: fish.disease, seed: fish.id, renderer: this.renderer });
        entry = { id: fish.id, actor, lookKey, disease: fish.disease, lane: layerOf(fish.id), side: trait(fish.id, 11) < 0.72 ? 1 : -1, z: 0, zGoal: 0, zSpeed: 0, trip: NaN, feedZ: null, yaw: 0, bank: 0, placed: false, sx: 0, sy: 0, sw: 0 };
        this.entries.set(fish.id, entry);
        this.fishGroup.add(actor.object);
      }
      if (entry.disease !== fish.disease) {
        entry.disease = fish.disease;
        entry.actor.setDisease(fish.disease);
      }
    }
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      this.fishGroup.remove(entry.actor.object);
      entry.actor.dispose();
      this.entries.delete(id);
    }
    this.engine.sync(list.map((fish) => fish.spec));
    if (!this.motion) this.stand();
    this.wake();
  }

  setSelected(id: number | null) {
    this.selectedId = id;
    this.wake();
  }

  /** Off for `prefers-reduced-motion`: the fish hold a still arrangement and nothing moves by itself. */
  setMotion(on: boolean) {
    if (this.motion === on) return;
    this.motion = on;
    if (!on) this.stand();
    this.wake();
  }

  /** Act out a feeding or a play session. */
  cue(cue: StageCue) {
    if (!this.motion) return;
    if (cue.kind === "feed") {
      this.engine.feed(cue.ids);
    } else if (cue.ids.length > 0) {
      const spot = this.env.toySpot();
      this.engine.play(cue.ids[0], SCENE.width / 2 + spot.x * UNIT, SCENE.height / 2 - spot.y * UNIT);
    }
    this.wake();
  }

  /** Where the keeper is looking from: the pointer's place on the stage, 0–1 on both axes, or null when it left. */
  look(x: number | null, y: number | null) {
    this.gaze = x === null || y === null ? null : { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    // With motion off the eye stays at rest, so there is nothing new to paint.
    if (this.motion) this.wake();
  }

  /** The fish at a point of the stage (CSS px), nearest the pane first. */
  pick(x: number, y: number): number | null {
    let best: Entry | null = null;
    for (const entry of this.entries.values()) {
      if (!entry.placed) continue;
      if (Math.abs(x - entry.sx) > Math.max(22, entry.sw * 0.42) || Math.abs(y - entry.sy) > Math.max(22, entry.sw * 0.27)) continue;
      if (!best || entry.z > best.z) best = entry;
    }
    return best ? best.id : null;
  }

  /** Lab only: hold the eye at a fixed offset from its rest, in world units. */
  holdEye(offset: { x: number; y: number } | null) {
    this.fixedEye = offset;
    this.wake();
  }

  /** Lab only: let the tank live for a while without painting it, so a screenshot shows fish mid-swim. */
  advance(seconds: number) {
    const step = 1 / 30;
    for (let elapsed = 0; elapsed < seconds; elapsed += step) {
      this.time += step;
      this.engine.step(step);
      this.place(step);
    }
    this.wake();
  }

  dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.raf);
    this.watcher.disconnect();
    document.removeEventListener("visibilitychange", this.handleVisibility);
    this.canvas.removeEventListener("webglcontextlost", this.handleLost);
    for (const entry of this.entries.values()) entry.actor.dispose();
    this.entries.clear();
    this.env.dispose();
    this.rig.dispose();
    this.shadows.geometry.dispose();
    this.shadows.material.dispose();
    this.pellets.geometry.dispose();
    this.pellets.material.dispose();
    this.renderer.dispose();
    // Browsers keep only a handful of live contexts; hand this one back at once (unless the browser already took it).
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
  }

  // ------------------------------------------------------------------ Loop

  private handleVisibility = () => this.wake();

  private handleLost = (event: Event) => {
    event.preventDefault();
    if (this.disposed) return;
    window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.onLost?.();
  };

  /** Paint again: something changed, or the stage came back into view. */
  private wake() {
    this.settle = 1.2;
    if (this.raf || this.disposed || !this.visible || document.hidden || this.height === 0) return;
    this.last = 0;
    this.raf = window.requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.disposed) return;
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.05) : 0;
    this.last = now;
    const moving = this.motion;

    if (moving) {
      this.time += dt;
      this.engine.step(dt);
    }
    this.rig.update(dt);
    const eyeMoving = this.stepEye(dt);
    this.place(moving ? dt : 0);
    this.env.update({ time: this.time, dt: moving ? dt : 0, motion: moving, rig: this.rig.state, eye: this.window.eye });
    this.renderer.render(this.scene, this.window.camera);
    this.report();
    if (moving) this.watchSpeed(dt);

    // With motion off the loop only runs while something is still easing into place.
    this.settle = Math.max(0, this.settle - dt);
    const busy = moving || this.settle > 0 || this.rig.settling || eyeMoving;
    if (busy && this.visible && !document.hidden) this.raf = window.requestAnimationFrame(this.frame);
  };

  /** Lower the resolution a step if the device cannot keep up. */
  private watchSpeed(dt: number) {
    this.slowFrames = dt > 0.034 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < 90 || this.ratioCap <= 1) return;
    this.slowFrames = 0;
    this.ratioCap = Math.max(1, this.ratioCap - 0.5);
    this.applyPixelRatio();
  }

  private applyPixelRatio() {
    if (this.width === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.ratioCap));
    this.renderer.setSize(this.width, this.height, false);
  }

  private stepEye(dt: number): boolean {
    const reach = EYE_REACH.x * Math.min(1, this.dims.halfWidth / 8);
    let x = EYE_REST.x;
    let y = EYE_REST.y;
    if (this.fixedEye) {
      x += this.fixedEye.x;
      y += this.fixedEye.y;
    } else if (this.motion && this.gaze) {
      x += (this.gaze.x - 0.5) * 2 * reach;
      y += (0.5 - this.gaze.y) * 2 * EYE_REACH.y;
    } else if (this.motion) {
      // Nobody is looking around: the view breathes a little, enough to show the depth.
      x += Math.sin(this.time * 0.17) * reach * 0.22;
      y += Math.sin(this.time * 0.11 + 1.3) * 0.18;
    }
    const eye = this.window.eye;
    const ease = this.fixedEye || dt <= 0 ? 1 : 1 - Math.exp(-dt * 4.5);
    const nextX = eye.x + (x - eye.x) * ease;
    const nextY = eye.y + (y - eye.y) * ease;
    const moving = Math.abs(x - nextX) > 0.002 || Math.abs(y - nextY) > 0.002;
    this.window.setEye(nextX, nextY);
    return moving;
  }

  // ----------------------------------------------------------------- Fish

  /** The still arrangement used when motion is off. */
  private stand() {
    this.engine.arrange();
    for (const entry of this.entries.values()) entry.placed = false;
  }

  private depthRange(size: number): [number, number] {
    const back = -(this.dims.depth - 0.9 - size * 0.18);
    const front = -(0.75 + size * 0.22);
    return back < front ? [back, front] : [front, front];
  }

  /** Move every fish, its shadow and the food to where the swim model has them. */
  private place(dt: number) {
    const { dims } = this;
    const { lit, murk } = this.rig.state;
    const obstacles = this.env.obstacles();
    const toy = this.env.toySpot();
    const eyeZ = this.window.eye.z;
    const pxPerUnit = this.height / PANE_HEIGHT;
    let shadowCount = 0;

    for (const body of this.engine.swimmers) {
      const entry = this.entries.get(body.id);
      if (!entry) continue;
      const size = (body.size / UNIT) * FISH_SCALE;
      const extent = entry.actor.extent;
      const x = (body.x - SCENE.width / 2) / UNIT;
      let y = (SCENE.height / 2 - (body.y + body.bob)) / UNIT;
      const [back, front] = this.depthRange(size);
      const errand = body.errand?.kind;

      // --- Depth
      let mood = 0;
      if (body.mood === "hungry") mood = 0.28;
      else if (body.mood === "skittish") mood = -0.3;
      const home = clamp(entry.lane + mood, 0, 1);
      if (!entry.placed || dt <= 0) {
        entry.z = entry.zGoal = lerp(back, front, home);
        entry.zSpeed = 0;
        entry.trip = body.tx;
        entry.feedZ = null;
      } else {
        if (body.tx !== entry.trip) {
          entry.trip = body.tx;
          entry.zGoal = lerp(back, front, clamp(home + (Math.random() - 0.5) * 0.9, 0, 1));
        }
        let goal = entry.zGoal;
        if (errand === "feed") {
          entry.feedZ ??= clamp(entry.z, back, front);
          goal = entry.feedZ;
        } else {
          entry.feedZ = null;
          if (errand === "play") {
            goal = toy.z;
          } else {
            for (const obstacle of obstacles) {
              if (Math.abs(x - obstacle.x) > obstacle.radius + size * 0.5 + 0.5 || y - size * extent.height * 0.5 > obstacle.top) continue;
              const gap = obstacle.radius + size * extent.thickness * 0.5 + 0.3;
              if (Math.abs(goal - obstacle.z) >= gap) continue;
              const behind = entry.z < obstacle.z && obstacle.z - gap > back;
              goal = behind ? obstacle.z - gap : obstacle.z + gap;
            }
          }
          goal = clamp(goal, back, front);
        }
        const hurry = errand ? 1.9 : 1;
        entry.zSpeed += ((goal - entry.z) * 2.4 * hurry - entry.zSpeed * 2.7) * dt;
        entry.zSpeed = clamp(entry.zSpeed, -1.2 * hurry, 1.2 * hurry);
        entry.z += entry.zSpeed * dt;
      }
      const z = entry.z;

      // --- Keep clear of the sand and the surface
      const ground = floorHeight(x, z, dims);
      const half = size * extent.height * 0.5;
      y = Math.min(SURFACE_Y - half * 0.8 - 0.06, Math.max(ground + half + 0.08, y));

      // --- Heading: the swim model's flip becomes a real turn of the body
      const flip = clamp(body.flip, -1, 1);
      const swing = Math.sqrt(1 - flip * flip) * entry.side;
      const drift = clamp((entry.zSpeed * UNIT) / (Math.abs(body.vx) + 70), -0.5, 0.5);
      const wantYaw = Math.atan2(-(swing + drift * (1 - Math.abs(swing))), flip);
      let turnRate = 0;
      if (!entry.placed || dt <= 0) {
        entry.yaw = wantYaw;
        entry.bank = 0;
      } else {
        const diff = turnBetween(entry.yaw, wantYaw);
        const change = diff * Math.min(1, dt * 10);
        entry.yaw += change;
        turnRate = change / dt;
        entry.bank += (clamp(-turnRate * 0.07, -0.3, 0.3) - entry.bank) * Math.min(1, dt * 5);
      }

      const object = entry.actor.object;
      object.position.set(x, y, z);
      object.rotation.set(entry.bank, entry.yaw, (-body.pitch * Math.PI) / 180, "YZX");
      object.scale.setScalar(size);
      entry.actor.update({ dt, beat: body.beat, turn: clamp(turnRate / 5, -1, 1) });
      entry.placed = true;

      // --- Where it is on the stage, for picking and for the name tag
      this.point.set(x, y, z).project(this.window.camera);
      entry.sx = (this.point.x * 0.5 + 0.5) * this.width;
      entry.sy = (0.5 - this.point.y * 0.5) * this.height;
      entry.sw = size * pxPerUnit * (eyeZ / (eyeZ - z));

      // --- A soft shadow on the sand below
      if (shadowCount < SHADOW_SLOTS) {
        const lift = y - ground;
        const spread = 1 + lift * 0.07;
        const along = Math.abs(Math.cos(entry.yaw));
        const at = shadowCount * 4;
        this.shadowSpots[at] = clamp(x - lift * 0.04, -dims.halfWidth + 0.2, dims.halfWidth - 0.2);
        this.shadowSpots[at + 1] = Math.max(-dims.depth + 0.3, z - lift * 0.16);
        this.shadowSpots[at + 2] = size * extent.length * (0.2 + 0.3 * along) * spread;
        this.shadowSpots[at + 3] = size * (extent.thickness * 0.9 + extent.length * 0.3 * (1 - along)) * spread;
        this.shadowStrength[shadowCount] = 0.5 * lit * (1 - murk * 0.75) * clamp(1.15 - lift / 6.5, 0.16, 1);
        shadowCount += 1;
      }
    }

    const geometry = this.shadows.geometry;
    geometry.instanceCount = shadowCount;
    geometry.attributes.aSpot.needsUpdate = true;
    geometry.attributes.aStrength.needsUpdate = true;

    this.placePellets();
  }

  private placePellets() {
    const { dims, dummy } = this;
    let count = 0;
    const alive = new Set<number>();
    for (const pellet of this.engine.pellets) {
      if (pellet.gone || !pellet.visible || count >= PELLET_SLOTS) continue;
      alive.add(pellet.id);
      let z = this.pelletDepth.get(pellet.id);
      if (z === undefined) {
        const owner = this.entries.get(pellet.owner);
        z = owner ? (owner.feedZ ?? owner.z) : -dims.depth / 2;
        this.pelletDepth.set(pellet.id, z);
      }
      const x = (pellet.x - SCENE.width / 2) / UNIT;
      const y = Math.max(floorHeight(x, z, dims) + 0.05, (SCENE.height / 2 - pellet.y) / UNIT);
      dummy.position.set(x, y, z);
      dummy.updateMatrix();
      this.pellets.setMatrixAt(count, dummy.matrix);
      count += 1;
    }
    this.pellets.count = count;
    this.pellets.instanceMatrix.needsUpdate = true;
    if (this.pelletDepth.size > alive.size) {
      for (const id of this.pelletDepth.keys()) if (!alive.has(id)) this.pelletDepth.delete(id);
    }
  }

  private report() {
    if (!this.onFrame) return;
    const entry = this.selectedId === null ? undefined : this.entries.get(this.selectedId);
    if (!entry || !entry.placed) {
      this.onFrame(null);
      return;
    }
    const facing = Math.abs(Math.cos(entry.yaw));
    this.onFrame({ x: entry.sx, y: entry.sy, width: entry.sw * (0.62 + 0.44 * facing), height: entry.sw * 0.66 });
  }

  // --------------------------------------------------------------- Pieces

  /**
   * One soft dark patch per fish, laid on the sand by the same height function
   * that shapes it. It darkens what is under it instead of painting over it.
   */
  private buildShadows(): Mesh<InstancedBufferGeometry, ShaderMaterial> {
    const disc = new CircleGeometry(1, 28);
    const geometry = new InstancedBufferGeometry();
    geometry.index = disc.index;
    geometry.setAttribute("position", disc.getAttribute("position"));
    geometry.setAttribute("aSpot", new InstancedBufferAttribute(this.shadowSpots, 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute("aStrength", new InstancedBufferAttribute(this.shadowStrength, 1).setUsage(DynamicDrawUsage));
    geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      uniforms: { uDepth: { value: this.dims.depth } },
      vertexShader: /* glsl */ `
        attribute vec4 aSpot;
        attribute float aStrength;
        uniform float uDepth;
        varying vec2 vAt;
        varying float vStrength;
        ${FLOOR_GLSL}
        void main() {
          vAt = position.xy;
          vStrength = aStrength;
          vec2 ground = aSpot.xy + position.xy * aSpot.zw;
          ground.y = min(ground.y, -0.02);
          vec3 world = vec3(ground.x, floorHeight(ground, uDepth) + 0.025, ground.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying float vStrength;
        void main() {
          float fall = 1.0 - smoothstep(0.15, 1.0, length(vAt));
          gl_FragColor = vec4(vec3(vStrength * fall * fall), 1.0);
        }
      `,
      // The disc is laid flat from the xy plane, which turns its faces downward.
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: OneMinusSrcColorFactor,
      // Leave the canvas opaque: without this the patch would also thin out its alpha.
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  private buildPellets(): InstancedMesh<SphereGeometry, MeshStandardMaterial> {
    const mesh = new InstancedMesh(new SphereGeometry(0.055, 10, 8), new MeshStandardMaterial({ color: "#f2a35e", roughness: 0.7, metalness: 0 }), PELLET_SLOTS);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    return mesh;
  }
}
