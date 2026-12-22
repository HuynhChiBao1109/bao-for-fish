/**
 * Path builders for the tank's scenery. Everything is drawn on the scene's
 * 1600 × 1000 canvas (the sand starts near y = 872) and is deterministic: the
 * same seed always grows the same plant.
 */

export type Point = [number, number];

/** A stroked branch segment: path data and stroke width. */
export type Twig = { d: string; w: number };

export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const n = (value: number) => value.toFixed(1);

/** A smooth closed outline through the given points (Catmull-Rom as cubic Béziers). */
export function smoothClosed(points: Point[]): string {
  const count = points.length;
  let d = `M${n(points[0][0])} ${n(points[0][1])}`;
  for (let index = 0; index < count; index += 1) {
    const p0 = points[(index - 1 + count) % count];
    const p1 = points[index];
    const p2 = points[(index + 1) % count];
    const p3 = points[(index + 2) % count];
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}Z`;
}

type Spine = { at: (t: number) => Point; normal: (t: number) => Point };

/** A stem that rises from (x, base) and wanders a little on the way up. */
function spine(x: number, base: number, height: number, sway: number, lean: number, phase: number): Spine {
  const at = (t: number): Point => [x + lean * t * t + sway * Math.sin(t * 2.7 + phase) * Math.pow(t, 0.8), base - height * t];
  const normal = (t: number): Point => {
    const a = at(Math.max(0, t - 0.01));
    const b = at(Math.min(1, t + 0.01));
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    return [-dy / length, dx / length];
  };
  return { at, normal };
}

/** A ribbon around a spine: `width(t)` is the half-width along the way. */
function ribbon(line: Spine, width: (t: number) => number, steps = 9): string {
  const left: Point[] = [];
  const right: Point[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const [px, py] = line.at(t);
    const [nx, ny] = line.normal(t);
    const half = width(t);
    left.push([px + nx * half, py + ny * half]);
    right.push([px - nx * half, py - ny * half]);
  }
  return smoothClosed([...left, ...right.reverse()]);
}

/** A grass-like blade: narrow at the root, widest low down, tapering to a point. */
export function blade(x: number, base: number, height: number, width: number, seed: number): string {
  const random = seeded(seed);
  const line = spine(x, base, height, 14 + random() * 26, (random() - 0.5) * height * 0.16, random() * 6);
  return ribbon(line, (t) => width * (0.28 + 0.72 * Math.min(1, t * 4.5)) * Math.pow(1 - t, 0.62) + 0.4);
}

export type Kelp = { stalk: string; leaves: string[] };

/** A kelp stalk with leaflets alternating up its length. */
export function kelp(x: number, base: number, height: number, seed: number): Kelp {
  const random = seeded(seed);
  const line = spine(x, base, height, 16 + random() * 22, (random() - 0.5) * height * 0.12, random() * 6);
  const stalk = ribbon(line, (t) => 5.5 * (1 - t * 0.75) + 0.6);
  const leaves: string[] = [];
  const count = Math.max(4, Math.round(height / 74));
  for (let index = 0; index < count; index += 1) {
    const t = 0.1 + (index / count) * 0.9;
    const side = index % 2 === 0 ? 1 : -1;
    const [px, py] = line.at(t);
    const [nx, ny] = line.normal(t);
    // The leaflet leaves the stalk at an angle: partly along it (up), partly outwards.
    const angle = (0.8 + random() * 0.34) * side;
    const ux = ny * Math.cos(angle) + nx * Math.sin(angle);
    const uy = -nx * Math.cos(angle) + ny * Math.sin(angle);
    const length = (118 - 58 * t) * (0.8 + random() * 0.4);
    const belly = length * 0.3;
    const tip: Point = [px + ux * length, py + uy * length + length * 0.2];
    const mid: Point = [px + ux * length * 0.5, py + uy * length * 0.5];
    // Perpendicular to the leaflet, turned so the full side of the leaf faces up.
    const wx = ux > 0 ? uy : -uy;
    const wy = ux > 0 ? -ux : ux;
    leaves.push(
      `M${n(px)} ${n(py)}Q${n(mid[0] + wx * belly)} ${n(mid[1] + wy * belly)} ${n(tip[0])} ${n(tip[1])}Q${n(mid[0] - wx * belly * 0.5)} ${n(mid[1] - wy * belly * 0.5)} ${n(px)} ${n(py)}Z`,
    );
  }
  return { stalk, leaves };
}

/** A branching soft coral, drawn as round-capped strokes that thin out towards the tips. */
export function coralTree(x: number, base: number, height: number, seed: number, depth = 4): Twig[] {
  const random = seeded(seed);
  const twigs: Twig[] = [];
  const grow = (px: number, py: number, angle: number, length: number, width: number, left: number) => {
    const ex = px + Math.sin(angle) * length;
    const ey = py - Math.cos(angle) * length;
    const bend = (random() - 0.5) * length * 0.4;
    const mx = (px + ex) / 2 + Math.cos(angle) * bend;
    const my = (py + ey) / 2 + Math.sin(angle) * bend;
    twigs.push({ d: `M${n(px)} ${n(py)}Q${n(mx)} ${n(my)} ${n(ex)} ${n(ey)}`, w: width });
    if (left <= 0) return;
    const forks = left > 2 || random() < 0.7 ? 2 : 3;
    for (let index = 0; index < forks; index += 1) {
      const spread = (index - (forks - 1) / 2) * (0.62 + random() * 0.3) + (random() - 0.5) * 0.24;
      grow(ex, ey, angle * 0.55 + spread, length * (0.66 + random() * 0.16), width * 0.7, left - 1);
    }
  };
  grow(x, base, (random() - 0.5) * 0.24, height * 0.34, Math.max(7, height * 0.07), depth);
  return twigs;
}

/** A thin stem as a single stroke from the sand to (x + drift, top). */
export function stem(x: number, base: number, top: number, drift: number, seed: number): string {
  const random = seeded(seed);
  const height = base - top;
  const c1: Point = [x + (random() - 0.5) * 70, base - height * 0.35];
  const c2: Point = [x + drift + (random() - 0.5) * 70, base - height * 0.7];
  return `M${n(x)} ${n(base)}C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(x + drift)} ${n(top)}`;
}

/** A pointed petal rising from the origin; rotate it into place. */
export function petal(width: number, height: number): string {
  return `M0 0C${n(width)} ${n(-height * 0.3)} ${n(width * 0.62)} ${n(-height * 0.82)} 0 ${n(-height)}C${n(-width * 0.62)} ${n(-height * 0.82)} ${n(-width)} ${n(-height * 0.3)} 0 0Z`;
}

/** A broad, slightly folded leaf growing from the origin towards (length, 0). */
export function leaf(length: number, width: number): string {
  return `M0 0C${n(length * 0.2)} ${n(-width)} ${n(length * 0.78)} ${n(-width * 0.9)} ${n(length)} 0C${n(length * 0.74)} ${n(width * 0.5)} ${n(length * 0.24)} ${n(width * 0.62)} 0 0Z`;
}
