/**
 * The small solid parts: two eyes, and the barbels or feelers of the species
 * that have them. One mesh, drawn opaque.
 *
 * An eye is a low glass dome laid on the head on each side, following the
 * head's own curve. The eye texture is laid on it as the side view sees it, so
 * from the side it is exactly the round eye the sprite draws, pupil toward
 * the nose.
 *
 * `aTone` tells the shader which is which: 1 for the eyes (use the eye
 * texture), 0 for the whiskers (use the fish's accent colour).
 */
import type { BufferGeometry } from "three";

import { EYE } from "../../../../fish/fishArt";
import { toLocal } from "./anatomy";
import type { Anatomy } from "./anatomy";
import { MeshWriter, roomyBounds } from "./mesh";
import type { Vec3 } from "./mesh";
import { readPath } from "./outline";

const DETAIL_LAYOUT = { position: 3, normal: 3, uv: 2, aTone: 1, aRay: 3, aFlexDir: 3, aFlex: 4, aBloat: 3 };

/** The eye texture keeps a margin around the eye's disc; this is the disc's radius in texture space. */
export const EYE_DISC = 0.46;
/** The eye's outer edge, dark rim included, in shares of the eye's radius in shapes.ts: the sprite's own eye (fish/fishArt.ts). */
export const EYE_RIM = EYE.rim.r;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const size = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / size, a[1] / size, a[2] / size];
};
const along = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];

function addEye(writer: MeshWriter, anatomy: Anatomy, side: number) {
  const [ex, ey, er] = anatomy.shape.eye;
  const radius = er * EYE_RIM;
  // Barely domed: enough to catch the lamp, not enough to bulge.
  const dome = radius * 0.26;
  // A point of the eye: `a` toward the nose and `b` up from its centre, in shares of its radius. It lies on the skin
  // wherever the head curves, lifted by the dome: no part of the rim sinks into the head or stands off it.
  const at = (a: number, b: number, sunk = 0): Vec3 => {
    const x = ex + radius * a;
    const y = ey - radius * b;
    const lift = dome * (1 - a * a - b * b) + 0.12 - sunk;
    return toLocal(x, y, side * Math.max(0.05, anatomy.onSkin(x, y).z + lift));
  };
  const facing = (a: number, b: number): Vec3 => {
    const normal = unit(cross(sub(at(a + 0.04, b), at(a - 0.04, b)), sub(at(a, b + 0.04), at(a, b - 0.04))));
    return normal[2] * side < 0 ? [-normal[0], -normal[1], -normal[2]] : normal;
  };
  const RINGS = 6;
  const SEGMENTS = 18;
  const rings: number[][] = [];

  const ring = (share: number, sunk: number) => {
    const row: number[] = [];
    for (let segment = 0; segment < SEGMENTS; segment += 1) {
      const turn = (2 * Math.PI * segment) / SEGMENTS;
      const a = share * Math.cos(turn);
      const b = share * Math.sin(turn);
      row.push(writer.vertex({ position: at(a, b, sunk), normal: facing(a, b), uv: [0.5 + EYE_DISC * a, 0.5 - EYE_DISC * b], aTone: [1] }));
    }
    rings.push(row);
  };

  // A short collar under the rim: the body is built of flat faces, a hair inside the skin the eye is laid on.
  ring(1, radius * 0.3);
  for (let step = 0; step < RINGS; step += 1) ring(1 - step / RINGS, 0);
  const top = writer.vertex({ position: at(0, 0), normal: facing(0, 0), uv: [0.5, 0.5], aTone: [1] });

  for (let row = 0; row + 1 < rings.length; row += 1) {
    for (let segment = 0; segment < SEGMENTS; segment += 1) {
      const next = (segment + 1) % SEGMENTS;
      writer.quad(rings[row][segment], rings[row][next], rings[row + 1][segment], rings[row + 1][next]);
    }
  }
  const last = rings[rings.length - 1];
  for (let segment = 0; segment < SEGMENTS; segment += 1) writer.triangle(last[segment], last[(segment + 1) % SEGMENTS], top);
}

function addWhisker(writer: MeshWriter, anatomy: Anatomy, path: string, side: number, order: number) {
  const line = readPath(path, 9).points;
  const root = line[0];
  const onSkin = anatomy.onSkin(root.x, root.y);
  const split = anatomy.species.whiskers === "split";
  // Barbels spread away from the mouth; an angelfish's feelers hang almost straight down.
  const splay = split ? 0.1 : 0.38;
  const swell = split ? anatomy.swell(root.x, onSkin.theta) : { dy: 0, dz: 0 };
  const SIDES = 5;

  const lengths = [0];
  for (let at = 1; at < line.length; at += 1) lengths.push(lengths[at - 1] + Math.hypot(line[at].x - line[at - 1].x, line[at].y - line[at - 1].y));
  const total = lengths[lengths.length - 1] || 1;
  const spine = line.map((point, at) => toLocal(point.x, point.y, side * (onSkin.z * 0.7 + splay * lengths[at])));

  let before: number[] = [];
  for (let at = 0; at < spine.length; at += 1) {
    const tangent = unit(sub(spine[Math.min(spine.length - 1, at + 1)], spine[Math.max(0, at - 1)]));
    const e1 = unit(cross(tangent, [0, 0, 1]));
    const e2 = cross(tangent, e1);
    const share = lengths[at] / total;
    // The sprite strokes these two units wide; they thin toward the tip.
    const thick = Math.max(0.1, 1.05 - 0.9 * share) / 200;
    const row: number[] = [];
    for (let turn = 0; turn < SIDES; turn += 1) {
      const angle = (2 * Math.PI * turn) / SIDES;
      const normal: Vec3 = [e1[0] * Math.cos(angle) + e2[0] * Math.sin(angle), e1[1] * Math.cos(angle) + e2[1] * Math.sin(angle), e1[2] * Math.cos(angle) + e2[2] * Math.sin(angle)];
      row.push(
        writer.vertex({
          position: along(spine[at], normal, thick),
          normal,
          uv: [0.5, 0.5],
          aTone: [0],
          aRay: tangent,
          aFlexDir: [0, 0, side],
          aFlex: [lengths[at] / 200, 0.42, order * 2.1 + (side > 0 ? 0 : 0.8), 14],
          aBloat: [0, -swell.dy / 200, (side * swell.dz) / 200],
        }),
      );
    }
    if (at > 0) {
      for (let turn = 0; turn < SIDES; turn += 1) {
        const next = (turn + 1) % SIDES;
        writer.quad(before[turn], before[next], row[turn], row[next]);
      }
    }
    before = row;
  }
}

export type DetailBuild = { geometry: BufferGeometry; triangles: number };

export function buildDetails(anatomy: Anatomy): DetailBuild {
  const writer = new MeshWriter(DETAIL_LAYOUT);
  addEye(writer, anatomy, 1);
  addEye(writer, anatomy, -1);
  (anatomy.shape.whiskers ?? []).forEach((path, order) => {
    if (anatomy.species.whiskers === "split") {
      addWhisker(writer, anatomy, path, order % 2 === 0 ? 1 : -1, order);
    } else {
      addWhisker(writer, anatomy, path, 1, order);
      addWhisker(writer, anatomy, path, -1, order);
    }
  });
  const geometry = writer.build(true);
  roomyBounds(geometry, 1.6);
  return { geometry, triangles: writer.triangles };
}
