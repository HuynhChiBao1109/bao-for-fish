/**
 * The small solid parts: two eyes, and the barbels or feelers of the species
 * that have them. One mesh, drawn opaque.
 *
 * An eye is a shallow glass dome set into the head on each side. The eye
 * texture is laid on it looking straight down the dome, so from the side the
 * eye is the same round eye the sprite draws, pupil toward the nose.
 *
 * `aTone` tells the shader which is which: 1 for the eyes (use the eye
 * texture), 0 for the whiskers (use the fish's accent colour).
 */
import type { BufferGeometry } from "three";

import { toLocal } from "./anatomy";
import type { Anatomy } from "./anatomy";
import { MeshWriter, roomyBounds } from "./mesh";
import type { Vec3 } from "./mesh";
import { readPath } from "./outline";

const DETAIL_LAYOUT = { position: 3, normal: 3, uv: 2, aTone: 1, aRay: 3, aFlexDir: 3, aFlex: 4, aBloat: 3 };

/** The eye texture keeps a rim around the eye's disc; this is the disc's radius in texture space. */
export const EYE_DISC = 0.46;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const size = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / size, a[1] / size, a[2] / size];
};
const along = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];

/** Which way the skin faces at a point of the side view, on the given flank. */
function skinNormal(anatomy: Anatomy, x: number, theta: number, side: number): Vec3 {
  const at = (px: number, angle: number) => {
    const point = anatomy.skin(px, angle);
    return toLocal(point.x, point.y, side * point.z);
  };
  const normal = unit(cross(sub(at(x + 0.8, theta), at(x - 0.8, theta)), sub(at(x, theta + 0.05), at(x, theta - 0.05))));
  return normal[2] * side < 0 ? [-normal[0], -normal[1], -normal[2]] : normal;
}

function addEye(writer: MeshWriter, anatomy: Anatomy, side: number) {
  const [ex, ey, er] = anatomy.shape.eye;
  const radius = (er * 1.06) / 200;
  const height = radius * 0.46;
  const onSkin = anatomy.onSkin(ex, ey);
  // Halfway between facing out of the skin and facing straight sideways: the eye stays round in the side view.
  const face = skinNormal(anatomy, ex, onSkin.theta, side);
  const axis = unit([face[0] * 0.5, face[1] * 0.5, face[2] * 0.5 + side * 0.5]);
  const forward = unit(along([1, 0, 0], axis, -axis[0]));
  let up = along([0, 1, 0], axis, -axis[1]);
  up = unit(along(up, forward, -dot(up, forward)));

  // A cap of a sphere: `radius` across at the rim, `height` tall, its rim set a little into the skin.
  const ball = (radius * radius + height * height) / (2 * height);
  const rim = along(toLocal(ex, ey, side * onSkin.z), axis, -radius * 0.1);
  const centre = along(rim, axis, height - ball);
  const widest = Math.asin(radius / ball);
  const RINGS = 6;
  const SEGMENTS = 16;
  const rings: number[][] = [];

  const ring = (tilt: number, sunk: number) => {
    const spread = Math.sin(tilt) * ball;
    const row: number[] = [];
    for (let segment = 0; segment < SEGMENTS; segment += 1) {
      const turn = (2 * Math.PI * segment) / SEGMENTS;
      const outward: Vec3 = [forward[0] * Math.cos(turn) + up[0] * Math.sin(turn), forward[1] * Math.cos(turn) + up[1] * Math.sin(turn), forward[2] * Math.cos(turn) + up[2] * Math.sin(turn)];
      const normal = unit(along([axis[0] * Math.cos(tilt), axis[1] * Math.cos(tilt), axis[2] * Math.cos(tilt)], outward, Math.sin(tilt)));
      const position = along(along(centre, normal, ball), axis, -sunk);
      const share = spread / radius;
      row.push(writer.vertex({ position, normal, uv: [0.5 + EYE_DISC * share * Math.cos(turn), 0.5 - EYE_DISC * share * Math.sin(turn)], aTone: [1] }));
    }
    rings.push(row);
  };

  // A short collar under the rim, so no gap shows where the head curves away from it.
  ring(widest, radius * 0.4);
  for (let step = 0; step < RINGS; step += 1) ring(widest * (1 - step / RINGS), 0);
  const top = writer.vertex({ position: along(centre, axis, ball), normal: axis, uv: [0.5, 0.5], aTone: [1] });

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
