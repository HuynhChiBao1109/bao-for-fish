/**
 * What FishSprite draws on top of the outlines in shapes.ts: fin rays, scales,
 * the gill cover and the mouth, the gene patterns and the tones of the shading.
 * All of it is worked out from those outlines, so a body shape needs no data
 * beyond its silhouette, and anything else that draws a fish (the 3D tank) can
 * ask for the same marks as path data on the sprite's 200 × 120 canvas.
 *
 * The server ports this file to Go for the NFT picture
 * (server/internal/chain/art.go). That is why coordinates are printed with one
 * decimal, like tailPath(), and colours are mixed in whole numbers: both sides
 * must arrive at the same text. After a change here, run
 * server/internal/chain/testdata/golden.cjs and bring art.go in line.
 */
import type { BodyShape, FinKind } from "../api/types";
import { SHAPES } from "./shapes";

type Point = [number, number];

export type Box = { x: number; y: number; w: number; h: number };

export type FishArt = {
  /** The box around the body's outline. */
  box: Box;
  /** A hint of scales on the flank, behind the gill cover. Stroke it thinly. */
  scales: string;
  /** The edge of the gill cover. Stroke it. */
  gill: string;
  /** The mouth: a short notch back from the tip of the nose. Stroke it, a little lighter than the gill. */
  mouth: string;
  /** Rays of the dorsal and ventral fins, and of the pectoral fin. Stroke them thinly. */
  finRays: string;
  pectoralRays: string;
  /** The "stripes" pattern: bars to fill, which fade toward the belly. */
  stripes: string;
  /** The "spots" pattern: discs to fill, with a soft rim. */
  spots: string;
  /** The transform that lays PATCHES over this body. */
  patches: string;
  /** Two glints for a fish that shimmers. They are drawn unclipped, so they must lie inside the outline. */
  glints: string;
  /** White specks of ich on the body. */
  ich: string;
};

/**
 * The eye, in shares of the eye's radius in shapes.ts. A fish has no white to
 * its eye: the whole disc inside the rim is iris, pale gold metal that is
 * lighter at the top, round a pupil that sits a little toward the nose.
 */
export const EYE = {
  rim: { r: 1.05, fill: "#0a2731" },
  iris: { r: 0.96, top: "#f7eecb", bottom: "#cfa64e" },
  pupil: { dx: 0.1, r: 0.6, fill: "#04141b" },
  catchlight: { dx: 0.36, dy: -0.32, r: 0.2 },
  echo: { dx: -0.1, dy: 0.36, r: 0.075, opacity: 0.6 },
} as const;

// One decimal, like tailPath() in shapes.ts.
const f = (value: number) => value.toFixed(1);

/** Every number of an outline, in order. The outlines in shapes.ts are absolute commands. */
function numbers(path: string): number[] {
  return (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** The box around an outline's points (control points included, which is close enough). */
function boxOf(n: number[]): Box {
  let left = n[0];
  let right = n[0];
  let top = n[1];
  let bottom = n[1];
  for (let i = 2; i < n.length; i += 2) {
    left = Math.min(left, n[i]);
    right = Math.max(right, n[i]);
    top = Math.min(top, n[i + 1]);
    bottom = Math.max(bottom, n[i + 1]);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** A point on the cubic curve whose four points start at n[offset]. */
function curveAt(n: number[], offset: number, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * n[offset] + b * n[offset + 2] + c * n[offset + 4] + d * n[offset + 6], a * n[offset + 1] + b * n[offset + 3] + c * n[offset + 5] + d * n[offset + 7]];
}

/** A straight ray from one point toward another, stopping at `reach` of the way. */
function ray([fromX, fromY]: Point, [toX, toY]: Point, reach: number): string {
  return `M${f(fromX)} ${f(fromY)}L${f(fromX + (toX - fromX) * reach)} ${f(fromY + (toY - fromY) * reach)}`;
}

// ------------------------------------------------------------------- Fins

/**
 * Rays of a dorsal or ventral fin. Those outlines are "M front C … tip C … back Z":
 * the first curve is the leading edge and the margin, the second the trailing
 * edge. Each ray runs from the fin's base to the margin. The discus closes its
 * fins with the second curve, along the body, instead of a straight base.
 */
function finRays(path: string): string {
  const n = numbers(path);
  const closed = n[12] === n[0] && n[13] === n[1];
  const span = Math.abs((closed ? n[6] : n[12]) - n[0]);
  const count = Math.max(4, Math.min(10, Math.round(span / 5)));
  let d = "";
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.7) / (count + 0.4);
    const base: Point = closed ? curveAt(n, 6, 1 - t) : [n[0] + (n[12] - n[0]) * t, n[1] + (n[13] - n[1]) * t];
    d += ray(base, curveAt(n, 0, t), 0.94);
  }
  return d;
}

/** Rays of a pectoral fin: a leaf that hangs from its root, so three rays fan out to the tip. */
function leafRays(path: string): string {
  const n = numbers(path);
  const root: Point = [(n[0] + n[12]) / 2, (n[1] + n[13]) / 2];
  return ray(root, curveAt(n, 0, 0.62), 0.9) + ray(root, [n[6], n[7]], 0.86) + ray(root, curveAt(n, 6, 0.38), 0.9);
}

// Where the rays of each tail end: [index of the first number of a curve in the outline, position on that curve].
const TAIL_RAYS: Record<FinKind, Array<[number, number]>> = {
  round: [[0, 0.5], [0, 0.66], [0, 0.82], [0, 0.95], [6, 0.5], [12, 0.05], [12, 0.18], [12, 0.34], [12, 0.5]],
  fork: [[0, 0.62], [0, 0.86], [6, 0.3], [6, 0.6], [6, 0.86], [6, 1], [12, 0.14], [12, 0.4], [12, 0.7], [18, 0.14], [18, 0.38]],
  veil: [[0, 0.55], [0, 0.75], [0, 0.92], [6, 0.3], [6, 0.65], [6, 1], [12, 0.35], [12, 0.7], [18, 0.08], [18, 0.25], [18, 0.45]],
  spike: [[2, 0.12], [2, 0.35], [2, 0.6], [2, 0.85], [2, 1], [8, 0.15], [8, 0.4], [8, 0.65], [8, 0.88]],
};

/** A fin kind the sprite knows; anything else is drawn as a round tail. */
export function finKind(kind: string): FinKind {
  return Object.hasOwn(TAIL_RAYS, kind) ? (kind as FinKind) : "round";
}

/** Rays of a tail made by tailPath(), fanning from its root to the trailing edge. */
export function tailRays(kind: FinKind, tail: string): string {
  const n = numbers(tail);
  const root: Point = [n[0], n[1]];
  return TAIL_RAYS[kind].map(([offset, t]) => ray(root, curveAt(n, offset, t), 0.95)).join("");
}

// ------------------------------------------------------------------- Body

/** Columns of small arcs on the flank, each column half a scale off the last. Bigger fish wear bigger scales. */
function scalesPath(box: Box, gillX: number): string {
  const depth = box.w * box.h > 4000 ? 4 : 3;
  const rows = Math.floor((box.h - 2) / (depth * 2));
  const arc = `q${-depth * 2} ${depth} 0 ${depth * 2}`;
  let d = "";
  for (let column = 0, x = gillX - 2; x > box.x + 10; column += 1, x -= depth) {
    d += `M${x} ${box.y + 1 + (column % 2) * depth}` + arc.repeat(rows);
  }
  return d;
}

/** The foremost point of an outline. The dragonfish has a blunt snout: its nose is the middle of it. */
function noseOf(n: number[]): Point {
  let x = n[0];
  let y = n[1];
  let found = 1;
  for (let i = 2; i < n.length; i += 2) {
    if (n[i] > x) {
      x = n[i];
      y = n[i + 1];
      found = 1;
    } else if (n[i] === x) {
      y += n[i + 1];
      found += 1;
    }
  }
  return [x, y / found];
}

// --------------------------------------------------------------- Patterns

/**
 * Bars across the flank, bowed like the gill cover and a little slimmer toward
 * the belly, where their paint fades out. They run past the outline; the body clips them.
 */
function stripesPath(box: Box, gillX: number): string {
  const first = gillX - 8;
  const last = box.x + 13;
  const gaps = Math.max(2, Math.round((first - last) / 17));
  const step = (first - last) / gaps;
  const top = box.y - 2;
  const bottom = box.y + box.h + 2;
  const middle = (top + bottom) / 2;
  const half = 3.2 + box.h * 0.03;
  const bow = 2 + box.h * 0.07;
  let d = "";
  for (let i = 0; i <= gaps; i += 1) {
    const x = first - i * step;
    d += `M${f(x - half)} ${f(top)}Q${f(x - half - bow)} ${f(middle)} ${f(x - half * 0.6)} ${f(bottom)}L${f(x + half * 0.6)} ${f(bottom)}Q${f(x + half - bow)} ${f(middle)} ${f(x + half)} ${f(top)}Z`;
  }
  return d;
}

// Spots: [along the flank from the gill cover (0) to the tail (1), down the body from back (0) to belly (1), size].
const SPOTS: Array<[number, number, number]> = [
  [0.1, 0.33, 1],
  [0.32, 0.6, 1.2],
  [0.5, 0.3, 0.9],
  [0.68, 0.55, 0.8],
  [0.2, 0.8, 0.65],
  [0.84, 0.42, 0.6],
  [0.52, 0.76, 0.6],
  [0.02, 0.63, 0.6],
  [0.34, 0.16, 0.6],
  [0.72, 0.26, 0.5],
  [0.93, 0.6, 0.42],
  [0.4, 0.42, 0.45],
];

/** One closed circle as path data, so a whole set of marks is a single element. */
export function dot(cx: number, cy: number, r: number): string {
  return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0Z`;
}

/** A longer or deeper body carries more of the spots; a taller one, larger spots. */
function spotsPath(box: Box, gillX: number): string {
  const front = gillX - 5;
  const length = front - (box.x + 10);
  const count = Math.max(7, Math.min(SPOTS.length, Math.round((length * box.h) / 420)));
  const radius = Math.max(3.6, Math.min(6, box.h * 0.105));
  let d = "";
  for (let i = 0; i < count; i += 1) d += dot(front - SPOTS[i][0] * length, box.y + SPOTS[i][1] * box.h, radius * SPOTS[i][2]);
  return d;
}

/**
 * The "patches" pattern, like the blotches of a koi, drawn on a 100 × 100 box
 * that FishArt.patches stretches over the body: a saddle behind the head, a
 * second one over the back toward the tail, and a fleck on the flank.
 */
export const PATCHES =
  "M44 -6C52 -10 66 -9 72 -3C76 5 71 14 72 24C73 36 66 44 61 52C57 58 50 57 48 49C46 41 50 34 46 26C42 18 39 4 44 -6Z" +
  "M13 14C19 6 31 8 36 17C40 25 35 33 37 43C39 54 33 66 25 67C17 68 13 59 14 50C15 42 10 36 10 28C10 22 10 18 13 14Z" +
  "M41 66C46 61 55 63 57 70C59 77 52 85 45 82C39 79 37 71 41 66Z";

/** A four-pointed glint. */
function glint(cx: number, cy: number, r: number): string {
  return `M${f(cx)} ${f(cy - r)}Q${f(cx)} ${f(cy)} ${f(cx + r)} ${f(cy)}Q${f(cx)} ${f(cy)} ${f(cx)} ${f(cy + r)}Q${f(cx)} ${f(cy)} ${f(cx - r)} ${f(cy)}Q${f(cx)} ${f(cy)} ${f(cx)} ${f(cy - r)}Z`;
}

// ------------------------------------------------------------------ Tones

// The deep water the room is made of; the shade on a fish leans toward it.
const DEEP = [4, 32, 43];

// Whole-number mixing: `percent` of the way from one channel to another.
const mix = (from: number, to: number, percent: number) => Math.floor((from * (100 - percent) + to * percent + 50) / 100);

/** Rewrites each channel of a #rrggbb colour. Anything else is returned as it is. */
function recolour(colour: string, change: (channel: number, index: number) => number): string {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return colour;
  let out = "#";
  for (let i = 0; i < 3; i += 1) {
    out += change(parseInt(colour.slice(1 + i * 2, 3 + i * 2), 16), i)
      .toString(16)
      .padStart(2, "0");
  }
  return out;
}

/**
 * The tone of a colour in shade: of the body along the back, of a fin where it
 * leaves the body. The colour is multiplied by itself, which deepens it
 * without greying it, and then leans a little toward deep water.
 */
export const shadow = (colour: string) => recolour(colour, (channel, i) => mix(Math.floor((channel * channel + 127) / 255), DEEP[i], 28));

/** The tone of a fin's edge, with light coming through it. */
export const glow = (colour: string) => recolour(colour, (channel) => mix(channel, 255, 36));

// ---------------------------------------------------------------- Disease
// The NFT picture shows a healthy fish, so the server's port leaves this section out.

// Specks of ich: [along the body from the gill cover (0) to the tail (1), from back (0) to belly (1), radius]. Two sit on the head.
const ICH: Array<[number, number, number]> = [
  [0.08, 0.3, 1.9],
  [0.3, 0.2, 1.5],
  [0.2, 0.55, 2.1],
  [0.44, 0.4, 1.7],
  [0.36, 0.72, 1.4],
  [0.6, 0.58, 1.9],
  [0.56, 0.28, 1.3],
  [0.76, 0.44, 1.6],
  [0.05, 0.7, 1.4],
  [0.88, 0.56, 1.3],
  [-0.2, 0.5, 1.5],
  [-0.28, 0.72, 1.2],
];

// How deep fin rot has eaten into the edge of a fin, point after point along its outline.
const FRAY = [0.05, 0.3, 0.1, 0.4, 0.02, 0.24, 0.14, 0.44, 0.07, 0.2, 0.34];

/**
 * A fin with fin rot: its outline as a ragged polygon, eaten back toward the
 * fin's root. The edge goes first, so the bites deepen with the distance from the root.
 */
export function frayed(path: string, [rootX, rootY]: Point): string {
  const points: Point[] = [];
  let last: number[] = [];
  for (const command of path.match(/[MLC][^MLCZ]*/g) ?? []) {
    const n = numbers(command);
    if (command[0] === "C") {
      const curve = [...last, ...n];
      for (let step = 1; step <= 6; step += 1) points.push(curveAt(curve, 0, step / 6));
    } else {
      points.push([n[0], n[1]]);
    }
    last = n.slice(-2);
  }
  const far = Math.max(...points.map(([x, y]) => Math.hypot(x - rootX, y - rootY)));
  const corners = points.map(([x, y], i) => {
    const reach = Math.hypot(x - rootX, y - rootY) / far;
    const kept = 1 - FRAY[i % FRAY.length] * reach * reach;
    return `${i ? "L" : "M"}${f(rootX + (x - rootX) * kept)} ${f(rootY + (y - rootY) * kept)}`;
  });
  return corners.join("") + "Z";
}

/** Where a dorsal or ventral fin grows from: the middle of its base. */
export function finRoot(path: string): Point {
  const n = numbers(path);
  const closed = n[12] === n[0] && n[13] === n[1];
  return closed ? [(n[0] + n[6]) / 2, (n[1] + n[7]) / 2] : [(n[0] + n[12]) / 2, (n[1] + n[13]) / 2];
}

// -------------------------------------------------------------------- Art

const ART = new Map<BodyShape, FishArt>();

/** The marks of a body shape. Worked out once for each shape. */
export function artFor(body: BodyShape): FishArt {
  let art = ART.get(body);
  if (!art) {
    const shape = SHAPES[body];
    const outline = numbers(shape.body);
    const box = boxOf(outline);
    const [ex, ey] = shape.eye;
    // The gill cover's edge is a little behind the eye; scales and patterns start behind it.
    const gillX = ex - 11;
    const [noseX, noseY] = noseOf(outline);
    art = {
      box,
      scales: scalesPath(box, gillX),
      gill: `M${gillX} ${ey - 6}q-6 11 0 22`,
      mouth: `M${f(noseX - 0.8)} ${f(noseY + 0.4)}L${f(noseX - 5.2)} ${f(noseY + 0.8)}`,
      finRays: finRays(shape.dorsal) + finRays(shape.ventral),
      pectoralRays: leafRays(shape.pectoral),
      stripes: stripesPath(box, gillX),
      spots: spotsPath(box, gillX),
      // On a tall body the patches keep to the back and the upper flank, or they would run like paint.
      patches: `translate(${box.x} ${box.y}) scale(${box.w / 100} ${Math.min(box.h, Math.floor((box.w * 11) / 20)) / 100})`,
      glints: glint(box.x + box.w * 0.6, box.y + box.h * 0.24, 4.4) + glint(box.x + box.w * 0.3, box.y + box.h * 0.46, 2.6),
      ich: ICH.map(([along, down, r]) => dot(gillX - 4 - along * (gillX - box.x - 14), box.y + down * box.h, r)).join(""),
    };
    ART.set(body, art);
  }
  return art;
}
