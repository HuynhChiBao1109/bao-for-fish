/**
 * The body: the sprite's silhouette swept into a solid.
 *
 * Rings are cut through the fish from tail to nose. Each ring is as tall as
 * the silhouette is there, as wide as the species says, and rounded the way
 * that species is. Seen from the side the solid's edge is the silhouette
 * itself, because every ring has a vertex exactly on the back and on the belly.
 *
 * Texture space is the skin unrolled: u runs from the tail (0) to the nose (1)
 * and v from the back (0) down one flank to the belly (1). Both flanks share
 * it, so the fish is painted once and is the same on either side.
 */
import type { BufferGeometry } from "three";

import { toLocal } from "./anatomy";
import type { Anatomy } from "./anatomy";
import { MeshWriter, roomyBounds } from "./mesh";

const RINGS = 46;
const SIDES = 20;

export function buildBody(anatomy: Anatomy): BufferGeometry {
  const { xTail, length } = anatomy;
  const writer = new MeshWriter({ position: 3, uv: 2, aBloat: 3 });

  for (let ring = 0; ring <= RINGS; ring += 1) {
    // Rings crowd toward both ends, where the outline turns fastest: that is what makes the snout round.
    const x = xTail + length * (0.5 - 0.5 * Math.cos((Math.PI * ring) / RINGS));
    for (let side = 0; side < SIDES; side += 1) {
      const theta = (2 * Math.PI * side) / SIDES;
      const point = anatomy.skin(x, theta);
      const swell = anatomy.swell(x, theta);
      const flank = theta > Math.PI ? -1 : 1;
      writer.vertex({
        position: toLocal(point.x, point.y, point.z),
        uv: [(x - xTail) / length, theta <= Math.PI ? theta / Math.PI : 2 - theta / Math.PI],
        aBloat: [0, -swell.dy / 200, (flank * swell.dz) / 200],
      });
    }
  }
  for (let ring = 0; ring < RINGS; ring += 1) {
    for (let side = 0; side < SIDES; side += 1) {
      const next = (side + 1) % SIDES;
      writer.quad(ring * SIDES + side, ring * SIDES + next, (ring + 1) * SIDES + side, (ring + 1) * SIDES + next);
    }
  }

  const geometry = writer.build(false);
  faceOutward(geometry);
  geometry.computeVertexNormals();

  // Both ends close to a single point, where the surface faces straight along the fish.
  const normal = geometry.getAttribute("normal");
  for (let side = 0; side < SIDES; side += 1) {
    normal.setXYZ(side, -1, 0, 0);
    normal.setXYZ(RINGS * SIDES + side, 1, 0, 0);
  }
  roomyBounds(geometry);
  return geometry;
}

/** Wind the triangles of a closed surface so its faces look outward (a positive enclosed volume). */
function faceOutward(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  if (!index) return;
  let volume = 0;
  for (let at = 0; at < index.count; at += 3) {
    const a = index.getX(at);
    const b = index.getX(at + 1);
    const c = index.getX(at + 2);
    const [ax, ay, az] = [position.getX(a), position.getY(a), position.getZ(a)];
    const [bx, by, bz] = [position.getX(b), position.getY(b), position.getZ(b)];
    const [cx, cy, cz] = [position.getX(c), position.getY(c), position.getZ(c)];
    volume += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  if (volume >= 0) return;
  for (let at = 0; at < index.count; at += 3) {
    const b = index.getX(at + 1);
    index.setX(at + 1, index.getX(at + 2));
    index.setX(at + 2, b);
  }
}
