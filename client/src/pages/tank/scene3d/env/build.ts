/**
 * A small mesh builder. The scenery is many little shapes (blades, branches,
 * stones, planks) that must end up in very few draw calls, so each part of
 * the tank collects its shapes here and bakes them into one geometry with
 * colours per vertex.
 */
import { BufferGeometry, Color, Float32BufferAttribute, Matrix3, Vector3 } from "three";
import type { Matrix4 } from "three";

export type Paint = Color | ((point: Vector3, normal: Vector3, out: Color) => void);

export class Builder {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private uv: number[] = [];
  private extra: number[] = [];
  private index: number[] = [];
  private extraName: string | null;
  private extraSize: number;
  private point = new Vector3();
  private direction = new Vector3();
  private shade = new Color();
  private normalMatrix = new Matrix3();

  /** `extraName` adds one more attribute of `extraSize` floats per vertex (sway, glow). */
  constructor(extraName: string | null = null, extraSize = 0) {
    this.extraName = extraName;
    this.extraSize = extraName ? extraSize : 0;
  }

  get vertexCount(): number {
    return this.position.length / 3;
  }

  get indexCount(): number {
    return this.index.length;
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  /** Adds a vertex and returns its index. Leave the normal at zero and call `smooth` when the shape is done. */
  vertex(x: number, y: number, z: number, color: Color, extra?: readonly number[], u = 0, v = 0, nx = 0, ny = 0, nz = 0): number {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.color.push(color.r, color.g, color.b);
    this.uv.push(u, v);
    for (let index = 0; index < this.extraSize; index += 1) this.extra.push(extra?.[index] ?? 0);
    return this.position.length / 3 - 1;
  }

  face(a: number, b: number, c: number) {
    this.index.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d);
  }

  /** Smooth normals for everything added since the given marks (`vertexCount`, `indexCount`). */
  smooth(fromVertex: number, fromIndex: number) {
    const { position, normal, index } = this;
    for (let at = fromVertex * 3; at < normal.length; at += 1) normal[at] = 0;
    for (let at = fromIndex; at < index.length; at += 3) {
      const a = index[at] * 3;
      const b = index[at + 1] * 3;
      const c = index[at + 2] * 3;
      const ux = position[b] - position[a];
      const uy = position[b + 1] - position[a + 1];
      const uz = position[b + 2] - position[a + 2];
      const vx = position[c] - position[a];
      const vy = position[c + 1] - position[a + 1];
      const vz = position[c + 2] - position[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const corner of [a, b, c]) {
        normal[corner] += nx;
        normal[corner + 1] += ny;
        normal[corner + 2] += nz;
      }
    }
    for (let at = fromVertex * 3; at < normal.length; at += 3) {
      const length = Math.hypot(normal[at], normal[at + 1], normal[at + 2]) || 1;
      normal[at] /= length;
      normal[at + 1] /= length;
      normal[at + 2] /= length;
    }
  }

  /**
   * Bakes a ready-made geometry in, moved by `matrix`, and disposes of it.
   * `paint` is one colour or a function of the placed point and normal.
   */
  add(geometry: BufferGeometry, matrix: Matrix4 | null, paint: Paint, extra?: readonly number[] | ((point: Vector3) => readonly number[])) {
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const uvs = geometry.getAttribute("uv");
    const start = this.vertexCount;
    if (matrix) this.normalMatrix.getNormalMatrix(matrix);
    for (let at = 0; at < positions.count; at += 1) {
      this.point.fromBufferAttribute(positions, at);
      if (normals) this.direction.fromBufferAttribute(normals, at);
      else this.direction.set(0, 1, 0);
      if (matrix) {
        this.point.applyMatrix4(matrix);
        this.direction.applyMatrix3(this.normalMatrix).normalize();
      }
      if (typeof paint === "function") paint(this.point, this.direction, this.shade);
      else this.shade.copy(paint);
      const more = typeof extra === "function" ? extra(this.point) : extra;
      this.vertex(this.point.x, this.point.y, this.point.z, this.shade, more, uvs ? uvs.getX(at) : 0, uvs ? uvs.getY(at) : 0, this.direction.x, this.direction.y, this.direction.z);
    }
    const indices = geometry.getIndex();
    if (indices) {
      for (let at = 0; at < indices.count; at += 1) this.index.push(start + indices.getX(at));
    } else {
      for (let at = 0; at < positions.count; at += 1) this.index.push(start + at);
    }
    geometry.dispose();
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    if (this.extraName) geometry.setAttribute(this.extraName, new Float32BufferAttribute(this.extra, this.extraSize));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
