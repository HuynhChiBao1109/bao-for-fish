/**
 * The ornament, by toy theme. It stands right of the middle, in the back
 * half of the tank.
 *
 *   hoop    a ring on a short post that fish swim through
 *   castle  a weathered ruin: two towers and a wall with an arch
 *   chest   a treasure chest with its lid ajar and pearls inside
 *
 * Each also says where a playing fish should swim (`spot`) and, when it is
 * solid, what fish must steer around (`obstacles`).
 */
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataTexture, Euler, ExtrudeGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RGBAFormat, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, UnsignedByteType, Vector3 } from "three";
import type { Texture } from "three";

import { floorHeight } from "../contract";
import type { Obstacle, TankDims, ToySpot } from "../contract";
import type { ToyTheme } from "../../tankLogic";
import { Builder } from "./build";
import type { Paint } from "./build";
import type { Clearing } from "./plants";
import { stoneGeometry } from "./shapes";
import { clamp, repeating, seeded, smooth, tankMaterial, tileNoise } from "./shared";
import type { Shared } from "./shared";

export type Toy = {
  object: Group;
  set(theme: ToyTheme, dims: TankDims): void;
  spot(): ToySpot;
  obstacles(): Obstacle[];
  /** The floor the planting should leave free around it. */
  clearing(): Clearing;
  triangles(): number;
  dispose(): void;
};

type Built = { spot: ToySpot; obstacles: Obstacle[]; clearing: Clearing; roughness: number; map: "stone" | "wood" | null };

/** Where the ornament stands: right of the middle, pulled in when the tank is narrow. */
const toyX = (dims: TankDims) => Math.min(2.1, dims.halfWidth - 2.2);

const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));

/** A repeatable speckle from a point, so neighbouring vertices do not all get the same shade. */
const fleck = (point: Vector3) => {
  const value = Math.sin(point.x * 12.9898 + point.y * 78.233 + point.z * 37.719) * 43758.5453;
  return value - Math.floor(value);
};

// ------------------------------------------------------------------ Textures

/** Courses of cut stone: joints, blocks of slightly different shade, pitting. Near white, so vertex colours do the tinting. */
function stoneTexture(): Texture {
  const size = 256;
  const random = seeded(311);
  const mottle = tileNoise(size, 6, 4, random);
  const pits = tileNoise(size, 40, 2, random);
  const data = new Uint8Array(size * size * 4);
  const courses = 8;
  const courseHeight = size / courses;
  // Each course: its own run of block edges and shades.
  const edges: number[][] = [];
  const shades: number[][] = [];
  for (let course = 0; course < courses; course += 1) {
    const row: number[] = [];
    const tones: number[] = [];
    let x = Math.floor(random() * 30);
    while (x < size) {
      row.push(x);
      tones.push(0.86 + random() * 0.16);
      x += 40 + Math.floor(random() * 34);
    }
    edges.push(row);
    shades.push(tones);
  }
  for (let y = 0; y < size; y += 1) {
    const course = Math.floor(y / courseHeight);
    const inCourse = y - course * courseHeight;
    for (let x = 0; x < size; x += 1) {
      const row = edges[course];
      let block = row.length - 1;
      for (let index = 0; index < row.length; index += 1) if (x >= row[index]) block = index;
      const fromEdge = x >= row[0] ? x - row[block] : x + size - row[block];
      const joint = Math.min(fromEdge, inCourse);
      const at = y * size + x;
      let value = shades[course][block] * (0.84 + (mottle[at] - 0.5) * 0.36 + (pits[at] - 0.5) * 0.2);
      if (joint < 1.5) value *= 0.62;
      else if (joint < 3) value *= 0.86;
      data[at * 4] = Math.round(clamp(value, 0, 1) * 255);
      data[at * 4 + 1] = Math.round(clamp(value * 0.985, 0, 1) * 255);
      data[at * 4 + 2] = Math.round(clamp(value * 0.95, 0, 1) * 255);
      data[at * 4 + 3] = 255;
    }
  }
  const texture = repeating(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Old planks: grain running along them, dark gaps between. */
function woodTexture(): Texture {
  const size = 256;
  const random = seeded(523);
  const streaks = tileNoise(size, 32, 3, random);
  const stain = tileNoise(size, 4, 3, random);
  const data = new Uint8Array(size * size * 4);
  const planks = 5;
  const plankHeight = size / planks;
  const tones = Array.from({ length: planks }, () => 0.84 + random() * 0.16);
  for (let y = 0; y < size; y += 1) {
    const plank = Math.min(planks - 1, Math.floor(y / plankHeight));
    const inPlank = Math.min(y - plank * plankHeight, (plank + 1) * plankHeight - y);
    for (let x = 0; x < size; x += 1) {
      const at = y * size + x;
      // Read the noise squeezed along x: long streaks of grain.
      const grain = streaks[y * size + ((x >> 3) % size)];
      let value = tones[plank] * (0.8 + (grain - 0.5) * 0.42 + (stain[at] - 0.5) * 0.24);
      if (inPlank < 1.5) value *= 0.5;
      else if (inPlank < 3) value *= 0.82;
      data[at * 4] = Math.round(clamp(value, 0, 1) * 255);
      data[at * 4 + 1] = Math.round(clamp(value * 0.97, 0, 1) * 255);
      data[at * 4 + 2] = Math.round(clamp(value * 0.93, 0, 1) * 255);
      data[at * 4 + 3] = 255;
    }
  }
  const texture = repeating(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

// --------------------------------------------------------------------- Hoop

/**
 * The ring is turned a little toward the keeper so it reads as a ring, while
 * fish still pass through it swimming along x. Seen along x the opening is
 * narrowed by the turn: (radius - tube) * cos(yaw) is just over 1.2.
 */
const HOOP = { radius: 1.4, tube: 0.115, yaw: 0.36 };

function buildHoop(builder: Builder, dims: TankDims): Built {
  const x = toyX(dims);
  const z = -4.2;
  const ground = floorHeight(x, z, dims);
  const centre = ground + 0.23 + HOOP.radius + HOOP.tube;
  const rose = new Color("#c4695d");
  const worn = new Color("#dd9a86");
  const dusk = new Color("#6b4a52");
  const slate = new Color("#2f3a40");

  // The ring: its own colour on top, duller underneath where a film has settled.
  builder.add(new TorusGeometry(HOOP.radius, HOOP.tube, 12, 56), place(x, centre, z, 0, Math.PI / 2 + HOOP.yaw, 0), (point, normal, out) => {
    const lift = clamp((point.y - (centre - HOOP.radius)) / (HOOP.radius * 2), 0, 1);
    out.copy(dusk).lerp(rose, smooth(0, 0.5, lift)).lerp(worn, Math.max(0, normal.y) * 0.35 * lift);
  });
  // A collar where the ring sits on its post, the post, and a stone foot half sunk in the sand.
  const bottom = centre - HOOP.radius - HOOP.tube;
  builder.add(new SphereGeometry(0.17, 12, 8), place(x, bottom + 0.05, z, 0, 0, 0, 1, 0.8, 1), slate);
  builder.add(new CylinderGeometry(0.065, 0.085, bottom - ground + 0.2, 10, 1), place(x, (bottom + ground) / 2 - 0.05, z), slate);
  const random = seeded(17);
  builder.add(stoneGeometry(random, 12), place(x, ground + 0.02, z, 0, 0.6, 0, 0.5, 0.16, 0.42), (point, _normal, out) => {
    out.copy(slate).multiplyScalar(0.8 + 0.5 * clamp((point.y - ground) / 0.2, 0, 1));
  });

  return { spot: { x, y: centre, z }, obstacles: [], clearing: { x, z, radius: 1.5 }, roughness: 0.5, map: null };
}

// ------------------------------------------------------------------- Castle

function buildCastle(builder: Builder, dims: TankDims): Built {
  const x = toyX(dims) + 0.15;
  const z = -5.25;
  const ground = floorHeight(x, z, dims) - 0.06;
  const yaw = -0.16;
  const scale = 1.25;
  const base = place(x, ground, z, 0, yaw, 0, scale);
  const put = (local: Matrix4) => new Matrix4().multiplyMatrices(base, local);
  const random = seeded(41);

  const stone = new Color("#b0a185");
  const pale = new Color("#d0c4a6");
  const damp = new Color("#6a6753");
  const moss = new Color("#586b49");
  const dark = new Color("#161d20");
  // Weathered: damp and green at the foot, silt and a little moss on whatever faces up, bare stone between.
  const weathered: Paint = (point, normal, out) => {
    const lift = clamp((point.y - ground) / (2.6 * scale), 0, 1);
    out.copy(damp).lerp(stone, smooth(0.02, 0.3, lift)).lerp(pale, smooth(0.5, 1, lift) * 0.5);
    out.lerp(moss, Math.max(0, normal.y) * (0.34 - 0.2 * lift) + (1 - smooth(0, 0.16, lift)) * 0.2);
    out.multiplyScalar(0.9 + fleck(point) * 0.2);
  };

  /** A round tower with a ledge at the top and battlements, some of them fallen. */
  const tower = (tx: number, tz: number, radius: number, height: number, merlons: number, missing: number[]) => {
    builder.add(new CylinderGeometry(radius * 0.9, radius, height, 18, 5), put(place(tx, height / 2, tz, 0, random() * 6, 0)), weathered);
    builder.add(new CylinderGeometry(radius * 1.02, radius * 0.9, 0.16, 18, 1), put(place(tx, height + 0.06, tz)), weathered);
    for (let merlon = 0; merlon < merlons; merlon += 1) {
      if (missing.includes(merlon)) continue;
      const angle = (merlon / merlons) * Math.PI * 2;
      builder.add(new BoxGeometry(radius * 0.46, 0.2, 0.13), put(place(tx + Math.sin(angle) * radius * 0.93, height + 0.23, tz + Math.cos(angle) * radius * 0.93, 0, angle, 0)), weathered);
    }
    // Arrow slits, facing the keeper.
    for (const [share, turn] of [
      [0.42, 0.25],
      [0.72, -0.2],
    ]) {
      builder.add(new BoxGeometry(0.07, 0.26, 0.05), put(place(tx + Math.sin(turn) * radius * 0.94, height * share, tz + Math.cos(turn) * radius * 0.94, 0, turn, 0)), dark);
    }
  };
  tower(-0.82, 0, 0.47, 1.85, 7, [2, 3]);
  tower(0.84, -0.12, 0.56, 2.55, 8, [5, 6, 0]);

  // The wall between them, with an arched gate right through it.
  const wall = new Shape();
  const half = 0.7;
  const tall = 1.28;
  const gate = 0.27;
  const spring = 0.5;
  wall.moveTo(-half, 0);
  wall.lineTo(-gate, 0);
  wall.lineTo(-gate, spring);
  wall.absarc(0, spring, gate, Math.PI, 0, true);
  wall.lineTo(gate, 0);
  wall.lineTo(half, 0);
  wall.lineTo(half, tall);
  wall.lineTo(-half, tall);
  wall.closePath();
  const wallGeometry = new ExtrudeGeometry(wall, { depth: 0.34, bevelEnabled: false, curveSegments: 10 });
  // Extruded shapes are textured in world units: bring the courses of stone to the towers' scale.
  const wallUv = wallGeometry.getAttribute("uv");
  for (let at = 0; at < wallUv.count; at += 1) wallUv.setXY(at, wallUv.getX(at) * 0.5, wallUv.getY(at) * 0.42);
  builder.add(wallGeometry, put(place(0.02, 0, -0.12)), weathered);
  for (let merlon = 0; merlon < 4; merlon += 1) {
    if (merlon === 2) continue;
    builder.add(new BoxGeometry(0.2, 0.18, 0.3), put(place(-0.36 + merlon * 0.26, tall + 0.09, 0.05)), weathered);
  }
  // A raised band of stones round the arch.
  builder.add(new TorusGeometry(gate + 0.03, 0.045, 6, 14, Math.PI), put(place(0.02, spring, 0.23)), weathered);

  // Blocks that have come down, and rocks the sand has drifted against.
  for (const [bx, bz, turn, size] of [
    [1.25, 0.72, 0.5, 0.2],
    [-0.35, 0.78, 1.1, 0.15],
    [1.55, 0.3, 0.2, 0.13],
  ]) {
    builder.add(new BoxGeometry(size * 1.5, size, size), put(place(bx, size * 0.28, bz, 0.25, turn, 0.18)), weathered);
  }
  for (const [bx, bz, size] of [
    [-1.42, 0.3, 0.3],
    [1.5, -0.45, 0.34],
    [-0.1, -0.5, 0.4],
    [0.5, 0.5, 0.16],
  ]) {
    builder.add(stoneGeometry(random, 10), put(place(bx, size * 0.2, bz, 0, random() * 6, 0, size * 1.3, size * 0.6, size)), weathered);
  }

  const turned = (lx: number, lz: number) => ({ x: x + (lx * Math.cos(yaw) + lz * Math.sin(yaw)) * scale, z: z + (-lx * Math.sin(yaw) + lz * Math.cos(yaw)) * scale });
  const obstacles: Obstacle[] = [
    { ...turned(-0.82, 0), radius: 0.62 * scale, top: ground + 2.2 * scale },
    { ...turned(0.02, 0), radius: 0.5 * scale, top: ground + 1.5 * scale },
    { ...turned(0.84, -0.12), radius: 0.7 * scale, top: ground + 2.9 * scale },
  ];
  return { spot: { x: x - 0.15, y: ground + 1.5, z: z + 2.15 }, obstacles, clearing: { x, z, radius: 2.2 }, roughness: 0.95, map: "stone" };
}

// -------------------------------------------------------------------- Chest

function buildChest(builder: Builder, pearls: Builder, dims: TankDims): Built {
  const x = toyX(dims) + 0.1;
  const z = -5.0;
  const ground = floorHeight(x, z, dims) - 0.09;
  const yaw = -0.3;
  const scale = 1.3;
  // It has settled a little to one side.
  const base = place(x, ground, z, 0.02, yaw, 0.05, scale);
  const put = (local: Matrix4) => new Matrix4().multiplyMatrices(base, local);
  const random = seeded(73);

  const wide = 1.7;
  const tall = 0.8;
  const deep = 1.0;
  const wood = new Color("#6a5241");
  const soaked = new Color("#33302c");
  const brass = new Color("#a98a4a");
  const dull = new Color("#5a4f33");
  const hollow = new Color("#0e1416");
  const gold = new Color("#a8873c");
  const planks: Paint = (point, normal, out) => {
    const lift = clamp((point.y - ground) / (1.5 * scale), 0, 1);
    out.copy(soaked).lerp(wood, smooth(0, 0.3, lift));
    out.multiplyScalar(0.9 + fleck(point) * 0.14 + Math.max(0, normal.y) * 0.1);
  };
  const metal: Paint = (point, _normal, out) => {
    out.copy(dull).lerp(brass, 0.35 + fleck(point) * 0.5);
  };

  // The box, its dark inside, and the brass that holds it together.
  builder.add(new BoxGeometry(wide, tall, deep, 3, 2, 2), put(place(0, tall / 2, 0)), planks);
  builder.add(new BoxGeometry(wide - 0.12, 0.02, deep - 0.12), put(place(0, tall + 0.001, 0)), hollow);
  for (const strap of [-0.52, 0.52]) builder.add(new BoxGeometry(0.11, tall + 0.03, deep + 0.04), put(place(strap, tall / 2, 0)), metal);
  builder.add(new BoxGeometry(wide + 0.03, 0.07, deep + 0.03), put(place(0, tall - 0.035, 0)), metal);
  builder.add(new BoxGeometry(0.24, 0.28, 0.05), put(place(0, tall - 0.2, deep / 2 + 0.02)), metal);

  // The lid: a low barrel vault hinged along the back, standing ajar.
  const open = -0.62;
  const hinge = place(0, tall, -deep / 2, open, 0, 0);
  const lid = (local: Matrix4) => put(new Matrix4().multiplyMatrices(hinge, local));
  const vault = (length: number, radius: number) => new CylinderGeometry(radius, radius, length, 14, 1, false, 0, Math.PI);
  // A half cylinder with its axis along x and its round side up, squashed low; the hinge is its back edge.
  const dome = (grow: number) => place(0, 0, deep / 2, 0, 0, Math.PI / 2, 0.56 * grow, 1, grow);
  builder.add(vault(wide, deep / 2), lid(dome(1)), planks);
  builder.add(new BoxGeometry(wide, 0.03, deep), lid(place(0, 0, deep / 2)), hollow);
  for (const strap of [-0.52, 0.52]) builder.add(vault(0.11, deep / 2), lid(new Matrix4().multiplyMatrices(place(strap, 0, 0), dome(1.03))), metal);
  builder.add(new BoxGeometry(wide + 0.03, 0.06, 0.06), lid(place(0, 0.01, deep)), metal);

  // What is inside: a heap of old gold, and pearls on top of it and spilled on the sand.
  builder.add(stoneGeometry(random, 12), put(place(0, tall - 0.04, 0.02, 0, 0, 0, 0.72, 0.17, 0.4)), (point, _normal, out) => {
    out.copy(gold).multiplyScalar(0.55 + fleck(point) * 0.7);
  });
  const pearl = new Color("#f1e9df");
  const heap: Array<[number, number, number, number]> = [
    [-0.42, 0.08, 0.18, 0.085],
    [-0.2, 0.13, 0.26, 0.1],
    [0.04, 0.15, 0.16, 0.105],
    [0.27, 0.12, 0.27, 0.09],
    [0.48, 0.08, 0.14, 0.08],
    [-0.08, 0.1, 0.38, 0.075],
    [0.16, 0.09, 0.4, 0.07],
    [-0.33, 0.1, -0.05, 0.08],
    [0.36, 0.11, -0.02, 0.085],
  ];
  for (const [px, py, pz, size] of heap) pearls.add(new SphereGeometry(size, 12, 9), put(place(px, tall + py, pz)), pearl);
  for (const [px, pz, size] of [
    [-0.5, 0.92, 0.085],
    [0.2, 1.08, 0.07],
    [0.62, 0.86, 0.075],
  ]) {
    const spilled = new Vector3(px, 0, pz).applyMatrix4(base);
    pearls.add(new SphereGeometry(size * scale, 12, 9), place(spilled.x, floorHeight(spilled.x, spilled.z, dims) + size * scale * 0.75, spilled.z), pearl);
  }

  return { spot: { x, y: ground + 1.7, z: z + 2.1 }, obstacles: [{ x, z, radius: 1.3, top: ground + 1.9 }], clearing: { x, z, radius: 1.8 }, roughness: 0.82, map: "wood" };
}

// ------------------------------------------------------------------ The part

export function createToy(shared: Shared): Toy {
  const object = new Group();
  const material = tankMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }), shared, { caustics: 1.5 });
  const pearlMaterial = tankMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.17, metalness: 0, envMapIntensity: 1.5 }), shared, { caustics: 1.2 });
  const body = new Mesh(new BufferGeometry(), material);
  const pearls = new Mesh(new BufferGeometry(), pearlMaterial);
  for (const mesh of [body, pearls]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }
  const textures: { stone: Texture | null; wood: Texture | null } = { stone: null, wood: null };
  let built: Built = { spot: { x: 2.1, y: -2.2, z: -4.2 }, obstacles: [], clearing: { x: 2.1, z: -4.2, radius: 1.4 }, roughness: 0.8, map: null };
  let count = 0;

  return {
    object,
    set(theme, dims) {
      const builder = new Builder();
      const pearlBuilder = new Builder();
      if (theme === "castle") built = buildCastle(builder, dims);
      else if (theme === "chest") built = buildChest(builder, pearlBuilder, dims);
      else built = buildHoop(builder, dims);
      body.geometry.dispose();
      body.geometry = builder.build();
      pearls.geometry.dispose();
      pearls.geometry = pearlBuilder.build();
      pearls.visible = pearlBuilder.vertexCount > 0;
      count = builder.triangles + pearlBuilder.triangles;

      if (built.map === "stone") textures.stone ??= stoneTexture();
      if (built.map === "wood") textures.wood ??= woodTexture();
      const map = built.map ? textures[built.map] : null;
      // A texture coming or going changes the shader.
      if ((material.map === null) !== (map === null)) material.needsUpdate = true;
      material.map = map;
      material.roughness = built.roughness;
    },
    spot: () => built.spot,
    obstacles: () => built.obstacles,
    clearing: () => built.clearing,
    triangles: () => count,
    dispose() {
      body.geometry.dispose();
      pearls.geometry.dispose();
      material.dispose();
      pearlMaterial.dispose();
      textures.stone?.dispose();
      textures.wood?.dispose();
    },
  };
}
