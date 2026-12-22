/**
 * The sand: a bed shaped by the contract's `floorHeight`, pale and warm, with
 * fine grain, soft ripples and a few stones. It also runs on past the panes,
 * mirrored, which is the floor's reflection in the glass.
 */
import { BufferGeometry, Color, DataTexture, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RGBAFormat, SphereGeometry, SRGBColorSpace, UnsignedByteType, Vector2, Vector3 } from "three";
import type { Texture, WebGLRenderer } from "three";

import { floorHeight } from "../contract";
import type { TankDims } from "../contract";
import { Builder } from "./build";
import { clamp, MIRROR_REACH, mix, repeating, seeded, tankMaterial, tileNoise } from "./shared";
import type { Shared } from "./shared";

/** World units one repeat of the sand's textures covers. */
const TILE = 5;
const TEXTURE_SIZE = 512;

export type Sand = {
  object: Group;
  setDims(dims: TankDims): void;
  dispose(): void;
};

/** A stone lying on the sand: where, how big, and how flat. */
type Stone = { x: number; z: number; size: number; flat: number; tone: number };

/** Grain: every pixel a grain or two, a few dark and a few bright ones, in loose clumps. */
function grainTexture(): Texture {
  const size = TEXTURE_SIZE;
  const random = seeded(733);
  const clumps = tileNoise(size, 6, 4, random);
  const fine = tileNoise(size, 48, 2, random);
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    let value = 0.6 + (clumps[index] - 0.5) * 0.17 + (fine[index] - 0.5) * 0.13 + (random() - 0.5) * 0.11;
    const pick = random();
    if (pick < 0.014) value *= 0.62;
    else if (pick > 0.988) value *= 1.2;
    // Warm, but not yellow: the water will cool it.
    const warm = 0.5 + (clumps[index] - 0.5) * 0.8;
    data[index * 4] = Math.round(clamp(value * 1.0, 0, 1) * 255);
    data[index * 4 + 1] = Math.round(clamp(value * mix(0.86, 0.9, warm), 0, 1) * 255);
    data[index * 4 + 2] = Math.round(clamp(value * mix(0.73, 0.8, warm), 0, 1) * 255);
    data[index * 4 + 3] = 255;
  }
  const texture = repeating(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Ripples the current leaves in sand: long soft ridges that wander and fade in places. */
function rippleTexture(): Texture {
  const size = TEXTURE_SIZE;
  const random = seeded(1291);
  const wander = tileNoise(size, 3, 3, random);
  const patches = tileNoise(size, 4, 3, random);
  const grit = tileNoise(size, 64, 2, random);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = y * size + x;
      const wave = Math.sin((y / size) * Math.PI * 2 * 9 + wander[at] * 9 + (x / size) * Math.PI * 2);
      // Crests are sharper than troughs.
      const ridge = 1 - Math.pow(Math.abs(wave), 0.75);
      height[at] = ridge * clamp((patches[at] - 0.3) * 2.2, 0, 1) * 1.6 + grit[at] * 0.5;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const left = height[y * size + ((x + size - 1) % size)];
      const right = height[y * size + ((x + 1) % size)];
      const down = height[((y + size - 1) % size) * size + x];
      const up = height[((y + 1) % size) * size + x];
      const nx = (left - right) * 2.4;
      const ny = (down - up) * 2.4;
      const length = Math.hypot(nx, ny, 1);
      const at = (y * size + x) * 4;
      data[at] = Math.round((nx / length) * 127.5 + 127.5);
      data[at + 1] = Math.round((ny / length) * 127.5 + 127.5);
      data[at + 2] = Math.round((1 / length) * 127.5 + 127.5);
      data[at + 3] = 255;
    }
  }
  return repeating(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
}

/** Folds a point of the mirrored floor back to the place in the tank it reflects. */
function folded(x: number, z: number, dims: TankDims): [number, number] {
  const ax = Math.abs(x);
  const fx = ax > dims.halfWidth ? 2 * dims.halfWidth - ax : ax;
  return [x < 0 ? -fx : fx, z < -dims.depth ? -2 * dims.depth - z : z];
}

function sandGeometry(dims: TankDims): BufferGeometry {
  const { halfWidth, depth } = dims;
  // Columns: fine inside the tank, coarse in the reflection.
  const xs: number[] = [];
  const inside = Math.max(24, Math.round((halfWidth * 2) / 0.21));
  const outside = 9;
  for (let step = outside; step > 0; step -= 1) xs.push(-halfWidth - (MIRROR_REACH * step) / outside);
  for (let step = 0; step <= inside; step += 1) xs.push(-halfWidth + (halfWidth * 2 * step) / inside);
  for (let step = 1; step <= outside; step += 1) xs.push(halfWidth + (MIRROR_REACH * step) / outside);
  const zs: number[] = [];
  const rows = 30;
  const beyond = 9;
  for (let step = 0; step <= rows; step += 1) zs.push((-depth * step) / rows);
  for (let step = 1; step <= beyond; step += 1) zs.push(-depth - (depth * step) / beyond);

  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const z of zs) {
    for (const x of xs) {
      const [fx, fz] = folded(x, z, dims);
      position.push(x, floorHeight(fx, fz, dims), z);
      uv.push(x / TILE, z / TILE);
    }
  }
  const across = xs.length;
  for (let row = 0; row < zs.length - 1; row += 1) {
    for (let column = 0; column < across - 1; column += 1) {
      const a = row * across + column;
      const b = a + 1;
      const c = a + across;
      const d = c + 1;
      // Rows run away from the keeper (toward -z), so this winding faces up.
      index.push(a, b, d, a, d, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A water-worn stone: a sphere pushed out of round by a few broad waves. */
function stoneGeometry(random: () => number, segments: number): BufferGeometry {
  const geometry = new SphereGeometry(1, segments, Math.max(4, Math.round(segments * 0.66)));
  const positions = geometry.getAttribute("position");
  const waves = Array.from({ length: 4 }, () => ({ x: random() * 3 - 1.5, y: random() * 3 - 1.5, z: random() * 3 - 1.5, phase: random() * 6.3, size: 0.07 + random() * 0.09 }));
  const point = new Vector3();
  for (let at = 0; at < positions.count; at += 1) {
    point.fromBufferAttribute(positions, at);
    let push = 1;
    for (const wave of waves) push += Math.sin(point.x * wave.x * 2 + point.y * wave.y * 2 + point.z * wave.z * 2 + wave.phase) * wave.size;
    // The sphere's seam and poles repeat points: the push depends on the point alone, so they stay together.
    positions.setXYZ(at, point.x * push, point.y * push, point.z * push);
  }
  // Normals from the pushed shape, taken along the direction from the middle: smooth across the seam, and close enough for a pebble.
  const normals = geometry.getAttribute("normal");
  for (let at = 0; at < positions.count; at += 1) {
    point.fromBufferAttribute(positions, at).normalize();
    normals.setXYZ(at, point.x, point.y, point.z);
  }
  return geometry;
}

function layStones(dims: TankDims): Stone[] {
  const { halfWidth, depth } = dims;
  const random = seeded(58);
  const stones: Stone[] = [];
  // A few stones that anchor the planted sides, each with smaller ones gathered at its foot.
  const anchors: Array<[number, number, number]> = [
    [-(halfWidth - 1.5), -3.1, 0.5],
    [-(halfWidth - 2.9), -5.3, 0.4],
    [halfWidth - 1.2, -3.9, 0.46],
    [halfWidth - 2.6, -5.9, 0.34],
    [-(halfWidth - 0.9), -1.3, 0.3],
  ];
  for (const [x, z, size] of anchors) {
    stones.push({ x, z, size, flat: 0.55 + random() * 0.15, tone: random() });
    const followers = 2 + Math.floor(random() * 3);
    for (let follower = 0; follower < followers; follower += 1) {
      const angle = random() * Math.PI * 2;
      const reach = size * (1.15 + random() * 0.9);
      stones.push({ x: clamp(x + Math.cos(angle) * reach * 1.3, -halfWidth + 0.25, halfWidth - 0.25), z: clamp(z + Math.sin(angle) * reach, -depth + 0.25, -0.3), size: size * (0.22 + random() * 0.22), flat: 0.5 + random() * 0.25, tone: random() });
    }
  }
  // Loose pebbles, more of them toward the front pane where they can be seen.
  for (let pebble = 0; pebble < 16; pebble += 1) {
    const front = random();
    stones.push({ x: (random() * 2 - 1) * (halfWidth - 0.4), z: -0.35 - front * front * (depth - 1), size: 0.05 + random() * 0.085, flat: 0.45 + random() * 0.3, tone: random() });
  }
  return stones;
}

export function createSand(shared: Shared, renderer: WebGLRenderer, firstDims: TankDims): Sand {
  const object = new Group();
  const grain = grainTexture();
  const ripples = rippleTexture();
  grain.anisotropy = ripples.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const sandMaterial = tankMaterial(new MeshStandardMaterial({ map: grain, normalMap: ripples, normalScale: new Vector2(0.55, 0.55), roughness: 0.96, metalness: 0 }), shared, {
    caustics: 2.6,
    tint: /* glsl */ `{
      vec3 sandPoint = unmirror(vEnvWorld);
      // Light is lost toward the glass: the bed darkens into its corners and brightens under the lamp.
      float sandEdge = min(uHalfWidth - abs(sandPoint.x), min(sandPoint.z + uDepth, 0.5 - sandPoint.z * 1.5));
      diffuseColor.rgb *= mix(0.56, 1.0, smoothstep(0.0, 2.1, sandEdge)) * (0.86 + 0.3 * lampPool(sandPoint) * uGlow);
    }`,
  });
  const sand = new Mesh(new BufferGeometry(), sandMaterial);

  const stoneMaterial = tankMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }), shared, { caustics: 2 });
  const stones = new Mesh(new BufferGeometry(), stoneMaterial);

  for (const mesh of [sand, stones]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }

  const build = (dims: TankDims) => {
    sand.geometry.dispose();
    sand.geometry = sandGeometry(dims);

    const builder = new Builder();
    const random = seeded(911);
    const place = new Matrix4();
    const turn = new Quaternion();
    const axis = new Vector3();
    const dark = new Color("#39444a");
    const pale = new Color("#8c8f85");
    const base = new Color();
    for (const stone of layStones(dims)) {
      const ground = floorHeight(stone.x, stone.z, dims);
      turn.setFromAxisAngle(axis.set(random() - 0.5, 1, random() - 0.5).normalize(), random() * Math.PI * 2);
      const size = new Vector3(stone.size * (1 + random() * 0.35), stone.size * stone.flat, stone.size * (0.8 + random() * 0.3));
      // Sunk a little into the bed, so it sits in the sand instead of on it.
      place.compose(new Vector3(stone.x, ground + size.y * 0.42, stone.z), turn, size);
      base.copy(dark).lerp(pale, 0.2 + stone.tone * 0.6);
      builder.add(stoneGeometry(random, stone.size > 0.2 ? 12 : 7), place, (point, normal, out) => {
        // Paler on top where silt settles, darker in the damp shade at the foot.
        const lift = clamp((point.y - ground) / (size.y * 1.4), 0, 1);
        out.copy(base).multiplyScalar(0.55 + 0.5 * lift + 0.12 * Math.max(0, normal.y));
      });
    }
    stones.geometry.dispose();
    stones.geometry = builder.build();
  };

  build(firstDims);

  return {
    object,
    setDims: build,
    dispose() {
      sand.geometry.dispose();
      stones.geometry.dispose();
      sandMaterial.dispose();
      stoneMaterial.dispose();
      grain.dispose();
      ripples.dispose();
    },
  };
}
