/**
 * Painting a fish's skin.
 *
 * The body's texture is the skin unrolled (see body.ts): u from tail to nose,
 * v from the back down one flank to the belly. For every texel we work out
 * which point of the sprite's side view it is, then ask the same questions the
 * sprite asks there: is this inside a stripe, a spot, a patch? So the pattern
 * lands where the card shows it, and wraps over the back and under the belly
 * by itself.
 *
 * Colours are mixed in sRGB, as the browser mixes the sprite's layers, to end
 * up with the card's colours.
 */
import type { FishLook } from "../../../../api/types";
import type { Anatomy } from "./anatomy";
import { EYE_DISC } from "./details";

export const SKIN_WIDTH = 512;
export const SKIN_HEIGHT = 256;

type Rgb = [number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (from: number, to: number, value: number) => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

function rgb(hex: string): Rgb {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x808080;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function blend(into: Rgb, colour: Rgb, amount: number) {
  into[0] += (colour[0] - into[0]) * amount;
  into[1] += (colour[1] - into[1]) * amount;
  into[2] += (colour[2] - into[2]) * amount;
}

// A fixed table of random values, one per lattice point; it repeats every 64, far apart enough not to show.
const HASH = new Float32Array(64 * 64);
for (let at = 0; at < HASH.length; at += 1) {
  const value = Math.sin((at & 63) * 127.1 + (at >> 6) * 311.7) * 43758.5453;
  HASH[at] = value - Math.floor(value);
}
const hash = (x: number, y: number) => HASH[((y & 63) << 6) | (x & 63)];

/** Soft noise, 0–1, one bump per unit. */
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * sx;
  const bottom = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

// ------------------------------------------------------------------- Scales

/** How many scales fit along the body and round half of it. Both even, so the scale tile repeats cleanly. */
export function scaleGrid(anatomy: Anatomy): { columns: number; rows: number } {
  const size = anatomy.species.scale;
  const girth = Math.PI * Math.sqrt((anatomy.maxHalf ** 2 + anatomy.species.halfWidth ** 2) / 2);
  return { columns: 2 * Math.max(4, Math.round(anatomy.length / (2 * size))), rows: 2 * Math.max(3, Math.round(girth / (2 * size))) };
}

const SCALE_REACH = 1.08;

/**
 * One point of the scale pattern. Scales sit on a diamond lattice (one unit
 * apart) and overlap like roof tiles: each covers the one behind it and shows
 * a rounded free edge toward the tail (smaller p).
 * Returns how dark the point is (the seam under an edge), how bright (the lip
 * of an edge) and how high the surface stands.
 */
function scaleAt(p: number, q: number): { dark: number; light: number; height: number } {
  const baseP = Math.floor(p);
  const baseQ = Math.floor(q);
  let ownP = -Infinity;
  let ownQ = 0;
  let ownDistance = 0;
  // The scale on top is the one nearest the head that still reaches this point.
  for (let i = baseP + 2; i >= baseP - 1 && ownP === -Infinity; i -= 1) {
    for (let j = baseQ - 1; j <= baseQ + 2; j += 1) {
      if ((((i + j) % 2) + 2) % 2 !== 0) continue;
      const distance = Math.hypot(p - i, q - j) / SCALE_REACH;
      if (distance < 1 && (ownP === -Infinity || distance < ownDistance)) {
        ownP = i;
        ownQ = j;
        ownDistance = distance;
      }
    }
  }
  if (ownP === -Infinity) return { dark: 0, light: 0, height: 0 };
  // The scales ahead lie over this one; right behind their edges the skin is in their shade.
  let shade = 0;
  for (const [di, dj] of [
    [1, 1],
    [1, -1],
    [2, 0],
  ]) {
    const beyond = Math.hypot(p - (ownP + di), q - (ownQ + dj)) / SCALE_REACH - 1;
    shade = Math.max(shade, 1 - smooth(0, 0.24, beyond));
  }
  const tailward = clamp01((ownP - p) / SCALE_REACH);
  const lip = smooth(0.5, 0.78, ownDistance) * (1 - smooth(0.8, 0.98, ownDistance)) * tailward;
  return { dark: shade, light: lip, height: 0.62 * ((ownP - p) / SCALE_REACH) - 0.3 * ownDistance * ownDistance };
}

let scaleTile: HTMLCanvasElement | null = null;

/** A normal map of two by two scales, to be repeated over the body. Made once. */
export function scaleNormalTile(): HTMLCanvasElement {
  if (scaleTile) return scaleTile;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const image = context.createImageData(size, size);
  const heightAt = (x: number, y: number) => scaleAt((x / size) * 2, (y / size) * 2).height;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (heightAt(x + 1.5, y + 0.5) - heightAt(x - 0.5, y + 0.5)) * 9;
      const dy = (heightAt(x + 0.5, y + 1.5) - heightAt(x + 0.5, y - 0.5)) * 9;
      const length = Math.hypot(dx, dy, 1);
      const at = (y * size + x) * 4;
      image.data[at] = 127.5 + (-dx / length) * 127.5;
      image.data[at + 1] = 127.5 + (-dy / length) * 127.5;
      image.data[at + 2] = 127.5 + (1 / length) * 127.5;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  scaleTile = canvas;
  return canvas;
}

const SCALE_TILE = 128;
let scaleTones: Float32Array | null = null;

/** How much lighter or darker the scales make each point of the same two-by-two tile: the lit lips and the shaded seams. Made once. */
function scaleToneTile(): Float32Array {
  if (scaleTones) return scaleTones;
  const tones = new Float32Array(SCALE_TILE * SCALE_TILE);
  for (let row = 0; row < SCALE_TILE; row += 1) {
    for (let column = 0; column < SCALE_TILE; column += 1) {
      const scale = scaleAt(((column + 0.5) / SCALE_TILE) * 2, ((row + 0.5) / SCALE_TILE) * 2);
      tones[row * SCALE_TILE + column] = 0.06 * scale.light - 0.085 * scale.dark;
    }
  }
  scaleTones = tones;
  return tones;
}

// --------------------------------------------------------------------- Skin

// The sprite's own pattern marks (fish/FishSprite.tsx). Keep these in step with it.
const STRIPES = [150, 128, 106, 86];
const SPOTS: Array<[number, number, number]> = [
  [140, 47, 5],
  [124, 58, 6],
  [108, 46, 5],
  [98, 66, 5],
  [128, 74, 4.5],
  [147, 69, 4],
  [112, 72, 4],
];
/** cx, cy, rx, ry, turn in degrees. */
const PATCHES: Array<[number, number, number, number, number]> = [
  [132, 44, 17, 11, -12],
  [102, 70, 19, 11, 10],
  [152, 72, 9, 6, 0],
];
/** Small extra spots between the sprite's seven, placed by share of the body: along it, down it, radius. */
const FRECKLES: Array<[number, number, number]> = [
  [0.2, -0.35, 2.1],
  [0.31, 0.5, 1.7],
  [0.46, -0.66, 1.9],
  [0.57, 0.56, 2.3],
  [0.71, -0.52, 1.6],
  [0.13, 0.22, 1.4],
  [0.84, 0.3, 1.5],
  [0.38, 0.08, 1.5],
];

const SHADE: Rgb = [4, 32, 43];
const WHITE: Rgb = [255, 255, 255];

type SkinLook = Pick<FishLook, "pattern" | "primary" | "secondary" | "accent">;

export function skinKey(look: FishLook): string {
  return `${look.body}|${look.pattern}|${look.primary}|${look.secondary}|${look.accent}`.toLowerCase();
}

/** Distance from a point to a polyline. */
function distanceToLine(x: number, y: number, line: Array<[number, number]>): number {
  let best = Infinity;
  for (let at = 0; at + 1 < line.length; at += 1) {
    const from = line[at];
    const to = line[at + 1];
    const ex = to[0] - from[0];
    const ey = to[1] - from[1];
    const t = clamp01(((x - from[0]) * ex + (y - from[1]) * ey) / (ex * ex + ey * ey || 1));
    const dx = x - from[0] - ex * t;
    const dy = y - from[1] - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
  }
  return Math.sqrt(best);
}

export function paintSkin(look: SkinLook, anatomy: Anatomy): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SKIN_WIDTH;
  canvas.height = SKIN_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const image = context.createImageData(SKIN_WIDTH, SKIN_HEIGHT);

  const primary = rgb(look.primary);
  const secondary = rgb(look.secondary);
  const accent = rgb(look.accent);
  const { xTail, xNose, length } = anatomy;
  const grid = scaleGrid(anatomy);
  const [ex, ey] = anatomy.shape.eye;
  const noseY = anatomy.section(xNose).mid;

  // The edge of the gill cover: the arc the sprite draws behind the eye.
  const gill: Array<[number, number]> = [];
  for (let step = 0; step <= 10; step += 1) {
    const t = step / 10;
    const m = 1 - t;
    gill.push([m * m * (ex - 11) + 2 * m * t * (ex - 17) + t * t * (ex - 11), m * m * (ey - 6) + 2 * m * t * (ey + 5) + t * t * (ey + 16)]);
  }
  const headStarts = (ex - 13 - xTail) / length;
  // The mouth: a short slit from the tip of the snout, turning down a little.
  const mouth: Array<[number, number]> = [
    [xNose - 0.2, noseY + 1.3],
    [xNose - 3.2, noseY + 1.9],
    [xNose - 5.8, noseY + 1.5],
  ];

  const freckles = FRECKLES.map(([along, down, radius]) => {
    const x = xTail + along * length;
    const slice = anatomy.section(x);
    return [x, slice.mid + down * slice.half, radius];
  });

  // Painting runs once per look but on the page's own thread, so everything that depends on the row or the column alone is worked out ahead of the texel loop.
  const rowDown = new Float32Array(SKIN_HEIGHT);
  const rowBack = new Float32Array(SKIN_HEIGHT);
  const rowBelly = new Float32Array(SKIN_HEIGHT);
  const rowScale = new Int32Array(SKIN_HEIGHT);
  for (let row = 0; row < SKIN_HEIGHT; row += 1) {
    const v = (row + 0.5) / SKIN_HEIGHT;
    // -1 on the back, 0 on the flank, 1 on the belly: the height in the side view.
    rowDown[row] = -Math.cos(Math.PI * v);
    rowBack[row] = Math.pow(1 - smooth(0, 0.46, v), 1.3);
    rowBelly[row] = 0.22 * smooth(0.6, 1, v);
    rowScale[row] = Math.min(SCALE_TILE - 1, Math.floor((((v * grid.rows) % 2) / 2) * SCALE_TILE)) * SCALE_TILE;
  }
  const scaleTones = scaleToneTile();
  // cx, cy, radius, strength, soft edge inside, soft edge outside
  const dots = [...SPOTS.map(([cx, cy, radius]) => [cx, cy, radius, 0.8, 0.9, 0.5]), ...freckles.map(([cx, cy, radius]) => [cx, cy, radius, 0.7, 0.7, 0.4])];
  const patches = PATCHES.map(([cx, cy, rx, ry, turn]) => ({ cx, cy, rx, ry, cos: Math.cos((turn * Math.PI) / 180), sin: Math.sin((turn * Math.PI) / 180) }));
  const pattern = look.pattern;
  const data = image.data;

  const colour: Rgb = [0, 0, 0];
  for (let column = 0; column < SKIN_WIDTH; column += 1) {
    const u = (column + 0.5) / SKIN_WIDTH;
    const sx = xTail + u * length;
    const { mid, half } = anatomy.section(sx);
    // The tail stem takes on a little of the fin's colour.
    const stem = 0.2 * (1 - smooth(0, 0.15, u));
    // Scales fade out on the smooth head.
    const scales = 1 - smooth(headStarts - 0.07, headStarts + 0.02, u);
    const scaleColumn = Math.min(SCALE_TILE - 1, Math.floor((((u * grid.columns) % 2) / 2) * SCALE_TILE));
    const nearGill = Math.abs(sx - (ex - 13)) < 8;
    const nearMouth = sx > xNose - 9;
    const fade = pattern === "gradient" ? 0.95 * clamp01((150 - sx) / 90) : 0;
    const dotsHere = pattern === "spots" ? dots.filter(([cx, , radius]) => Math.abs(sx - cx) < radius + 0.6) : dots;

    for (let row = 0; row < SKIN_HEIGHT; row += 1) {
      const down = rowDown[row];
      const sy = mid + half * down;

      // --- The gene pattern, in the second colour
      let mark = fade;
      if (pattern === "stripes") {
        for (const band of STRIPES) {
          if (Math.abs(sx - band + 11.5) > 17) continue;
          // The sprite's slanted bands, bowed so they follow the body round, and narrowing toward back and belly.
          const centre = band - 11.5 - 0.1 * (sy - 60) - 2.6 * down * down + 0.9 * Math.sin(sy * 0.33 + band);
          const reach = 5.5 * (1 - 0.3 * down * down);
          mark = Math.max(mark, 0.66 * (1 - smooth(reach - 1.5, reach + 0.7, Math.abs(sx - centre))));
        }
      } else if (pattern === "spots") {
        for (const [cx, cy, radius, strength, inside, outside] of dotsHere) {
          if (Math.abs(sy - cy) > radius + 0.6) continue;
          mark = Math.max(mark, strength * (1 - smooth(radius - inside, radius + outside, Math.hypot(sx - cx, sy - cy))));
        }
      } else if (pattern === "patches") {
        // The sprite's three ellipses with their edges pushed about, like the blotches of a koi.
        for (const patch of patches) {
          const dx = sx - patch.cx;
          const dy = sy - patch.cy;
          const reach = Math.hypot((dx * patch.cos + dy * patch.sin) / patch.rx, (-dx * patch.sin + dy * patch.cos) / patch.ry);
          // The wobble never moves an edge by more than 0.35, so well inside or well outside there is nothing to work out.
          if (reach > 1.45) continue;
          if (reach < 0.53) {
            mark = 0.86;
            break;
          }
          const wobble = (noise(sx * 0.13 + 7, sy * 0.13) - 0.5) * 0.5 + (noise(sx * 0.31, sy * 0.31 + 3) - 0.5) * 0.2;
          mark = Math.max(mark, 0.86 * (1 - smooth(0.9, 1.08, reach + wobble)));
        }
      }
      colour[0] = primary[0];
      colour[1] = primary[1];
      colour[2] = primary[2];
      blend(colour, secondary, mark);
      blend(colour, accent, stem);

      // --- Countershading: a darker back, a pale belly
      const back = rowBack[row];
      colour[0] *= 1 - 0.3 * back;
      colour[1] *= 1 - 0.25 * back;
      colour[2] *= 1 - 0.17 * back;
      blend(colour, SHADE, 0.18 * back);
      // The fins' colour runs a little way onto the back.
      blend(colour, accent, 0.12 * back);
      blend(colour, WHITE, rowBelly[row]);

      // --- Scales, and a little unevenness so the skin is not one flat tone
      let tone = 1 + scales * scaleTones[rowScale[row] + scaleColumn];
      tone += 0.035 * (noise(sx * 0.45, sy * 0.45 + 11) - 0.5);

      // --- Gill cover and mouth
      if (nearGill && sy > ey - 8 && sy < ey + 18) tone -= 0.2 * (1 - smooth(0.4, 1.8, distanceToLine(sx, sy, gill)));
      if (nearMouth && Math.abs(sy - noseY - 1.6) < 1.5) tone -= 0.42 * (1 - smooth(0.25, 0.85, distanceToLine(sx, sy, mouth)));

      const at = (row * SKIN_WIDTH + column) * 4;
      data[at] = colour[0] * tone;
      data[at + 1] = colour[1] * tone;
      data[at + 2] = colour[2] * tone;
      data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------------- Eye

/**
 * The eye, looking straight at it with the nose to the right: the sprite's
 * white eye with its dark pupil set toward the nose and a catchlight up front,
 * plus a thin pale iris ring and a dark rim where the eye meets the head.
 */
export function paintEye(): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const centre = size / 2;
  const disc = EYE_DISC * size;
  // The dome is drawn a little larger than the sprite's eye, to leave room for the rim.
  const eye = disc / 1.06;
  const circle = (x: number, y: number, radius: number, fill: string | CanvasGradient) => {
    context.fillStyle = fill;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  };

  context.fillStyle = "#0a2731";
  context.fillRect(0, 0, size, size);
  const white = context.createRadialGradient(centre, centre, eye * 0.3, centre, centre, eye * 0.97);
  white.addColorStop(0, "#ffffff");
  white.addColorStop(0.8, "#f1f6f3");
  white.addColorStop(1, "#c5d6d3");
  circle(centre, centre, eye * 0.97, white);

  const pupilX = centre + eye * 0.18;
  const iris = context.createRadialGradient(pupilX, centre, eye * 0.56, pupilX, centre, eye * 0.77);
  iris.addColorStop(0, "#f0b040");
  iris.addColorStop(0.7, "#f7d27a");
  iris.addColorStop(1, "#fdf3d6");
  circle(pupilX, centre, eye * 0.77, iris);
  const pupil = context.createRadialGradient(pupilX - eye * 0.1, centre + eye * 0.12, 0, pupilX, centre, eye * 0.6);
  pupil.addColorStop(0, "#123a48");
  pupil.addColorStop(0.7, "#081f29");
  pupil.addColorStop(1, "#04141b");
  circle(pupilX, centre, eye * 0.6, pupil);

  circle(centre + eye * 0.42, centre - eye * 0.3, eye * 0.2, "#ffffff");
  circle(centre - eye * 0.08, centre + eye * 0.34, eye * 0.075, "rgba(255,255,255,0.6)");
  return canvas;
}
