/**
 * Painting a fish's skin.
 *
 * The body's texture is the skin unrolled (see body.ts): u from tail to nose,
 * v from the back down one flank to the belly. For every texel we work out
 * which point of the sprite's side view it is, then look up what the sprite
 * paints there: its own stripes, spots or patches (fish/fishArt.ts), drawn
 * once onto a sheet. So the pattern lands where the card shows it, and wraps
 * over the back and under the belly by itself.
 *
 * Colours are mixed in sRGB, as the browser mixes the sprite's layers, to end
 * up with the card's colours.
 */
import type { FishLook } from "../../../../api/types";
import { EYE, PATCHES, artFor } from "../../../../fish/fishArt";
import type { Anatomy } from "./anatomy";
import { EYE_DISC, EYE_RIM } from "./details";
import { bounds } from "./outline";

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
      tones[row * SCALE_TILE + column] = 0.045 * scale.light - 0.06 * scale.dark;
    }
  }
  scaleTones = tones;
  return tones;
}

// --------------------------------------------------------------------- Skin

// The deep water the room is made of; the shade on a fish leans toward it, as on the sprite (fish/fishArt.ts).
const DEEP: Rgb = [4, 32, 43];
/** How far a shaded tone leans toward deep water: little, or yellows go olive. */
const LEAN = 0.1;
const WHITE: Rgb = [255, 255, 255];

/**
 * A gene colour as paint for a lit, glossy body. Light, gloss and the water between fish and eye all wash a colour out,
 * so the paint starts a little stronger than the card's flat colour: more of its own hue, a touch less white.
 */
function enrich(colour: Rgb, amount: number): Rgb {
  const grey = 0.3 * colour[0] + 0.59 * colour[1] + 0.11 * colour[2];
  const strong = (channel: number) => Math.min(255, Math.max(0, (grey + (channel - grey) * (1 + amount)) * (1 - 0.12 * amount)));
  return [strong(colour[0]), strong(colour[1]), strong(colour[2])];
}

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

// The sprite's canvas is 200 × 120; its marks are drawn this many times larger, so their edges stay clean.
const MARK_SCALE = 3;
const MARK_WIDTH = 200 * MARK_SCALE;
const MARK_HEIGHT = 120 * MARK_SCALE;

/**
 * How much of the second colour lies on each point of the side view, 0–1.
 * These are the sprite's own marks (fish/fishArt.ts) drawn with the sprite's
 * own opacities, so a change to the card's patterns arrives here by itself.
 * Null for a plain fish.
 */
function patternMarks(look: SkinLook, anatomy: Anatomy): Float32Array | null {
  if (look.pattern === "plain") return null;
  const canvas = document.createElement("canvas");
  canvas.width = MARK_WIDTH;
  canvas.height = MARK_HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const art = artFor(anatomy.body);
  const paint = (alpha: number) => `rgba(255,255,255,${alpha})`;
  context.fillStyle = "#000000";
  context.fillRect(0, 0, MARK_WIDTH, MARK_HEIGHT);
  context.scale(MARK_SCALE, MARK_SCALE);
  context.lineJoin = "round";

  if (look.pattern === "stripes") {
    // Bars that run from just above the body to just below it; their paint fades out toward the belly.
    const bars = new Path2D(art.stripes);
    const fade = context.createLinearGradient(0, art.box.y - 2, 0, art.box.y + art.box.h + 2);
    fade.addColorStop(0, paint(0.92));
    fade.addColorStop(0.5, paint(0.8));
    fade.addColorStop(0.9, paint(0));
    fade.addColorStop(1, paint(0));
    context.fillStyle = fade;
    context.fill(bars);
    context.strokeStyle = fade;
    context.globalAlpha = 0.34;
    context.lineWidth = 2.4;
    context.stroke(bars);
  } else if (look.pattern === "spots") {
    const discs = new Path2D(art.spots);
    context.fillStyle = paint(0.9);
    context.fill(discs);
    context.strokeStyle = paint(0.32);
    context.lineWidth = 2.6;
    context.stroke(discs);
  } else if (look.pattern === "patches") {
    // The blotches are drawn on a 100 × 100 box that the sprite stretches over the body: "translate(x y) scale(sx sy)".
    const [moveX = 0, moveY = 0, scaleX = 1, scaleY = 1] = (art.patches.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    context.translate(moveX, moveY);
    context.scale(scaleX, scaleY);
    context.fillStyle = paint(0.92);
    context.fill(new Path2D(PATCHES));
  } else {
    // "gradient": the second colour comes in from the tail and is gone before the head. The sprite states it in shares of the body's box.
    const box = bounds(anatomy.outline);
    context.translate(box.minX, box.minY);
    context.scale(box.maxX - box.minX, box.maxY - box.minY);
    const blend = context.createLinearGradient(0, 0.3, 0.82, 0.6);
    blend.addColorStop(0, paint(0.96));
    blend.addColorStop(0.45, paint(0.62));
    blend.addColorStop(1, paint(0));
    context.fillStyle = blend;
    context.fillRect(-1, -1, 3, 3);
  }

  const pixels = context.getImageData(0, 0, MARK_WIDTH, MARK_HEIGHT).data;
  const marks = new Float32Array(MARK_WIDTH * MARK_HEIGHT);
  for (let at = 0; at < marks.length; at += 1) marks[at] = pixels[at * 4] / 255;
  if (look.pattern === "gradient") return marks;

  // Paint on skin has no knife edge: spread every edge over about one sprite unit.
  const spread = new Float32Array(marks.length);
  const blur = (from: Float32Array, to: Float32Array, step: number, count: number, lines: number, stride: number) => {
    for (let line = 0; line < lines; line += 1) {
      const start = line * stride;
      for (let at = 0; at < count; at += 1) {
        let sum = 0;
        for (let offset = -2; offset <= 2; offset += 1) sum += from[start + Math.min(count - 1, Math.max(0, at + offset)) * step];
        to[start + at * step] = sum / 5;
      }
    }
  };
  blur(marks, spread, 1, MARK_WIDTH, MARK_HEIGHT, MARK_WIDTH);
  blur(spread, marks, MARK_WIDTH, MARK_HEIGHT, MARK_WIDTH, 1);
  return marks;
}

export function paintSkin(look: SkinLook, anatomy: Anatomy): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SKIN_WIDTH;
  canvas.height = SKIN_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const image = context.createImageData(SKIN_WIDTH, SKIN_HEIGHT);

  const primary = enrich(rgb(look.primary), 0.3);
  const secondary = enrich(rgb(look.secondary), 0.15);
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
  // The mouth: a short, almost straight mark back from the tip of the snout, as on the sprite. Any curve to it and the fish smiles.
  const mouth: Array<[number, number]> = [
    [xNose - 1.3, noseY + 1.1],
    [xNose - 5.8, noseY + 1.45],
  ];

  // Painting runs once per look but on the page's own thread, so everything that depends on the row or the column alone is worked out ahead of the texel loop.
  const rowDown = new Float32Array(SKIN_HEIGHT);
  const rowShade = new Float32Array(SKIN_HEIGHT);
  const rowBelly = new Float32Array(SKIN_HEIGHT);
  const rowScale = new Int32Array(SKIN_HEIGHT);
  for (let row = 0; row < SKIN_HEIGHT; row += 1) {
    const v = (row + 0.5) / SKIN_HEIGHT;
    // -1 on the back, 0 on the flank, 1 on the belly: the height in the side view.
    const down = -Math.cos(Math.PI * v);
    const height = (down + 1) / 2;
    rowDown[row] = down;
    // The sprite's light from above: a deep back that clears by the middle of the flank, and a pale belly.
    rowShade[row] = height < 0.22 ? 0.84 - (0.4 * height) / 0.22 : 0.44 * (1 - smooth(0.22, 0.52, height));
    rowBelly[row] = 0.3 * smooth(0.58, 1, height);
    rowScale[row] = Math.min(SCALE_TILE - 1, Math.floor((((v * grid.rows) % 2) / 2) * SCALE_TILE)) * SCALE_TILE;
  }
  const scaleTones = scaleToneTile();
  const marks = patternMarks(look, anatomy);
  const data = image.data;

  const colour: Rgb = [0, 0, 0];
  for (let column = 0; column < SKIN_WIDTH; column += 1) {
    const u = (column + 0.5) / SKIN_WIDTH;
    const sx = xTail + u * length;
    const { mid, half } = anatomy.section(sx);
    // The tail stem takes on a little of the fin's colour.
    const stem = 0.16 * (1 - smooth(0, 0.14, u));
    // Scales fade out on the smooth head.
    const scales = 1 - smooth(headStarts - 0.07, headStarts + 0.02, u);
    const scaleColumn = Math.min(SCALE_TILE - 1, Math.floor((((u * grid.columns) % 2) / 2) * SCALE_TILE));
    const nearGill = Math.abs(sx - (ex - 13)) < 8;
    const nearMouth = sx > xNose - 7.5;
    // Where this column of the skin is on the sheet of marks.
    const markX = Math.min(MARK_WIDTH - 1.001, Math.max(0, sx * MARK_SCALE - 0.5));
    const markLeft = Math.floor(markX);
    const markShare = markX - markLeft;

    for (let row = 0; row < SKIN_HEIGHT; row += 1) {
      const sy = mid + half * rowDown[row];

      // --- The gene pattern, in the second colour
      colour[0] = primary[0];
      colour[1] = primary[1];
      colour[2] = primary[2];
      if (marks) {
        const markY = Math.min(MARK_HEIGHT - 1.001, Math.max(0, sy * MARK_SCALE - 0.5));
        const markTop = Math.floor(markY);
        const at = markTop * MARK_WIDTH + markLeft;
        const above = marks[at] + (marks[at + 1] - marks[at]) * markShare;
        const below = marks[at + MARK_WIDTH] + (marks[at + MARK_WIDTH + 1] - marks[at + MARK_WIDTH]) * markShare;
        blend(colour, secondary, above + (below - above) * (markY - markTop));
      }
      blend(colour, accent, stem);

      // --- Light from above, painted in: the back takes a deeper tone of its own colour (the colour times itself, which
      // deepens without greying, leaning a little toward deep water); the belly pales.
      const shade = rowShade[row];
      if (shade > 0) {
        colour[0] += ((colour[0] * colour[0]) / 255 + (DEEP[0] - (colour[0] * colour[0]) / 255) * LEAN - colour[0]) * shade;
        colour[1] += ((colour[1] * colour[1]) / 255 + (DEEP[1] - (colour[1] * colour[1]) / 255) * LEAN - colour[1]) * shade;
        colour[2] += ((colour[2] * colour[2]) / 255 + (DEEP[2] - (colour[2] * colour[2]) / 255) * LEAN - colour[2]) * shade;
      }
      blend(colour, WHITE, rowBelly[row]);

      // --- Scales, and a little unevenness so the skin is not one flat tone
      let tone = 1 + scales * scaleTones[rowScale[row] + scaleColumn];
      tone += 0.03 * (noise(sx * 0.45, sy * 0.45 + 11) - 0.5);

      // --- Gill cover and mouth
      if (nearGill && sy > ey - 8 && sy < ey + 18) tone -= 0.15 * (1 - smooth(0.4, 1.8, distanceToLine(sx, sy, gill)));
      if (nearMouth && Math.abs(sy - noseY - 1.3) < 1.3) tone -= 0.3 * (1 - smooth(0.2, 0.7, distanceToLine(sx, sy, mouth)));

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
 * The eye, looking straight at it with the nose to the right: the eye the
 * sprite draws (fish/fishArt.ts), measured in shares of the eye's radius in
 * shapes.ts. A real fish's eye shows no white: a dark rim, an iris of pale
 * gold metal that is lighter at the top, a large dark pupil set a little
 * toward the nose, and one catchlight up front.
 */
export function paintEye(): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const centre = size / 2;
  // One share of the eye's radius, in pixels: the dome's edge is the outside of the rim.
  const share = (EYE_DISC * size) / EYE_RIM;
  const circle = (x: number, y: number, radius: number, fill: string | CanvasGradient) => {
    context.fillStyle = fill;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  };

  context.fillStyle = EYE.rim.fill;
  context.fillRect(0, 0, size, size);
  const iris = context.createLinearGradient(0, centre - EYE.iris.r * share, 0, centre + EYE.iris.r * share);
  iris.addColorStop(0, EYE.iris.top);
  iris.addColorStop(1, EYE.iris.bottom);
  circle(centre, centre, EYE.iris.r * share, iris);
  circle(centre + EYE.pupil.dx * share, centre, EYE.pupil.r * share, EYE.pupil.fill);
  circle(centre + EYE.catchlight.dx * share, centre + EYE.catchlight.dy * share, EYE.catchlight.r * share, "#ffffff");
  return canvas;
}
