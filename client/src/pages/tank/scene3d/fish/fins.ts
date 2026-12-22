/**
 * The fins: the tail, the dorsal and ventral fins and the two pectorals, all
 * in one mesh of thin membranes.
 *
 * Each fin keeps the exact outline the sprite draws. Inside it the mesh is
 * laid out the way a real fin is built: rays fan out from a point inside the
 * body, and the membrane is cut into strips along them. That gives the shader
 * what it needs to draw the rays, to fade the membrane toward its edge and to
 * let the fin trail and ripple from its root outward.
 *
 * What the shader reads per vertex:
 *   uv       x = across the fan (0–1), y = along this ray (0 where it enters the fin, 1 at the free edge)
 *   aPart    x = number of rays in the fin, y = the tail's inner zone (below 1 inside it),
 *            z = opacity of the fin, w = distance from the root (0–1)
 *   aRay     the ray's direction, root to edge
 *   aFlexDir the way the membrane gives when it flutters
 *   aFlex    x = distance from the root in local units, y = how far it swings,
 *            z = when (phase), w = how much the swing lags with distance
 *   aBloat   how far the fin's root moves when the belly swells
 */
import type { BufferGeometry } from "three";

import type { FinKind } from "../../../../api/types";
import { tailPath } from "../../../../fish/shapes";
import { toLocal } from "./anatomy";
import type { Anatomy } from "./anatomy";
import { MeshWriter, roomyBounds } from "./mesh";
import type { Vec3 } from "./mesh";
import { bounds, centroid, rayHits, readPath } from "./outline";
import type { Outline, Point } from "./outline";

export const FIN_LAYOUT = { position: 3, normal: 3, uv: 2, aRay: 3, aFlexDir: 3, aFlex: 4, aPart: 4, aBloat: 3 };

type FanRow = {
  /** Place across the fan, 0–1. */
  across: number;
  dx: number;
  dy: number;
  /** Where the ray enters the fin and where it leaves it, measured from the fan's origin. */
  near: number;
  far: number;
};

type Fan = {
  rows: FanRow[];
  /** The angle the fan covers, in radians. */
  span: number;
  /** The longest stretch of fin along any one ray. */
  reach: number;
  /** The farthest the fin gets from the origin. */
  far: number;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Lay rays over an outline from a point outside it. Rays are spaced evenly,
 * and one is aimed at every corner of the outline so its tips stay sharp.
 */
export function fanOver(outline: Outline, origin: Point, wanted: number): Fan {
  const { points, anchors } = outline;
  const middle = centroid(points);
  const zero = Math.atan2(middle.y - origin.y, middle.x - origin.x);
  const angleOf = (point: Point) => {
    let angle = Math.atan2(point.y - origin.y, point.x - origin.x) - zero;
    if (angle > Math.PI) angle -= Math.PI * 2;
    if (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  };

  let low = Infinity;
  let high = -Infinity;
  let lowPoint = points[0];
  let highPoint = points[0];
  for (const point of points) {
    const angle = angleOf(point);
    if (angle < low) [low, lowPoint] = [angle, point];
    if (angle > high) [high, highPoint] = [angle, point];
  }
  const span = high - low;

  const marks = [low, high];
  for (const anchor of anchors) {
    const angle = angleOf(anchor);
    if (marks.every((mark) => Math.abs(mark - angle) > span * 0.02)) marks.push(angle);
  }
  marks.sort((a, b) => a - b);
  const angles: number[] = [];
  for (let at = 0; at + 1 < marks.length; at += 1) {
    const pieces = Math.max(1, Math.round(((marks[at + 1] - marks[at]) / span) * wanted));
    for (let piece = 0; piece < pieces; piece += 1) {
      // Where a ray only grazes the outline, the outline runs almost along it: rays must crowd together there to follow the curve.
      let share = piece / pieces;
      if (at === 0 && at + 2 === marks.length) share = 0.5 - 0.5 * Math.cos(Math.PI * share);
      else if (at === 0) share = 1 - Math.cos((Math.PI / 2) * share);
      else if (at + 2 === marks.length) share = Math.sin((Math.PI / 2) * share);
      angles.push(marks[at] + (marks[at + 1] - marks[at]) * share);
    }
  }
  angles.push(high);

  let reach = 0;
  let far = 0;
  const rows = angles.map((angle): FanRow => {
    // The outermost rays only graze the outline; pull them a hair inside so they still cross it.
    const aim = zero + clamp(angle, low + 1e-4, high - 1e-4);
    const dx = Math.cos(aim);
    const dy = Math.sin(aim);
    const hits = rayHits(points, origin, dx, dy);
    let near: number;
    let end: number;
    if (hits.length === 0) {
      const graze = angle < (low + high) / 2 ? lowPoint : highPoint;
      near = end = Math.hypot(graze.x - origin.x, graze.y - origin.y);
    } else {
      near = hits.length % 2 === 1 ? 0 : hits[0];
      end = hits[hits.length - 1];
    }
    reach = Math.max(reach, end - near);
    far = Math.max(far, end);
    return { across: (angle - low) / span, dx, dy, near, far: end };
  });
  return { rows, span, reach, far };
}

/** How a fin drawn on the sprite's plane sits in the fish: where sprite point `pivot` goes and what one sprite unit along x and y becomes. */
type Frame = { pivot: Point; at: Vec3; ux: Vec3; uy: Vec3; normal: Vec3 };

/** The sprite's own plane, down the middle of the fish. */
const MEDIAN: Frame = { pivot: { x: 0, y: 0 }, at: toLocal(0, 0, 0), ux: [1 / 200, 0, 0], uy: [0, -1 / 200, 0], normal: [0, 0, 1] };

type FinSpec = {
  frame: Frame;
  /** Strips along each ray. */
  steps: number;
  rays: number;
  opacity: number;
  bloat: Vec3;
  /** Distance from the fin's root, in sprite units, of a point `r` along a ray. */
  fromRoot(row: FanRow, r: number): number;
  /** The same as a share of the fin's size, 0–1. */
  rootShare(row: FanRow, r: number): number;
  /** The tail's inner zone at a sprite point: below 1 inside it. */
  inner(point: Point): number;
  /** Swing, phase and lag of the flutter at a sprite point. */
  flex(point: Point): [number, number, number];
};

function addFin(writer: MeshWriter, fan: Fan, origin: Point, spec: FinSpec) {
  const { frame, steps } = spec;
  const first: number[] = [];
  for (const row of fan.rows) {
    const ray: Vec3 = [row.dx * frame.ux[0] + row.dy * frame.uy[0], row.dx * frame.ux[1] + row.dy * frame.uy[1], row.dx * frame.ux[2] + row.dy * frame.uy[2]];
    const size = Math.hypot(ray[0], ray[1], ray[2]) || 1;
    for (let step = 0; step <= steps; step += 1) {
      const r = row.near + ((row.far - row.near) * step) / steps;
      const point = { x: origin.x + row.dx * r, y: origin.y + row.dy * r };
      const px = point.x - frame.pivot.x;
      const py = point.y - frame.pivot.y;
      const [swing, phase, lag] = spec.flex(point);
      const index = writer.vertex({
        position: [frame.at[0] + px * frame.ux[0] + py * frame.uy[0], frame.at[1] + px * frame.ux[1] + py * frame.uy[1], frame.at[2] + px * frame.ux[2] + py * frame.uy[2]],
        normal: frame.normal,
        uv: [row.across, step / steps],
        aRay: [ray[0] / size, ray[1] / size, ray[2] / size],
        aFlexDir: frame.normal,
        aFlex: [Math.max(0, spec.fromRoot(row, r)) / 200, swing, phase, lag],
        aPart: [spec.rays, spec.inner(point), spec.opacity, clamp(spec.rootShare(row, r), 0, 1)],
        aBloat: spec.bloat,
      });
      if (step === 0) first.push(index);
    }
  }
  for (let row = 0; row + 1 < fan.rows.length; row += 1) {
    for (let step = 0; step < steps; step += 1) {
      writer.quad(first[row] + step, first[row] + step + 1, first[row + 1] + step, first[row + 1] + step + 1);
    }
  }
}

/**
 * How many rays a fin of this size would show: about one every three sprite units along its edge.
 * Always a multiple of three: from a distance the shader gathers the rays three to a band.
 */
const rayCount = (fan: Fan) => 3 * Math.max(2, Math.round((fan.span * fan.far * 0.8) / 9));

/** How much of the tail's wave the fin kind lets through: a veil trails like silk, a spike is stiff. */
export const TAIL_SOFTNESS: Record<FinKind, number> = { round: 0.45, fork: 0.2, veil: 1, spike: 0.12 };

export type FinBuild = { geometry: BufferGeometry; triangles: number };

export function buildFins(anatomy: Anatomy, kind: FinKind): FinBuild {
  const { shape, species } = anatomy;
  const writer = new MeshWriter(FIN_LAYOUT);
  const outside = () => 2;

  // --- Tail: rays fan out from the tail stem
  {
    const [jx, jy] = shape.tail;
    const scale = shape.tailScale;
    const outline = readPath(tailPath(kind, shape.tail, scale), 24);
    const rootGap = 9 * scale;
    const origin = { x: jx + 5 * scale + rootGap, y: jy };
    const fan = fanOver(outline, origin, kind === "veil" ? 42 : 32);
    // The sprite lays a smaller copy of the tail over it in the second colour; find how deep in that copy a point is.
    const innerRoot = { x: jx - 0.1 * scale, y: jy };
    const innerOutline = readPath(tailPath(kind, [jx - 3 * scale, jy], scale * 0.58), 10).points;
    const inner = (point: Point) => {
      const dx = point.x - innerRoot.x;
      const dy = point.y - innerRoot.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1e-3) return 0;
      const hits = rayHits(innerOutline, innerRoot, dx / distance, dy / distance);
      return hits.length === 0 ? 2 : Math.min(2, distance / hits[hits.length - 1]);
    };
    addFin(writer, fan, origin, {
      frame: MEDIAN,
      steps: kind === "veil" ? 13 : 9,
      rays: rayCount(fan),
      opacity: 1,
      bloat: [0, 0, 0],
      fromRoot: (_row, r) => r - rootGap,
      rootShare: (_row, r) => (r - rootGap) / (fan.far - rootGap),
      inner,
      // The tail rides the body's own wave; it needs no flutter of its own.
      flex: () => [0, 0, 0],
    });
  }

  // --- Dorsal and ventral fins: rays lean back from a point inside the body, ahead of the fin
  const median = (path: string, top: boolean, fanFrom: Point | undefined) => {
    const outline = readPath(path, 20);
    const box = bounds(outline.points);
    const origin = fanFrom ?? { x: box.maxX + (box.maxX - box.minX) * 0.15 + 4, y: 60 };
    const fan = fanOver(outline, origin, 16);
    const baseX = (box.minX + box.maxX) / 2;
    const swell = anatomy.swell(baseX, top ? 0 : Math.PI);
    addFin(writer, fan, origin, {
      frame: MEDIAN,
      steps: 5,
      rays: rayCount(fan),
      opacity: top ? 1 : 0.94,
      bloat: [0, -swell.dy / 200, 0],
      fromRoot: (row, r) => r - row.near,
      rootShare: (row, r) => (r - row.near) / fan.reach,
      inner: outside,
      // A ripple that runs along the fin from front to back.
      flex: (point) => [0.16, point.x * 0.07 + (top ? 0 : 1.7), 5],
    });
  };
  median(shape.dorsal, true, species.fan?.dorsal);
  median(shape.ventral, false, species.fan?.ventral);

  // --- Pectorals: one each side, hinged on the flank and held out from it
  {
    const outline = readPath(shape.pectoral, 10);
    const [px, py] = shape.pectoralPivot;
    const tip = centroid(outline.points);
    // Along the fin and across it, in the actor's space (y up).
    const size = Math.hypot(tip.x - px, tip.y - py) || 1;
    const lx = (tip.x - px) / size;
    const ly = -(tip.y - py) / size;
    const hx = -ly;
    const hy = lx;
    const origin = { x: px - ((tip.x - px) / size) * 7, y: py - ((tip.y - py) / size) * 7 };
    const fan = fanOver(outline, origin, 8);
    const onSkin = anatomy.onSkin(px, py);
    const swell = anatomy.swell(px, onSkin.theta);
    const splay = (28 * Math.PI) / 180;
    const cos = Math.cos(splay);
    const sin = Math.sin(splay);
    for (const side of [1, -1]) {
      const frame: Frame = {
        pivot: { x: px, y: py },
        // The hinge sits a little under the skin, so the fin grows out of the body instead of lying on it.
        at: toLocal(px, py, side * Math.max(0, onSkin.z - 0.8)),
        ux: [(lx * lx * cos + hx * hx) / 200, (lx * ly * cos + hx * hy) / 200, (side * lx * sin) / 200],
        uy: [(-ly * lx * cos - hy * hx) / 200, (-ly * ly * cos - hy * hy) / 200, (-side * ly * sin) / 200],
        normal: [-lx * sin, -ly * sin, side * cos],
      };
      addFin(writer, fan, origin, {
        frame,
        steps: 4,
        rays: rayCount(fan),
        opacity: 0.96,
        bloat: [0, -swell.dy / 200, (side * swell.dz) / 200],
        fromRoot: (_row, r) => r - 7,
        rootShare: (_row, r) => (r - 7) / (fan.far - 7),
        inner: outside,
        // The two fins paddle a little out of step.
        flex: () => [0.55, side > 0 ? 0 : 0.9, 9],
      });
    }
  }

  const geometry = writer.build(true);
  roomyBounds(geometry, 1.6);
  return { geometry, triangles: writer.triangles };
}
