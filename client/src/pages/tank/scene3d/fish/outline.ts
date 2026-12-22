/**
 * Reading the 2D sprite's outlines.
 *
 * The 3D fish is built from the very SVG paths the sprite draws
 * (`fish/shapes.ts`), so the card and the tank show one animal. This file
 * turns those paths into polylines and answers the two questions the builders
 * ask of them: how tall is the outline at this x, and where does this ray
 * cross it. Everything here is in sprite units (the 200 × 120 canvas, y down).
 */

export type Point = { x: number; y: number };

export type Outline = {
  /** The path as a polyline. A closed path does not repeat its first point. */
  points: Point[];
  /** The path's own on-curve points: its corners and tips. */
  anchors: Point[];
};

/**
 * Sample a path into a polyline. Only what `shapes.ts` uses is understood:
 * absolute M, L, C, Q and Z.
 */
export function readPath(d: string, steps = 20): Outline {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const points: Point[] = [];
  const anchors: Point[] = [];
  let at = 0;
  let pen: Point = { x: 0, y: 0 };
  const number = () => Number(tokens[at++]);
  const isNumber = () => at < tokens.length && !/^[MLCQZ]$/.test(tokens[at]);

  while (at < tokens.length) {
    const command = tokens[at++];
    if (command === "Z") continue;
    do {
      if (command === "M" || command === "L") {
        pen = { x: number(), y: number() };
        points.push(pen);
      } else if (command === "C") {
        const p0 = pen;
        const p1 = { x: number(), y: number() };
        const p2 = { x: number(), y: number() };
        const p3 = { x: number(), y: number() };
        for (let step = 1; step <= steps; step += 1) {
          const t = step / steps;
          const m = 1 - t;
          points.push({
            x: m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x,
            y: m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y,
          });
        }
        pen = p3;
      } else if (command === "Q") {
        const p0 = pen;
        const p1 = { x: number(), y: number() };
        const p2 = { x: number(), y: number() };
        for (let step = 1; step <= steps; step += 1) {
          const t = step / steps;
          const m = 1 - t;
          points.push({ x: m * m * p0.x + 2 * m * t * p1.x + t * t * p2.x, y: m * m * p0.y + 2 * m * t * p1.y + t * t * p2.y });
        }
        pen = p2;
      } else {
        throw new Error(`Unknown path command "${command}"`);
      }
      anchors.push(pen);
    } while (isNumber());
  }

  // A closed path ends where it began; keep one copy of that point.
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) points.pop();
  return { points, anchors };
}

export function bounds(points: Point[]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, maxX, minY, maxY };
}

export function centroid(points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** The highest and lowest y at which a closed outline crosses the vertical line at `x`, or null when it does not. */
export function spanAtX(points: Point[], x: number): { top: number; bottom: number } | null {
  let top = Infinity;
  let bottom = -Infinity;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    if ((a.x - x) * (b.x - x) > 0 || a.x === b.x) continue;
    const y = a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return top <= bottom ? { top, bottom } : null;
}

/** Distances along a ray (from `origin`, unit direction `dx, dy`) at which it crosses a closed outline, nearest first. */
export function rayHits(points: Point[], origin: Point, dx: number, dy: number): number[] {
  const hits: number[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-9) continue;
    const ox = a.x - origin.x;
    const oy = a.y - origin.y;
    const along = (ex * oy - ey * ox) / det;
    const across = (dx * oy - dy * ox) / det;
    if (along > 1e-6 && across >= 0 && across < 1) hits.push(along);
  }
  return hits.sort((left, right) => left - right);
}
