/**
 * The planting, by theme. Everything is placed by its distance from a side
 * wall, so the beds follow the walls in when the stage is narrow and the
 * middle of the tank stays open water.
 *
 *   kelp   tall ribbons and leafy stalks in beds at both sides, low growth
 *          along the back, a few dark blades right behind the front corners
 *   coral  branching trees, mounds and tube corals; it stands still
 *   lotus  pads floating on the surface, long stems down to the sand, blooms
 *
 * A whole theme is one mesh: soft plants sway in the vertex shader, driven by
 * the tank's time, so they hold still when motion is off.
 */
import { BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, Vector4 } from "three";

import { floorHeight, SURFACE_Y } from "../contract";
import type { TankDims } from "../contract";
import type { PlantTheme } from "../../tankLogic";
import { Builder } from "./build";
import { curve, ribbon, tube } from "./shapes";
import { clamp, MAX_SHADE, mix, seeded, smooth, tankMaterial } from "./shared";
import type { Shared } from "./shared";

/** A patch of floor the planting must leave free (the ornament, the air stone). */
export type Clearing = { x: number; z: number; radius: number };

export type Plants = {
  object: Group;
  /** Regrows the planting. */
  set(theme: PlantTheme, dims: TankDims, clearings: Clearing[]): void;
  /** Triangles in the current planting, for the budget. */
  triangles(): number;
  dispose(): void;
};

type Palette = { deep: Color; mid: Color; light: Color };

type Bed = {
  builder: Builder;
  random: () => number;
  dims: TankDims;
  clearings: Clearing[];
  /** Shade the pads throw on the sand: x, z, radius, strength. */
  shade: Vector4[];
};

const UP = new Vector3(0, 1, 0);
const tone = new Color();

const palette = (deep: string, mid: string, light: string): Palette => ({ deep: new Color(deep), mid: new Color(mid), light: new Color(light) });

/** Dark at the root, the plant's own green in the middle, pale toward the tip. */
function gradient({ deep, mid, light }: Palette, t: number, out: Color, gain = 1): Color {
  out.copy(deep).lerp(mid, smooth(0, 0.4, t));
  out.lerp(light, smooth(0.45, 1, t) * 0.85);
  return out.multiplyScalar(gain);
}

/** x at a distance from a side wall: `side` is -1 for the left wall, 1 for the right. */
const fromWall = (dims: TankDims, side: number, distance: number) => side * (dims.halfWidth - distance);

const isClear = (bed: Bed, x: number, z: number, margin = 0) => bed.clearings.every((clearing) => Math.hypot(x - clearing.x, z - clearing.z) > clearing.radius + margin);

const rootAt = (bed: Bed, x: number, z: number) => new Vector3(x, floorHeight(x, z, bed.dims) - 0.03, z);

/** How far a vertex leans with the current: nothing at the root, most at the top of a tall plant. */
function swayFrom(rootY: number, phase: number, strength: number, flutter = 0) {
  return (point: Vector3, t: number): readonly number[] => {
    const height = Math.max(0, point.y - rootY);
    return [strength * Math.pow(height / 6, 1.45), phase, flutter * t];
  };
}

// --------------------------------------------------------------------- Kelp

const KELP = {
  ribbon: [palette("#0a2b29", "#15503f", "#2f7a57"), palette("#0c2f22", "#1c5638", "#4b8750"), palette("#08272c", "#114b4e", "#2a7a72")],
  stalk: [palette("#0a2b24", "#1a5239", "#44834f"), palette("#0e301e", "#2a5c33", "#6a9656")],
  sword: [palette("#0b2d22", "#1d5a3a", "#3f8551"), palette("#0b2a2a", "#165248", "#2f8068")],
  far: palette("#0a2c30", "#124649", "#2a6f69"),
  near: palette("#041c1e", "#0a302f", "#15524b"),
};

type BladeOptions = {
  root: Vector3;
  length: number;
  /** How far it leans from upright at the root, and which way. */
  lean: number;
  heading: number;
  width: number;
  colours: Palette;
  phase: number;
  gain?: number;
  strength?: number;
};

/**
 * One long ribbon of a blade. It rises in a slow S, turns about its midrib on
 * the way up, and if it reaches the surface it bends over and lies along it,
 * trailing with the current, the way long grass does in a real tank.
 */
function blade(bed: Bed, { root, length, lean, heading, width, colours, phase, gain = 1, strength = 0.3 }: BladeOptions) {
  const { random } = bed;
  const steps = clamp(Math.round(length * 3.6), 6, 30);
  const reach = length / steps;
  const ceiling = SURFACE_Y - 0.05 - random() * 0.06;
  const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
  const drift = new Vector3(0.95, -0.02, 0.1 + (random() - 0.5) * 0.5).normalize();
  const wander = random() * 6.3;
  const bend = 0.1 + random() * 0.16;
  const spine: Vector3[] = [];
  const at = root.clone();
  const step = new Vector3();
  for (let count = 0; count <= steps; count += 1) {
    const t = count / steps;
    spine.push(at.clone());
    const angle = lean * (0.3 + 1.25 * t) + Math.sin(t * 3.6 + wander) * bend;
    step.copy(out).multiplyScalar(Math.sin(angle)).addScaledVector(UP, Math.cos(angle));
    // Near the surface it turns to lie along it.
    step.lerp(drift, 1 - smooth(0.02, 1.7, ceiling - at.y)).normalize();
    at.addScaledVector(step, reach);
    at.y = Math.min(at.y, ceiling - Math.abs(Math.sin(count * 1.1 + wander)) * 0.03);
  }
  const facing = (random() - 0.5) * 2.2;
  ribbon(bed.builder, {
    spine,
    // A ribbon: much the same width all the way, with a rounded end.
    width: (t) => width * Math.min(1, 0.5 + t * 4) * (1 - 0.22 * t) * (t < 0.9 ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.9) / 0.1, 2)))) + 0.003,
    spread: new Vector3(Math.cos(facing), 0, Math.sin(facing)),
    twist: (0.5 + random() * 1.9) * (random() < 0.5 ? -1 : 1),
    crease: 0.28,
    colour: (t, edge, colour) => gradient(colours, t, colour, gain * (edge > 0.5 ? 0.9 : 1.14)),
    extra: swayFrom(root.y, phase, strength),
  });
}

/** A clump of ribbon grass: blades of mixed length fanning out of one root. */
function clump(bed: Bed, x: number, z: number, length: number, blades: number, colours: Palette, options: { width?: number; gain?: number; spread?: number } = {}) {
  if (!isClear(bed, x, z, 0.2)) return;
  const { random } = bed;
  const { width = 0.07, gain = 1, spread = 0.2 } = options;
  const phase = x * 0.42 + z * 0.2 + random() * 0.9;
  for (let count = 0; count < blades; count += 1) {
    const heading = random() * Math.PI * 2;
    const offset = random() * 0.16;
    const share = count === 0 ? 1 : 0.42 + random() * 0.58;
    blade(bed, {
      root: rootAt(bed, x + Math.cos(heading) * offset, z + Math.sin(heading) * offset * 0.7),
      length: length * share,
      lean: 0.03 + random() * spread,
      heading,
      width: width * (0.75 + random() * 0.5) * (0.7 + 0.3 * share),
      colours,
      phase,
      gain: gain * (0.86 + random() * 0.28),
    });
  }
}

/** A leafy stalk: a thin wandering stem with pointed leaves stepping up it, big near the root and small at the top. */
function stalk(bed: Bed, x: number, z: number, height: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, 0.25)) return;
  const { random } = bed;
  const root = rootAt(bed, x, z);
  const tall = Math.min(height, SURFACE_Y - 0.35 - root.y);
  const phase = x * 0.42 + z * 0.2 + random() * 0.9;
  const sway = swayFrom(root.y, phase, 0.3);
  const steps = clamp(Math.round(tall * 2.4), 5, 16);
  const wander = 0.16 + random() * 0.2;
  const turn = random() * 6.3;
  const tilt = (random() - 0.5) * 0.14;
  const at = (t: number) => new Vector3(root.x + tilt * tall * t * t + Math.sin(t * 2.7 + turn) * wander * Math.pow(t, 0.8), root.y + tall * t, root.z + Math.cos(t * 2.1 + turn * 1.7) * wander * 0.6 * Math.pow(t, 0.8));
  const spine = Array.from({ length: steps + 1 }, (_, step) => at(step / steps));
  tube(bed.builder, { spine, radius: (t) => 0.042 * (1 - 0.72 * t) + 0.008, sides: 4, colour: (t, colour) => gradient(colours, t * 0.7, colour, gain * 0.85), extra: sway, tip: true });

  const leaves = Math.max(4, Math.round(tall / 0.55));
  let heading = random() < 0.5 ? 0 : Math.PI;
  for (let leaf = 0; leaf < leaves; leaf += 1) {
    const t = 0.08 + (leaf / leaves) * 0.9;
    // Leaves alternate round the stem, never quite opposite each other.
    heading += Math.PI * (0.8 + random() * 0.4);
    // They spread mostly along the glass, where their whole length shows.
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading) * 0.55).normalize();
    const length = (1.3 - 0.62 * t) * (0.8 + random() * 0.4) * clamp(tall / 5, 0.6, 1.1);
    const start = at(t);
    const points: Vector3[] = [];
    const point = start.clone();
    const rise = 0.62 + random() * 0.3;
    const segments = 6;
    for (let step = 0; step <= segments; step += 1) {
      points.push(point.clone());
      // It leaves the stem pointing up and out, then droops toward its tip.
      const angle = rise + (step / segments) * (0.75 + random() * 0.1);
      point.addScaledVector(out, (Math.sin(angle) * length) / segments).addScaledVector(UP, (Math.cos(angle) * length) / segments);
    }
    const shade = gain * (0.88 + random() * 0.26);
    const belly = length * (0.19 + random() * 0.05);
    ribbon(bed.builder, {
      spine: points,
      width: (s) => belly * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.62)), 0.85) + 0.006,
      spread: new Vector3().crossVectors(out, UP),
      twist: (random() - 0.5) * 0.7,
      crease: 0.36,
      colour: (s, edge, colour) => gradient(colours, 0.3 + t * 0.35 + s * 0.4, colour, shade * (edge > 0.5 ? 0.92 : 1.12)),
      extra: (vertex, s) => {
        const [reach, , flutter] = sway(vertex, s);
        return [reach, phase, flutter + 0.012 * s * s];
      },
    });
  }
}

/** A tuft of short grass. */
function tuft(bed: Bed, x: number, z: number, height: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, 0.1)) return;
  const { random } = bed;
  const phase = x * 0.42 + z * 0.2 + random() * 0.9;
  const blades = 4 + Math.floor(random() * 4);
  for (let count = 0; count < blades; count += 1) {
    const heading = random() * Math.PI * 2;
    blade(bed, {
      root: rootAt(bed, x + Math.cos(heading) * random() * 0.12, z + Math.sin(heading) * random() * 0.1),
      length: height * (0.45 + random() * 0.55),
      lean: 0.12 + random() * 0.42,
      heading,
      width: 0.035 + random() * 0.02,
      colours,
      phase,
      gain: gain * (0.85 + random() * 0.3),
      strength: 0.5,
    });
  }
}

/** A sword plant: broad pointed leaves on short stalks, arching out of one crown. It gives a bed its body. */
function rosette(bed: Bed, x: number, z: number, size: number, leaves: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, 0.3)) return;
  const { random } = bed;
  const root = rootAt(bed, x, z);
  const phase = x * 0.42 + z * 0.2 + random() * 0.9;
  let heading = random() * 6.3;
  for (let leaf = 0; leaf < leaves; leaf += 1) {
    heading += 2.4 + (random() - 0.5) * 0.6;
    const out = new Vector3(Math.cos(heading), 0, Math.sin(heading) * 0.75).normalize();
    // Inner leaves stand up, outer ones arch over.
    const age = leaf / Math.max(1, leaves - 1);
    const length = size * (0.62 + 0.38 * age) * (0.85 + random() * 0.3);
    const start = 0.1 + age * 0.4 + random() * 0.1;
    const arch = 0.5 + age * 0.55 + random() * 0.2;
    const spine: Vector3[] = [];
    const point = root.clone();
    const segments = 9;
    for (let step = 0; step <= segments; step += 1) {
      spine.push(point.clone());
      const angle = start + Math.pow(step / segments, 1.4) * arch;
      point.addScaledVector(out, (Math.sin(angle) * length) / segments).addScaledVector(UP, (Math.cos(angle) * length) / segments);
    }
    const belly = length * (0.12 + random() * 0.035);
    const shade = gain * (0.86 + random() * 0.28);
    ribbon(bed.builder, {
      spine,
      // A thin stalk for the first quarter, then the blade.
      width: (s) => (s < 0.22 ? 0.016 + (s / 0.22) * 0.012 : belly * Math.pow(Math.sin(Math.PI * Math.pow((s - 0.22) / 0.78, 0.66)), 0.8) + 0.008),
      spread: new Vector3().crossVectors(out, UP),
      twist: (random() - 0.5) * 0.6,
      crease: 0.34,
      colour: (s, edge, colour) => gradient(colours, 0.1 + s * 0.8, colour, shade * (edge > 0.5 ? 0.9 : 1.14)),
      extra: swayFrom(root.y, phase, 0.55, 0.012),
    });
  }
}

function growKelp(bed: Bed) {
  const { dims, random } = bed;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const left = (distance: number) => fromWall(dims, -1, distance);
  const right = (distance: number) => fromWall(dims, 1, distance);

  // Low growth along the back pane: loose drifts of grass, tallest in the corners, with gaps between them.
  const drifts = Math.round(dims.halfWidth * 1.1);
  for (let drift = 0; drift < drifts; drift += 1) {
    const centre = (random() * 2 - 1) * (dims.halfWidth - 0.5);
    const corner = Math.pow(Math.abs(centre) / dims.halfWidth, 2);
    const tufts = 2 + Math.floor(random() * 3 + corner * 2);
    for (let count = 0; count < tufts; count += 1) {
      const aside = (random() - 0.5) * 1.3;
      tuft(bed, clamp(centre + aside, -dims.halfWidth + 0.3, dims.halfWidth - 0.3), -6.75 + random() * 0.55, (0.4 + random() * 0.6 + corner * 1.1) * (1 - Math.abs(aside) * 0.4), KELP.far, 0.9);
    }
  }
  stalk(bed, -dims.halfWidth * 0.2, -6.45, 2.9, KELP.stalk[0], 0.85);
  stalk(bed, dims.halfWidth * 0.52, -6.5, 2.2, KELP.stalk[1], 0.85);
  clump(bed, -dims.halfWidth * 0.31, -6.6, 2.3, 7, KELP.far, { width: 0.05 });
  clump(bed, dims.halfWidth * 0.12, -6.7, 1.3, 6, KELP.far, { width: 0.045 });

  // Sword plants give each bed its body, low at the front of it.
  rosette(bed, left(1.7), -3.3, 2.3, 9, KELP.sword[0]);
  rosette(bed, left(3.0), -4.0, 1.5, 7, KELP.sword[1]);
  rosette(bed, left(0.9), -5.0, 2.7, 8, KELP.sword[1], 0.92);
  rosette(bed, right(1.5), -3.3, 1.9, 8, KELP.sword[0]);
  rosette(bed, right(2.6), -4.6, 1.5, 7, KELP.sword[1]);
  // Under the beds the sand lies in soft shade.
  bed.shade.push(new Vector4(left(1.6), -4.9, 2.7, 0.34), new Vector4(left(1.4), -2.9, 1.9, 0.26), new Vector4(right(1.4), -5.0, 2.4, 0.32), new Vector4(right(1.2), -3.0, 1.6, 0.24));

  // The left bed is the tall one: it carries the picture.
  clump(bed, left(1.9), -6.3, 9.2, 12, KELP.ribbon[2], { gain: 0.9 });
  clump(bed, left(3.0), -6.5, 7.6, 9, KELP.ribbon[0], { gain: 0.9 });
  stalk(bed, left(1.5), -5.0, 6.3, KELP.stalk[0]);
  stalk(bed, left(2.6), -5.7, 4.9, KELP.stalk[1], 0.92);
  clump(bed, left(2.1), -4.3, 5.6, 11, KELP.ribbon[0]);
  clump(bed, left(3.2), -5.3, 3.8, 9, KELP.ribbon[1]);
  stalk(bed, left(0.95), -3.6, 5.2, KELP.stalk[0], 1.05);
  stalk(bed, left(3.5), -4.2, 3.0, KELP.stalk[1]);
  clump(bed, left(1.1), -2.5, 4.4, 10, KELP.ribbon[1], { gain: 1.05 });
  clump(bed, left(2.6), -3.2, 2.5, 8, KELP.ribbon[0]);
  clump(bed, left(0.5), -4.4, 6.6, 8, KELP.ribbon[2]);

  // The right bed is lower and looser.
  clump(bed, right(0.55), -6.2, 8.8, 11, KELP.ribbon[2], { gain: 0.9 });
  stalk(bed, right(2.2), -6.0, 5.4, KELP.stalk[0], 0.92);
  stalk(bed, right(1.3), -5.3, 4.4, KELP.stalk[1]);
  clump(bed, right(1.8), -4.5, 3.7, 10, KELP.ribbon[1]);
  clump(bed, right(3.0), -5.6, 2.8, 8, KELP.ribbon[0]);
  stalk(bed, right(0.85), -3.7, 3.3, KELP.stalk[0], 1.05);
  clump(bed, right(0.5), -4.6, 5.2, 8, KELP.ribbon[2]);
  clump(bed, right(0.95), -2.4, 2.6, 8, KELP.ribbon[0], { gain: 1.05 });

  // Grass at the feet of the beds, to settle them into the sand.
  for (const side of [-1, 1]) {
    for (let count = 0; count < 12; count += 1) {
      // Thickest against the wall, thinning out toward open sand.
      const distance = 0.35 + Math.pow(random(), 1.6) * 2.9;
      tuft(bed, fromWall(dims, side, distance), -2.0 - random() * 4.3, 0.3 + random() * 0.7, pick(KELP.ribbon));
    }
  }

  // Right behind the front corners: a few long dark blades that frame the view.
  clump(bed, left(0.45), -0.55, 9.4, 4, KELP.near, { width: 0.1, spread: 0.07 });
  clump(bed, left(1.1), -0.8, 5.6, 3, KELP.near, { width: 0.09, spread: 0.1 });
  clump(bed, right(0.5), -0.6, 5.4, 3, KELP.near, { width: 0.1, spread: 0.08 });
  tuft(bed, left(0.9), -0.5, 0.9, KELP.near);
  tuft(bed, right(1.0), -0.55, 0.8, KELP.near);
}

// -------------------------------------------------------------------- Coral

const CORAL = {
  tree: [palette("#5a2c3a", "#b25c5d", "#f0a08c"), palette("#55303f", "#a15a6c", "#e5a3a4"), palette("#5d3330", "#b96f54", "#f3b78f")],
  mound: [palette("#3f3344", "#6e5566", "#a78f9b"), palette("#4a3840", "#80605f", "#bfa094")],
  tube: palette("#5a2f33", "#a8594c", "#f1c6a2"),
  fan: [palette("#3a2648", "#75497f", "#c39ac6"), palette("#553622", "#a8743c", "#e6c58b")],
  far: palette("#3c3a55", "#6d5a78", "#a88f9f"),
  near: palette("#1a1220", "#33202f", "#5a3848"),
};

/** One limb of a coral tree, and the limbs that fork from it. With `flat` the forks keep to the plane square to it, as a sea fan's do. */
function limb(bed: Bed, from: Vector3, heading: Vector3, length: number, radius: number, left: number, depth: number, colours: Palette, gain: number, flat: Vector3 | null = null) {
  const { random } = bed;
  const end = from.clone().addScaledVector(heading, length);
  // A slight bow, so no limb is a straight stick.
  const bow = new Vector3(random() - 0.5, (random() - 0.5) * 0.4, random() - 0.5).multiplyScalar(length * 0.28);
  const spine = curve(from, from.clone().lerp(end, 0.33).addScaledVector(bow, 0.6), from.clone().lerp(end, 0.66).add(bow), end, left > 2 ? 3 : left > 0 || flat ? 2 : 3);
  const t0 = 1 - (left + 1) / (depth + 1);
  const t1 = 1 - left / (depth + 1);
  const thin = left > 0 ? 0.76 : 0.62;
  tube(bed.builder, {
    spine,
    radius: (t) => radius * (1 - (1 - thin) * t),
    // A fan's limbs are thin enough to get away with fewer sides.
    sides: (left > 2 ? 6 : left > 0 ? 5 : 4) - (flat ? 1 : 0),
    colour: (t, colour) => gradient(colours, mix(t0, t1, t), colour, gain),
    tip: left === 0,
  });
  if (left <= 0) return;
  const forks = random() < (left > 2 ? 0.3 : 0.5) ? 3 : 2;
  const turn = random() * Math.PI * 2;
  // Any direction square to the limb will do to start turning the forks around it.
  const aside = new Vector3(heading.z, heading.x, heading.y).cross(heading).normalize();
  for (let fork = 0; fork < forks; fork += 1) {
    const spreadAngle = 0.4 + random() * 0.34;
    const around = turn + (fork / forks) * Math.PI * 2 + (random() - 0.5) * 0.7;
    const next = aside.clone().applyAxisAngle(heading, around).multiplyScalar(Math.sin(spreadAngle)).addScaledVector(heading, Math.cos(spreadAngle));
    if (flat) next.addScaledVector(flat, -next.dot(flat) * 0.92);
    // Coral reaches for the light.
    next.y += 0.3;
    next.normalize();
    limb(bed, end, next, length * (0.7 + random() * 0.14), radius * thin, left - 1, depth, colours, gain, flat);
  }
}

function coralTree(bed: Bed, x: number, z: number, height: number, colours: Palette, depth = 4, gain = 1) {
  if (!isClear(bed, x, z, 0.3)) return;
  const { random } = bed;
  const root = rootAt(bed, x, z);
  root.y -= 0.05;
  // The trunk is short: with each fork a little shorter than the last, the crown ends up about `height` tall.
  limb(bed, root, new Vector3((random() - 0.5) * 0.24, 1, (random() - 0.5) * 0.2).normalize(), height * (depth > 3 ? 0.27 : 0.33), Math.max(0.07, height * 0.052), depth, depth, colours, gain);
}

/** A sea fan: a thin tree whose limbs all lie in one plane, turned to face the glass. */
function seaFan(bed: Bed, x: number, z: number, height: number, turn: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, 0.3)) return;
  const root = rootAt(bed, x, z);
  root.y -= 0.05;
  limb(bed, root, new Vector3((bed.random() - 0.5) * 0.2, 1, 0).normalize(), height * 0.25, Math.max(0.045, height * 0.03), 5, 5, colours, gain, new Vector3(Math.sin(turn), 0, Math.cos(turn)));
}

/** A brain-coral mound: a dome with wandering ridges. */
function mound(bed: Bed, x: number, z: number, width: number, height: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, width * 0.6)) return;
  const { random } = bed;
  const ground = floorHeight(x, z, bed.dims);
  const geometry = new SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const positions = geometry.getAttribute("position");
  const seed = random() * 20;
  const point = new Vector3();
  const ridges: number[] = [];
  for (let at = 0; at < positions.count; at += 1) {
    point.fromBufferAttribute(positions, at);
    const ridge = Math.sin(point.x * 9 + Math.sin(point.z * 6 + seed) * 1.6 + seed) * Math.sin(point.z * 8 + Math.sin(point.y * 7 + seed) * 1.4);
    const lump = 1 + Math.sin(point.x * 2.3 + seed) * 0.08 + Math.sin(point.z * 2.9 + seed * 1.3) * 0.08;
    ridges.push(ridge);
    positions.setXYZ(at, point.x * lump * (1 + ridge * 0.05), point.y * lump * (1 + ridge * 0.05), point.z * lump * (1 + ridge * 0.05));
  }
  const place = new Matrix4().compose(new Vector3(x, ground - height * 0.12, z), new Quaternion().setFromAxisAngle(UP, random() * 6.3), new Vector3(width, height, width * (0.8 + random() * 0.25)));
  let at = 0;
  bed.builder.add(geometry, place, (placed, _normal, out) => {
    const lift = clamp((placed.y - ground) / height, 0, 1);
    gradient(colours, 0.2 + lift * 0.4 + ridges[at] * 0.32, out, gain * (0.78 + 0.3 * lift));
    at += 1;
  });
}

/** A stand of tube corals: open pipes of different heights with pale rims. */
function tubes(bed: Bed, x: number, z: number, count: number, height: number, colours: Palette) {
  if (!isClear(bed, x, z, 0.4)) return;
  const { random } = bed;
  for (let pipe = 0; pipe < count; pipe += 1) {
    const angle = random() * 6.3;
    const reach = pipe === 0 ? 0 : 0.14 + random() * 0.24;
    const px = x + Math.cos(angle) * reach;
    const pz = z + Math.sin(angle) * reach * 0.7;
    const ground = floorHeight(px, pz, bed.dims);
    const tall = height * (0.45 + random() * 0.55);
    const radius = 0.085 + random() * 0.05;
    const leanAxis = new Vector3(Math.cos(angle + 1.57), 0, Math.sin(angle + 1.57));
    const place = new Matrix4().compose(new Vector3(px, ground + tall / 2 - 0.06, pz), new Quaternion().setFromAxisAngle(leanAxis, reach * 0.5), new Vector3(1, 1, 1));
    bed.builder.add(new CylinderGeometry(radius * 1.12, radius * 0.8, tall, 9, 3, true), place, (placed, _normal, out) => {
      const lift = clamp((placed.y - ground) / tall, 0, 1);
      // A pale lip at the mouth of each pipe.
      gradient(colours, lift * 0.6 + smooth(0.9, 1, lift) * 0.4, out, 0.85 + 0.25 * lift);
    });
  }
}

function growCoral(bed: Bed) {
  const { dims } = bed;
  const left = (distance: number) => fromWall(dims, -1, distance);
  const right = (distance: number) => fromWall(dims, 1, distance);

  // Far growth, small and cool, half lost in the haze.
  coralTree(bed, -dims.halfWidth * 0.24, -6.4, 1.9, CORAL.far, 3, 0.9);
  coralTree(bed, dims.halfWidth * 0.55, -6.5, 1.6, CORAL.far, 3, 0.9);
  mound(bed, dims.halfWidth * 0.1, -6.5, 0.55, 0.36, CORAL.far);
  mound(bed, -dims.halfWidth * 0.42, -6.4, 0.45, 0.3, CORAL.far);

  // Left: the big tree, smaller ones beside it and mounds at their feet.
  coralTree(bed, left(1.8), -4.8, 3.9, CORAL.tree[0], 5);
  seaFan(bed, left(3.3), -5.7, 3.0, 0.3, CORAL.fan[0]);
  coralTree(bed, left(0.9), -3.2, 2.0, CORAL.tree[2], 4, 0.95);
  coralTree(bed, left(3.4), -3.9, 1.3, CORAL.tree[2], 3);
  mound(bed, left(1.9), -3.0, 0.8, 0.58, CORAL.mound[0]);
  mound(bed, left(2.9), -3.4, 0.46, 0.32, CORAL.mound[1]);
  mound(bed, left(0.8), -5.6, 0.7, 0.6, CORAL.mound[1], 0.9);
  tubes(bed, left(2.4), -6.2, 6, 1.5, CORAL.tube);

  // Right: a lighter group, with the tube corals out where they can be seen.
  coralTree(bed, right(1.6), -5.2, 3.2, CORAL.tree[1], 5);
  seaFan(bed, right(3.0), -5.9, 2.6, -0.35, CORAL.fan[1], 0.95);
  coralTree(bed, right(2.6), -4.4, 1.5, CORAL.tree[0], 4);
  coralTree(bed, right(0.8), -6.3, 2.4, CORAL.tree[2], 4, 0.9);
  mound(bed, right(2.2), -3.6, 0.66, 0.44, CORAL.mound[1]);
  mound(bed, right(0.9), -4.9, 0.6, 0.5, CORAL.mound[0]);
  tubes(bed, right(1.5), -4.2, 7, 1.8, CORAL.tube);
  bed.shade.push(new Vector4(left(1.8), -4.6, 2.5, 0.3), new Vector4(right(1.6), -5.0, 2.2, 0.28));

  // Right behind the front corners: dark shapes that frame the view.
  coralTree(bed, left(0.75), -0.75, 4.2, CORAL.near, 5);
  seaFan(bed, right(0.7), -0.7, 3.4, -0.5, CORAL.near);
}

// -------------------------------------------------------------------- Lotus

const LOTUS = {
  stem: palette("#17402f", "#2f6f4c", "#5c9d6a"),
  leaf: [palette("#123a2c", "#24684a", "#4f9a63"), palette("#143d33", "#1f6a5c", "#48988a")],
  under: [new Color("#2a5a3f"), new Color("#4d8a55"), new Color("#5a4046")],
  petal: palette("#a82c64", "#ec5f96", "#ffbdd4"),
  near: palette("#06231f", "#0d3a2e", "#1b5a41"),
};

/** A lily pad seen from below: a disc with a notch, darker toward its middle, lying just under the surface. */
function pad(bed: Bed, x: number, z: number, radius: number, gain = 1): Vector3 {
  const { builder, random } = bed;
  const y = SURFACE_Y - 0.018 - random() * 0.01;
  const turn = random() * 6.3;
  const notch = 0.32;
  const spokes = 20;
  const blush = random() < 0.4 ? 0.5 : 0.12;
  const firstVertex = builder.vertexCount;
  const firstIndex = builder.indexCount;
  const still = [0, 0, 0];
  builder.vertex(x, y - 0.012, z, tone.copy(LOTUS.under[0]).lerp(LOTUS.under[2], blush).multiplyScalar(gain * 0.7), still);
  for (let spoke = 0; spoke <= spokes; spoke += 1) {
    const angle = turn + notch / 2 + (spoke / spokes) * (Math.PI * 2 - notch);
    // Veins: every other spoke a shade darker. The rim is thin, so more light comes through it.
    const vein = spoke % 2 === 0 ? 0.86 : 1.05;
    for (const [share, shadeAt] of [
      [0.55, 0.35],
      [1, 1],
    ]) {
      const wave = 1 + Math.sin(angle * 5 + turn) * 0.03 * share;
      tone.copy(LOTUS.under[0]).lerp(LOTUS.under[1], shadeAt * 0.9).lerp(LOTUS.under[2], blush * (1 - shadeAt)).multiplyScalar(gain * vein * (0.75 + 0.45 * shadeAt));
      builder.vertex(x + Math.cos(angle) * radius * share * wave, y - 0.012 * (1 - share), z + Math.sin(angle) * radius * share * wave * 0.92, tone, still);
    }
    if (spoke > 0) {
      const b = firstVertex + 1 + spoke * 2;
      const a = b - 2;
      builder.face(firstVertex, b, a);
      builder.quad(a, b, b + 1, a + 1);
    }
  }
  builder.smooth(firstVertex, firstIndex);
  // What stands under a pad gets less of the lamp. The lamp is a little to the front, so the shade falls a little back.
  if (bed.shade.length < MAX_SHADE - 2) bed.shade.push(new Vector4(x - 0.05, z - 0.5, radius * 1.15, 0.58));
  return new Vector3(x, y, z);
}

/** A stem from the sand up to `top`: thin, and never straight. Fixed at both ends, it sways in the middle. */
function stemTo(bed: Bed, root: Vector3, top: Vector3, colours: Palette, phase: number, gain = 1, thickness = 0.034) {
  const { random } = bed;
  const rise = top.y - root.y;
  const b = new Vector3(root.x + (random() - 0.5) * 0.7, root.y + rise * 0.36, root.z + (random() - 0.5) * 0.5);
  const c = new Vector3(top.x + (random() - 0.5) * 0.7, root.y + rise * 0.72, top.z + (random() - 0.5) * 0.5);
  const spine = curve(root, b, c, top, clamp(Math.round(rise * 1.7), 5, 13));
  tube(bed.builder, {
    spine,
    radius: (t) => thickness * (1 - 0.35 * t),
    sides: 4,
    colour: (t, colour) => gradient(colours, t * 0.8, colour, gain),
    extra: (_point, t) => [Math.sin(Math.PI * t) * 0.16 * clamp(rise / 6, 0.2, 1), phase, 0],
  });
}

/** A bloom at the end of a stem, under water: two rings of petals, open or still closed. */
function bloom(bed: Bed, at: Vector3, size: number, open: number, phase: number, reach: number) {
  const { random } = bed;
  const rings = open > 0.5 ? 2 : 1;
  const turn = random() * 6.3;
  for (let ring = 0; ring < rings + 1; ring += 1) {
    const petals = ring === rings ? 3 : 7 - ring * 2;
    // The outer ring opens widest; the heart stays closed.
    const tilt = ring === rings ? 0.12 : (0.35 + 0.75 * open) * (1 - ring * 0.42);
    const length = size * (ring === rings ? 0.62 : 1 - ring * 0.14);
    for (let petal = 0; petal < petals; petal += 1) {
      const heading = turn + ring * 0.5 + (petal / petals) * Math.PI * 2;
      const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
      const spine: Vector3[] = [];
      const point = at.clone();
      const segments = 4;
      for (let step = 0; step <= segments; step += 1) {
        spine.push(point.clone());
        // A petal leans out and then cups back in.
        const angle = tilt * (1.25 - 0.55 * (step / segments));
        point.addScaledVector(out, (Math.sin(angle) * length) / segments).addScaledVector(UP, (Math.cos(angle) * length) / segments);
      }
      const light = 0.9 + random() * 0.2;
      ribbon(bed.builder, {
        spine,
        width: (t) => length * 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8) * (0.3 + 0.7 * Math.min(1, t * 3 + 0.25)) + 0.004,
        spread: new Vector3().crossVectors(out, UP),
        crease: 0.45,
        colour: (t, edge, colour) => gradient(LOTUS.petal, 0.15 + t * 0.8 + (1 - edge) * 0.1, colour, light * (ring === rings ? 1.1 : 1)),
        extra: () => [reach, phase, 0],
      });
    }
  }
}

/** A broad leaf lying low over the sand at the foot of the stems. */
function groundLeaf(bed: Bed, x: number, z: number, heading: number, length: number, colours: Palette, gain = 1) {
  if (!isClear(bed, x, z, 0.2)) return;
  const { random } = bed;
  const root = rootAt(bed, x, z);
  const out = new Vector3(Math.cos(heading), 0, Math.sin(heading));
  const spine: Vector3[] = [];
  const point = root.clone();
  const segments = 7;
  const rise = 0.5 + random() * 0.45;
  for (let step = 0; step <= segments; step += 1) {
    spine.push(point.clone());
    const angle = rise + (step / segments) * (1.05 - rise * 0.2);
    point.addScaledVector(out, (Math.sin(angle) * length) / segments).addScaledVector(UP, (Math.cos(angle) * length) / segments);
  }
  const phase = x * 0.42 + random();
  ribbon(bed.builder, {
    spine,
    width: (t) => length * 0.2 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.6)), 0.8) + 0.008,
    spread: new Vector3().crossVectors(out, UP),
    twist: (random() - 0.5) * 0.5,
    crease: 0.3,
    colour: (t, edge, colour) => gradient(colours, 0.15 + t * 0.75, colour, gain * (edge > 0.5 ? 0.9 : 1.12)),
    extra: swayFrom(root.y, phase, 0.6, 0.01),
  });
}

type Lily = { x: number; z: number; radius: number };

/** A group of pads with their stems gathered to one root on the sand, and leaves round its foot. */
function lilies(bed: Bed, rootX: number, rootZ: number, pads: Lily[], gain = 1) {
  const { random } = bed;
  const phase = rootX * 0.42 + random();
  pads.forEach((lily, at) => {
    const top = pad(bed, lily.x, lily.z, lily.radius, gain);
    const angle = (at / pads.length) * 6.3;
    stemTo(bed, rootAt(bed, rootX + Math.cos(angle) * 0.14, rootZ + Math.sin(angle) * 0.1), top, gain < 0.5 ? LOTUS.near : LOTUS.stem, phase + at * 0.3, gain < 0.5 ? 1 : gain);
  });
}

function growLotus(bed: Bed) {
  const { dims, random } = bed;
  const left = (distance: number) => fromWall(dims, -1, distance);
  const right = (distance: number) => fromWall(dims, 1, distance);
  const mid = dims.halfWidth / 8;

  // Left: the larger raft of pads, with an open bloom rising under it.
  lilies(bed, left(1.9), -4.6, [
    { x: left(1.0), z: -5.4, radius: 0.92 },
    { x: left(2.5), z: -4.9, radius: 1.05 },
    { x: left(1.5), z: -3.5, radius: 0.84 },
    { x: left(3.4), z: -3.6, radius: 0.7 },
    { x: left(0.8), z: -2.2, radius: 0.66 },
  ]);
  lilies(bed, left(3.0), -6.0, [
    { x: left(3.9), z: -6.2, radius: 0.72 },
    { x: left(2.2), z: -6.4, radius: 0.6 },
  ]);

  // Right: fewer and smaller, with a bud still closed.
  lilies(bed, right(1.6), -4.9, [
    { x: right(0.95), z: -5.6, radius: 0.88 },
    { x: right(2.3), z: -5.2, radius: 0.74 },
    { x: right(1.2), z: -3.9, radius: 0.94 },
    { x: right(2.9), z: -6.3, radius: 0.6 },
  ]);

  // Far pads over the back, half lost in the haze.
  lilies(bed, -1.7 * mid, -6.4, [{ x: -1.3 * mid, z: -6.2, radius: 0.62 }], 0.85);
  lilies(bed, 3.6 * mid, -6.5, [{ x: 3.2 * mid, z: -6.1, radius: 0.56 }], 0.85);

  // Blooms on their own stems, reaching up through open water.
  const blooms: Array<[number, number, number, number, number]> = [
    [left(2.4), -3.9, 0.7, 0.9, 1],
    [right(1.9), -4.4, -0.3, 0.74, 0.12],
    [left(0.95), -5.8, 2.3, 0.7, 0.55],
    [right(3.1), -5.7, 1.5, 0.62, 0.85],
  ];
  for (const [x, z, y, size, open] of blooms) {
    if (!isClear(bed, x, z, 0.2)) continue;
    const root = rootAt(bed, x + (random() - 0.5) * 0.5, z);
    const top = new Vector3(x, y, z);
    const phase = x * 0.42 + random();
    const reach = 0.11 * clamp((y - root.y) / 6, 0.2, 1);
    // The stem's own sway ends at the bloom, so it carries the bloom's lean all the way up.
    tube(bed.builder, {
      spine: curve(root, new Vector3(root.x + (random() - 0.5) * 0.5, mix(root.y, y, 0.4), root.z), new Vector3(x + (random() - 0.5) * 0.4, mix(root.y, y, 0.75), z), top, 9),
      radius: (t) => 0.04 * (1 - 0.3 * t),
      sides: 4,
      colour: (t, colour) => gradient(LOTUS.stem, t * 0.8, colour),
      extra: (_point, t) => [reach * Math.pow(t, 1.4), phase, 0],
    });
    bloom(bed, top, size, open, phase, reach);
  }

  // Young leaves on short stems, not yet at the surface.
  for (const [x, z, y, radius] of [
    [left(3.2), -4.6, 2.7, 0.44],
    [left(1.2), -2.9, 1.2, 0.36],
    [left(2.0), -5.6, 3.5, 0.4],
    [right(2.6), -4.0, 2.0, 0.38],
    [right(0.9), -5.0, 3.1, 0.42],
    [right(1.4), -2.8, 0.2, 0.3],
  ]) {
    if (!isClear(bed, x, z, 0.2)) continue;
    const root = rootAt(bed, x, z);
    const top = new Vector3(x + 0.2, y, z + 0.1);
    const phase = x * 0.42 + random();
    stemTo(bed, root, top, LOTUS.stem, phase);
    groundLeaf(bed, x + 0.2, z + 0.1, random() * 6.3, radius * 2, LOTUS.leaf[0]);
    // The leaf itself: a small cupped blade at the top of the stem.
    const out = new Vector3(Math.cos(phase * 3), 0.25, Math.sin(phase * 3)).normalize();
    ribbon(bed.builder, {
      spine: [0, 0.25, 0.5, 0.75, 1].map((t) => top.clone().addScaledVector(out, t * radius * 2.2)),
      width: (t) => radius * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.7) + 0.005,
      spread: new Vector3().crossVectors(out, UP).normalize(),
      crease: 0.25,
      colour: (t, _edge, colour) => gradient(LOTUS.leaf[0], 0.4 + t * 0.5, colour),
      extra: () => [0, phase, 0],
    });
  }

  // Broad leaves spreading over the sand where the stems root.
  for (const [x, z] of [
    [left(1.9), -4.6],
    [left(3.0), -6.0],
    [right(1.6), -4.9],
  ]) {
    const leaves = 5 + Math.floor(random() * 2);
    for (let leaf = 0; leaf < leaves; leaf += 1) {
      const heading = (leaf / leaves) * 6.3 + random() * 0.6;
      groundLeaf(bed, x + Math.cos(heading) * 0.2, z + Math.sin(heading) * 0.15, heading, 0.9 + random() * 0.7, LOTUS.leaf[leaf % 2]);
    }
  }

  // Right behind the front corners: one big dark pad with its stem, and leaves at its foot.
  lilies(
    bed,
    left(0.85),
    -1.0,
    [
      { x: left(1.15), z: -0.95, radius: 1.05 },
      { x: left(0.6), z: -2.0, radius: 0.6 },
    ],
    0.45,
  );
  // On the right it keeps close to the wall, clear of the heater behind it.
  lilies(bed, right(0.45), -0.9, [{ x: right(0.72), z: -1.0, radius: 0.72 }], 0.45);
  for (const [x, z] of [
    [left(0.85), -1.0],
    [right(0.45), -0.9],
  ]) {
    for (let leaf = 0; leaf < 4; leaf += 1) groundLeaf(bed, x, z, leaf * 1.6 + random(), 0.7 + random() * 0.5, LOTUS.near, 0.9);
  }

  // Short grass along the back pane and round the roots, so the sand does not lie bare between the stems.
  const drifts = Math.round(dims.halfWidth * 0.9);
  for (let drift = 0; drift < drifts; drift += 1) {
    const centre = (random() * 2 - 1) * (dims.halfWidth - 0.5);
    const corner = Math.pow(Math.abs(centre) / dims.halfWidth, 2);
    const tufts = 2 + Math.floor(random() * 2 + corner * 2);
    for (let count = 0; count < tufts; count += 1) {
      const aside = (random() - 0.5) * 1.2;
      tuft(bed, clamp(centre + aside, -dims.halfWidth + 0.3, dims.halfWidth - 0.3), -6.75 + random() * 0.5, 0.35 + random() * 0.5 + corner * 0.9, LOTUS.leaf[1], 0.8);
    }
  }
  for (const side of [-1, 1]) {
    for (let count = 0; count < 9; count += 1) {
      const distance = 0.35 + Math.pow(random(), 1.5) * 3.2;
      tuft(bed, fromWall(dims, side, distance), -2.2 - random() * 4.2, 0.25 + random() * 0.5, LOTUS.leaf[count % 2], 0.9);
    }
  }
  bed.shade.push(new Vector4(left(1.9), -4.6, 1.6, 0.22), new Vector4(right(1.6), -4.9, 1.4, 0.2));
}

// ---------------------------------------------------------------- The parts

export function createPlants(shared: Shared): Plants {
  const object = new Group();
  const material = tankMaterial(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.82, metalness: 0, envMapIntensity: 0.5 }), shared, { sway: true, caustics: 1.5, translucent: 0.1 });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  object.add(mesh);
  let count = 0;

  return {
    object,
    set(theme, dims, clearings) {
      const bed: Bed = { builder: new Builder("aSway", 3), random: seeded(theme === "kelp" ? 2203 : theme === "coral" ? 4409 : 7919), dims, clearings, shade: [] };
      if (theme === "coral") growCoral(bed);
      else if (theme === "lotus") growLotus(bed);
      else growKelp(bed);
      mesh.geometry.dispose();
      mesh.geometry = bed.builder.build();
      count = bed.builder.triangles;
      shared.uniforms.uShade.value.forEach((slot, at) => {
        if (at < bed.shade.length) slot.copy(bed.shade[at]);
        else slot.set(0, 0, 1, 0);
      });
      shared.uniforms.uShadeCount.value = bed.shade.length;
    },
    triangles: () => count,
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
