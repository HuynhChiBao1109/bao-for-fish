/**
 * The third dimension of each body shape.
 *
 * The sprite gives the side view: how tall the fish is at every point along
 * its length. This file adds what a side view cannot show, per species: how
 * thick the animal is, where it is thickest, and what a slice through it looks
 * like. A discus is a plate, a goldfish an egg, a koi a torpedo.
 *
 * Work here is in sprite units (the 200 × 120 canvas, y down) with z out of
 * the page; `toLocal` converts to the actor's own space at the very end.
 */
import type { BodyShape } from "../../../../api/types";
import { SHAPES } from "../../../../fish/shapes";
import type { Shape } from "../../../../fish/shapes";
import { bounds, readPath, spanAtX } from "./outline";
import type { Point } from "./outline";

export type Species = {
  /** Half the body's greatest thickness, in sprite units. */
  halfWidth: number;
  /** Where along the body it is thickest: 0 at the nose, 1 at the tail. */
  shoulder: number;
  /** Thickness left at the tail joint, as a share of the greatest. */
  wrist: number;
  /** How the body narrows behind the shoulder: below 1 it stays wide for longer. */
  taper: number;
  /** How blunt the head is seen from above: below 1 blunter, above 1 more pointed. */
  snout: number;
  /** The slice through the body: below 1 fuller than an ellipse, above 1 sharper along back and belly. */
  fullness: number;
  /** Positive: widest below the middle (a belly). Negative: widest above it (a broad back). */
  belly: number;
  /** Size of one scale, in sprite units. */
  scale: number;
  /** Barbels come in pairs, one each side ("mirror"); an angelfish's two feelers go one to each side ("split"). */
  whiskers: "mirror" | "split";
  /** Where the rays of the dorsal and ventral fins fan out from, when the usual guess does not suit the fin. */
  fan?: { dorsal?: Point; ventral?: Point };
};

export const SPECIES: Record<BodyShape, Species> = {
  guppy: { halfWidth: 10, shoulder: 0.3, wrist: 0.16, taper: 0.9, snout: 1, fullness: 0.9, belly: 0.08, scale: 1.5, whiskers: "mirror" },
  tetra: { halfWidth: 9.5, shoulder: 0.32, wrist: 0.15, taper: 0.9, snout: 1, fullness: 0.95, belly: 0.05, scale: 1.5, whiskers: "mirror" },
  betta: { halfWidth: 9.5, shoulder: 0.3, wrist: 0.17, taper: 0.85, snout: 1, fullness: 0.9, belly: 0.05, scale: 1.5, whiskers: "mirror" },
  angel: { halfWidth: 6.6, shoulder: 0.34, wrist: 0.2, taper: 0.9, snout: 1.1, fullness: 1.05, belly: 0, scale: 1.4, whiskers: "split" },
  goldfish: { halfWidth: 20.5, shoulder: 0.38, wrist: 0.12, taper: 1, snout: 0.9, fullness: 0.82, belly: 0.14, scale: 1.9, whiskers: "mirror" },
  koi: { halfWidth: 14.5, shoulder: 0.3, wrist: 0.15, taper: 0.7, snout: 0.95, fullness: 0.85, belly: -0.06, scale: 2.1, whiskers: "mirror" },
  discus: { halfWidth: 7.6, shoulder: 0.36, wrist: 0.2, taper: 0.9, snout: 1.1, fullness: 1.05, belly: 0, scale: 1.4, whiskers: "mirror", fan: { dorsal: { x: 118, y: 62 }, ventral: { x: 118, y: 58 } } },
  arowana: { halfWidth: 9.4, shoulder: 0.26, wrist: 0.2, taper: 0.55, snout: 1, fullness: 0.92, belly: -0.05, scale: 2.8, whiskers: "mirror" },
};

export type Section = { mid: number; half: number };

export type Anatomy = {
  body: BodyShape;
  shape: Shape;
  species: Species;
  /** The body silhouette as a closed polyline. */
  outline: Point[];
  xTail: number;
  xNose: number;
  /** Nose to the end of the body, in sprite units. */
  length: number;
  /** The body's greatest half height. */
  maxHalf: number;
  /** Middle and half height of the silhouette at x. */
  section(x: number): Section;
  /** Half the body's thickness at x. */
  halfWidth(x: number): number;
  /** A point of the skin: `theta` runs from the back (0) over the animal's +z side to the belly (π) and up the other side. */
  skin(x: number, theta: number): { x: number; y: number; z: number };
  /** Where a point of the side view lies on the skin: the angle round the body, and how far out the skin is there. */
  onSkin(x: number, y: number): { theta: number; z: number };
  /** How far the skin moves when the belly is swollen (the `bloat` symptom): sprite-space dy and dz, for the +z side. */
  swell(x: number, theta: number): { dy: number; dz: number };
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Sprite point to the actor's local space (see `FishActor` in the contract). */
export function toLocal(x: number, y: number, z: number): [number, number, number] {
  return [(x - 100) / 200, (60 - y) / 200, z / 200];
}

const cache = new Map<BodyShape, Anatomy>();

export function anatomyOf(body: BodyShape): Anatomy {
  const known = cache.get(body);
  if (known) return known;

  const shape = SHAPES[body] ?? SHAPES.guppy;
  const species = SPECIES[body] ?? SPECIES.guppy;
  const outline = readPath(shape.body, 28).points;
  const box = bounds(outline);
  const xTail = box.minX;
  const xNose = box.maxX;
  const length = xNose - xTail;
  // The silhouette closes to a point at both ends; a hair inside them it still has a height to measure.
  const edge = length * 1e-4;
  const noseY = outline.reduce((best, point) => (point.x > best.x ? point : best)).y;
  const tailY = outline.reduce((best, point) => (point.x < best.x ? point : best)).y;

  const section = (x: number): Section => {
    if (x >= xNose - edge) return { mid: noseY, half: 0 };
    if (x <= xTail + edge) return { mid: tailY, half: 0 };
    const span = spanAtX(outline, x);
    if (!span) return { mid: 60, half: 0 };
    return { mid: (span.top + span.bottom) / 2, half: (span.bottom - span.top) / 2 };
  };

  let maxHalf = 0;
  for (let step = 0; step <= 64; step += 1) maxHalf = Math.max(maxHalf, section(xTail + (length * step) / 64).half);

  const halfWidth = (x: number): number => {
    const u = clamp((xNose - x) / length, 0, 1);
    let profile: number;
    if (u < species.shoulder) {
      // Seen from above the head is a rounded arc, not a wedge.
      const back = 1 - u / species.shoulder;
      profile = Math.pow(Math.sqrt(Math.max(0, 1 - back * back)), species.snout);
    } else {
      const t = (u - species.shoulder) / (1 - species.shoulder);
      profile = species.wrist + (1 - species.wrist) * Math.pow(0.5 + 0.5 * Math.cos(Math.PI * t), species.taper);
    }
    const wide = species.halfWidth * profile;
    // No slice is much wider than it is tall, and the tail stem is a narrow blade: this also closes both ends to a point.
    const limit = section(x).half * (1.2 - 0.75 * u);
    if (wide <= 0 || limit <= 0) return 0;
    return Math.pow(Math.pow(wide, -5) + Math.pow(limit, -5), -1 / 5);
  };

  const round = (theta: number) => {
    const sine = Math.sin(theta);
    return Math.sign(sine) * Math.pow(Math.abs(sine), species.fullness) * (1 - species.belly * Math.cos(theta));
  };

  const skin = (x: number, theta: number) => {
    const { mid, half } = section(x);
    return { x, y: mid - half * Math.cos(theta), z: halfWidth(x) * round(theta) };
  };

  const onSkin = (x: number, y: number) => {
    const { mid, half } = section(x);
    const theta = half > 0 ? Math.acos(clamp((mid - y) / half, -1, 1)) : Math.PI / 2;
    return { theta, z: halfWidth(x) * round(theta) };
  };

  const swell = (x: number, theta: number) => {
    const u = (xNose - x) / length;
    const { half } = section(x);
    const wide = halfWidth(x);
    const bell = Math.exp(-(((u - 0.47) / 0.23) ** 2));
    // Mostly the belly, a little the flanks, hardly the back.
    const share = 0.3 + 0.7 * (0.5 - 0.5 * Math.cos(theta));
    const amount = 0.24 * maxHalf * bell * share;
    const ny = -wide * Math.cos(theta);
    const nz = half * Math.abs(Math.sin(theta));
    const size = Math.hypot(ny, nz) || 1;
    return { dy: (amount * ny) / size, dz: (amount * nz) / size };
  };

  const anatomy: Anatomy = { body, shape, species, outline, xTail, xNose, length, maxHalf, section, halfWidth, skin, onSkin, swell };
  cache.set(body, anatomy);
  return anatomy;
}
