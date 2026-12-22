/**
 * The 3D tank: what its parts agree on.
 *
 * The tank is a glass box behind the stage. Its front pane is the stage
 * itself; the keeper looks through it into water that really has depth.
 *
 * World space
 *   1 unit = 100 units of the swim model's scene (see `../swim`).
 *   Origin: the middle of the front pane. +x right, +y up, -z into the tank.
 *   The front pane is 10 units tall (y from -5 to 5) and as wide as the stage
 *   makes it; the water surface sits at `SURFACE_Y` and the sand follows
 *   `floorHeight`, rising toward the back the way aquascapers bank it.
 *
 * Three parts meet here:
 *   view.ts   owns the renderer, the camera, the swim model and the loop
 *   fish/     builds one fish (a `FishActor`) from its look
 *   env/      builds everything else in the box (an `Environment`)
 * and all three are lit by the one `Rig` in rig.ts.
 */
import type { Color, Object3D, WebGLRenderer } from "three";

import type { DiseaseCode, FishLook } from "../../../api/types";
import { SCENE } from "../swim";
import type { LightTheme, PlantTheme, ToyTheme } from "../tankLogic";

/** Scene units per world unit. */
export const UNIT = 100;
/** Height of the front pane in world units. */
export const PANE_HEIGHT = SCENE.height / UNIT;
/** The water surface, in world y. */
export const SURFACE_Y = (SCENE.height / 2 - SCENE.surface) / UNIT;
/** How far back the tank goes. */
export const TANK_DEPTH = 7;
/** Sand height at the front pane and at the back wall, before dunes. */
export const FLOOR_FRONT_Y = -4.55;
export const FLOOR_BACK_Y = -3.35;

/** The box the water fills. Only the width changes: a narrow stage shows a narrower tank. */
export type TankDims = {
  /** Half the tank's width: the side walls stand at x = ±halfWidth. */
  halfWidth: number;
  /** The back wall stands at z = -depth. */
  depth: number;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Height of the sand at a point of the floor. The sand mesh, the fish, their
 * shadows, the plants and the food all use this one function, so nothing
 * floats above the sand or sinks into it.
 */
export function floorHeight(x: number, z: number, dims: TankDims): number {
  const back = clamp01(-z / dims.depth);
  const bank = FLOOR_FRONT_Y + (FLOOR_BACK_Y - FLOOR_FRONT_Y) * back * back * (3 - 2 * back);
  const dunes = 0.13 * Math.sin(x * 0.9 + z * 0.6) * Math.cos(z * 1.1 - x * 0.35) + 0.05 * Math.sin(x * 2.3 - z * 1.7);
  return bank + dunes * (0.3 + 0.7 * back);
}

/** `floorHeight` for shaders: `floorHeight(vec2(x, z), depth)`. Keep it in step with the function above. */
export const FLOOR_GLSL = /* glsl */ `
  float floorHeight(vec2 p, float depth) {
    float back = clamp(-p.y / depth, 0.0, 1.0);
    float bank = ${FLOOR_FRONT_Y.toFixed(3)} + ${(FLOOR_BACK_Y - FLOOR_FRONT_Y).toFixed(3)} * back * back * (3.0 - 2.0 * back);
    float dunes = 0.13 * sin(p.x * 0.9 + p.y * 0.6) * cos(p.y * 1.1 - p.x * 0.35) + 0.05 * sin(p.x * 2.3 - p.y * 1.7);
    return bank + dunes * (0.3 + 0.7 * back);
  }
`;

// --------------------------------------------------------------------- Light

/**
 * The light and water the whole tank shares, already eased: read these every
 * frame instead of the raw settings and every part fades together.
 */
export type RigState = {
  /** 0 = lamp off, 1 = lamp on. */
  lit: number;
  /** 0 = clear water, 1 = as dirty as it gets. */
  murk: number;
  /** The lamp's colour. */
  key: Color;
  /** Water colour near the surface, at mid depth and in the deep. */
  top: Color;
  mid: Color;
  deep: Color;
  /** Light shafts, caustics and other things made of light. */
  ray: Color;
  /** What distance fades to (the scene's fog colour). */
  haze: Color;
  /** The dim room around the tank. */
  room: Color;
};

// ---------------------------------------------------------------------- Fish

/** What the swim model says about one fish this frame. */
export type FishPose = {
  /** Seconds since the last frame. 0 when motion is off. */
  dt: number;
  /** Tail-beat rate: 0.5 idling, 1 an easy cruise, up to 2.6 when darting. */
  beat: number;
  /** -1 to 1: how hard the fish is turning. Positive swings the nose toward -z before any rotation (its yaw is growing). */
  turn: number;
};

/**
 * One fish, ready to be placed in the tank.
 *
 * It is modelled in the space of the 2D sprite so both renderers draw the
 * same animal: sprite point (sx, sy) on the 200 × 120 canvas of
 * `fish/shapes.ts` sits at local ((sx - 100) / 200, (60 - sy) / 200, 0).
 * So the nose points to +x, the back to +y, the whole sprite is 1 unit wide
 * and the body is symmetric about the plane z = 0. The view scales, turns and
 * moves `object`; the actor only animates itself (tail, fins, body wave).
 */
export type FishActor = {
  object: Object3D;
  /** Rough size of the animal in local units, fins included: for shadows and for picking. */
  extent: { length: number; height: number; thickness: number };
  update(pose: FishPose): void;
  setDisease(disease: DiseaseCode | null): void;
  dispose(): void;
};

export type FishActorOptions = {
  look: FishLook;
  disease: DiseaseCode | null;
  /** Stable per fish (its id): vary anything that should differ between two fish of one look. */
  seed: number;
  renderer: WebGLRenderer;
};

export type FishFactory = (options: FishActorOptions) => FishActor;

// --------------------------------------------------------------- Environment

/** Everything about the tank that is not a fish, as the keeper set it up. */
export type EnvSettings = {
  light: LightTheme;
  lit: boolean;
  plants: PlantTheme;
  toy: ToyTheme;
  /** 0 = clear, 1 = as dirty as it gets (from water clarity). */
  murk: number;
  /** Decor bubbles rising from the sand. */
  bubbles: boolean;
  /** 0 = no air pump; 1–2 = an air stone with a stronger column at 2. */
  airPump: number;
  heater: "none" | "holding" | "heating";
  filterClogged: boolean;
};

/** Something solid that fish steer around: an upright cylinder standing on the sand. */
export type Obstacle = { x: number; z: number; radius: number; top: number };

/**
 * The point a playing fish swims back and forth through: the middle of the
 * hoop, or open water just in front of a solid ornament. The line through it
 * along x must be free of obstacles.
 */
export type ToySpot = { x: number; y: number; z: number };

export type EnvFrame = {
  /** Seconds of tank time; stands still when motion is off. */
  time: number;
  dt: number;
  /** False with `prefers-reduced-motion`: nothing may move on its own. */
  motion: boolean;
  rig: RigState;
  /** The eye, in world space (z > 0: in front of the pane). */
  eye: { x: number; y: number; z: number };
};

export type Environment = {
  object: Object3D;
  setDims(dims: TankDims): void;
  setSettings(settings: EnvSettings): void;
  update(frame: EnvFrame): void;
  toySpot(): ToySpot;
  obstacles(): Obstacle[];
  dispose(): void;
};

export type EnvironmentOptions = {
  renderer: WebGLRenderer;
  dims: TankDims;
  settings: EnvSettings;
};

export type EnvironmentFactory = (options: EnvironmentOptions) => Environment;
