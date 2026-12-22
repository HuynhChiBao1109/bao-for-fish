/** A small helper for writing a mesh one vertex at a time, with whatever attributes the part needs. */
import { BufferGeometry, Float32BufferAttribute, Sphere, Vector3 } from "three";

export type Vec3 = [number, number, number];

export class MeshWriter {
  private sizes: Record<string, number>;
  private data: Record<string, number[]> = {};
  private index: number[] = [];
  private count = 0;

  /** `layout` names each attribute and says how many numbers a vertex has of it. */
  constructor(layout: Record<string, number>) {
    this.sizes = layout;
    for (const name of Object.keys(layout)) this.data[name] = [];
  }

  /** Add a vertex and return its index. Attributes left out are zero. */
  vertex(values: Record<string, number[]>): number {
    for (const name of Object.keys(this.sizes)) {
      const given = values[name];
      for (let at = 0; at < this.sizes[name]; at += 1) this.data[name].push(given ? given[at] : 0);
    }
    this.count += 1;
    return this.count - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, b, d, c);
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  /**
   * The finished geometry. With `orient`, every triangle is wound to face the
   * way its vertices' normals point, so a two-sided material lights the
   * right side.
   */
  build(orient: boolean): BufferGeometry {
    const { position, normal } = this.data;
    if (orient && normal) {
      for (let at = 0; at < this.index.length; at += 3) {
        const [a, b, c] = [this.index[at] * 3, this.index[at + 1] * 3, this.index[at + 2] * 3];
        const ux = position[b] - position[a];
        const uy = position[b + 1] - position[a + 1];
        const uz = position[b + 2] - position[a + 2];
        const vx = position[c] - position[a];
        const vy = position[c + 1] - position[a + 1];
        const vz = position[c + 2] - position[a + 2];
        const facing = (uy * vz - uz * vy) * (normal[a] + normal[b] + normal[c]) + (uz * vx - ux * vz) * (normal[a + 1] + normal[b + 1] + normal[c + 1]) + (ux * vy - uy * vx) * (normal[a + 2] + normal[b + 2] + normal[c + 2]);
        if (facing < 0) [this.index[at + 1], this.index[at + 2]] = [this.index[at + 2], this.index[at + 1]];
      }
    }
    const geometry = new BufferGeometry();
    for (const name of Object.keys(this.sizes)) geometry.setAttribute(name, new Float32BufferAttribute(this.data[name], this.sizes[name]));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/**
 * The swim animation moves vertices in the shader, beyond where the geometry
 * says they are. Give the geometry a bounding sphere with room for that, or
 * a fish at the edge of the view would be culled while its tail still shows.
 */
export function roomyBounds(geometry: BufferGeometry, slack = 1.35) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const centre = box.getCenter(new Vector3());
  geometry.boundingSphere = new Sphere(centre, box.getSize(new Vector3()).length() * 0.5 * slack);
}
