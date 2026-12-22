/**
 * Shapes grown along a line: flat blades with a folded midrib (leaves, kelp,
 * petals) and round tubes (stems, coral branches, pipes). Both write into a
 * `Builder`, so a whole bed of plants ends up as one mesh.
 */
import { Color, SphereGeometry, Vector3 } from "three";
import type { BufferGeometry } from "three";

import type { Builder } from "./build";

const tangent = new Vector3();
const side = new Vector3();
const lift = new Vector3();
const spot = new Vector3();
const shade = new Color();
const NONE: readonly number[] = [];

/** The direction of the line at point `at`. */
function along(spine: Vector3[], at: number, out: Vector3): Vector3 {
  const before = spine[Math.max(0, at - 1)];
  const after = spine[Math.min(spine.length - 1, at + 1)];
  return out.subVectors(after, before).normalize();
}

/** Carries `frame` along the line without letting it spin: drops whatever of it points along the new direction. */
function carry(frame: Vector3, direction: Vector3) {
  frame.addScaledVector(direction, -frame.dot(direction));
  if (frame.lengthSq() < 1e-8) frame.set(direction.y, direction.z, direction.x).addScaledVector(direction, -(direction.y * direction.x + direction.z * direction.y + direction.x * direction.z));
  frame.normalize();
}

export type RibbonOptions = {
  /** The midrib, root first. */
  spine: Vector3[];
  /** Half the blade's width at 0 (root) to 1 (tip). */
  width: (t: number) => number;
  /** Which way the blade spreads at its root. */
  spread: Vector3;
  /** How far the blade turns about its midrib from root to tip, in radians. */
  twist?: number;
  /** How deep the midrib is folded in, as a share of the half-width. */
  crease?: number;
  /** Colour at `t` along the blade; `edge` is 0 on the midrib and 1 on the rim. */
  colour: (t: number, edge: number, out: Color) => void;
  /** The builder's extra attribute for a vertex. */
  extra?: (point: Vector3, t: number) => readonly number[];
};

/** A blade: three vertices across (rim, midrib, rim), folded along the midrib so its two halves catch the light differently. */
export function ribbon(builder: Builder, { spine, width, spread, twist = 0, crease = 0.3, colour, extra }: RibbonOptions) {
  const firstVertex = builder.vertexCount;
  const firstIndex = builder.indexCount;
  const last = spine.length - 1;
  side.copy(spread);
  for (let at = 0; at <= last; at += 1) {
    const t = at / last;
    along(spine, at, tangent);
    carry(side, tangent);
    const half = width(t);
    const turned = spot.copy(side).applyAxisAngle(tangent, twist * t);
    lift.crossVectors(tangent, turned);
    const point = spine[at];
    const more = extra ? extra(point, t) : NONE;
    colour(t, 1, shade);
    builder.vertex(point.x + turned.x * half, point.y + turned.y * half, point.z + turned.z * half, shade, more, 0, t);
    const rimB = [point.x - turned.x * half, point.y - turned.y * half, point.z - turned.z * half];
    colour(t, 0, shade);
    builder.vertex(point.x + lift.x * half * crease, point.y + lift.y * half * crease, point.z + lift.z * half * crease, shade, more, 0.5, t);
    colour(t, 1, shade);
    builder.vertex(rimB[0], rimB[1], rimB[2], shade, more, 1, t);
    if (at > 0) {
      const b = firstVertex + at * 3;
      const a = b - 3;
      builder.quad(a, a + 1, b + 1, b);
      builder.quad(a + 1, a + 2, b + 2, b + 1);
    }
  }
  builder.smooth(firstVertex, firstIndex);
}

export type TubeOptions = {
  spine: Vector3[];
  radius: (t: number) => number;
  sides?: number;
  colour: (t: number, out: Color) => void;
  extra?: (point: Vector3, t: number) => readonly number[];
  /** Close the far end with a rounded tip. */
  tip?: boolean;
};

/** A round stem following a line. */
export function tube(builder: Builder, { spine, radius, sides = 5, colour, extra, tip = false }: TubeOptions) {
  const firstVertex = builder.vertexCount;
  const firstIndex = builder.indexCount;
  const last = spine.length - 1;
  along(spine, 0, tangent);
  side.set(tangent.z, tangent.x, tangent.y);
  for (let at = 0; at <= last; at += 1) {
    const t = at / last;
    along(spine, at, tangent);
    carry(side, tangent);
    lift.crossVectors(tangent, side);
    const point = spine[at];
    const size = radius(t);
    const more = extra ? extra(point, t) : NONE;
    colour(t, shade);
    for (let step = 0; step < sides; step += 1) {
      const angle = (step / sides) * Math.PI * 2;
      const c = Math.cos(angle) * size;
      const s = Math.sin(angle) * size;
      builder.vertex(point.x + side.x * c + lift.x * s, point.y + side.y * c + lift.y * s, point.z + side.z * c + lift.z * s, shade, more, step / sides, t);
    }
    if (at > 0) {
      const ring = firstVertex + at * sides;
      for (let step = 0; step < sides; step += 1) {
        const next = (step + 1) % sides;
        builder.quad(ring - sides + step, ring - sides + next, ring + next, ring + step);
      }
    }
  }
  if (tip) {
    const point = spine[last];
    const size = radius(1);
    along(spine, last, tangent);
    colour(1, shade);
    const apex = builder.vertex(point.x + tangent.x * size * 0.9, point.y + tangent.y * size * 0.9, point.z + tangent.z * size * 0.9, shade, extra ? extra(point, 1) : NONE, 0.5, 1);
    const ring = firstVertex + last * sides;
    for (let step = 0; step < sides; step += 1) builder.face(ring + step, ring + ((step + 1) % sides), apex);
  }
  builder.smooth(firstVertex, firstIndex);
}

/** Points along a cubic Bézier curve, ends included. */
export function curve(a: Vector3, b: Vector3, c: Vector3, d: Vector3, steps: number): Vector3[] {
  const points: Vector3[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const u = 1 - t;
    points.push(
      new Vector3()
        .addScaledVector(a, u * u * u)
        .addScaledVector(b, 3 * u * u * t)
        .addScaledVector(c, 3 * u * t * t)
        .addScaledVector(d, t * t * t),
    );
  }
  return points;
}

/** A water-worn stone: a sphere pushed out of round by a few broad waves. */
export function stoneGeometry(random: () => number, segments: number): BufferGeometry {
  const geometry = new SphereGeometry(1, segments, Math.max(4, Math.round(segments * 0.66)));
  const positions = geometry.getAttribute("position");
  const waves = Array.from({ length: 4 }, () => ({ x: random() * 3 - 1.5, y: random() * 3 - 1.5, z: random() * 3 - 1.5, phase: random() * 6.3, size: 0.07 + random() * 0.09 }));
  const point = new Vector3();
  for (let at = 0; at < positions.count; at += 1) {
    point.fromBufferAttribute(positions, at);
    let push = 1;
    for (const wave of waves) push += Math.sin(point.x * wave.x * 2 + point.y * wave.y * 2 + point.z * wave.z * 2 + wave.phase) * wave.size;
    // The sphere's seam and poles repeat points: the push depends on the point alone, so they stay together.
    positions.setXYZ(at, point.x * push, point.y * push, point.z * push);
  }
  // Normals from the pushed shape, taken along the direction from the middle: smooth across the seam, and close enough for a pebble.
  const normals = geometry.getAttribute("normal");
  for (let at = 0; at < positions.count; at += 1) {
    point.fromBufferAttribute(positions, at).normalize();
    normals.setXYZ(at, point.x, point.y, point.z);
  }
  return geometry;
}
