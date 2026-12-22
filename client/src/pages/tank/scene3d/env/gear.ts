/**
 * The equipment, as the keeper fitted it.
 *
 *   filter  an intake tube hanging in the back left corner; when the filter
 *           is clogged its strainer is wrapped in brown-green growth
 *   heater  a glass tube with a coil on the right pane; its lamp and coil
 *           glow while it is heating
 *   air     a stone on the sand with its hose, when an air pump is fitted
 *
 * They say something about the tank's state, so the planting keeps the view
 * of them open (see where plants.ts places its tall growth).
 */
import { AdditiveBlending, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { IUniform } from "three";

import { floorHeight, PANE_HEIGHT } from "../contract";
import type { EnvFrame, EnvSettings, TankDims } from "../contract";
import { Builder } from "./build";
import type { Clearing } from "./plants";
import { curve, stoneGeometry, tube } from "./shapes";
import { clamp, seeded, tankMaterial } from "./shared";
import type { Shared } from "./shared";

export type GearSettings = Pick<EnvSettings, "airPump" | "heater" | "filterClogged">;

export type Gear = {
  object: Group;
  set(settings: GearSettings, dims: TankDims): void;
  update(frame: EnvFrame): void;
  /** Where the air stone lets its bubbles go, when there is one. */
  airStone(): { x: number; y: number; z: number } | null;
  clearings(): Clearing[];
  triangles(): number;
  dispose(): void;
};

const TOP = PANE_HEIGHT / 2;
const UP = new Vector3(0, 1, 0);

const move = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(sx, sy, sz));

/** Where the filter intake hangs: in the back left corner. */
export const filterPlace = (dims: TankDims) => ({ x: -(dims.halfWidth - 0.62), z: -dims.depth + 0.52 });
/** Where the heater hangs: on the right pane, in the front half. */
export const heaterPlace = (dims: TankDims) => ({ x: dims.halfWidth - 0.2, z: -2.9 });
/** Where the air stone lies: left of the middle, toward the back. */
export const airPlace = (dims: TankDims) => ({ x: Math.max(-2.4, -(dims.halfWidth - 3.2)), z: -5.35 });

export function createGear(shared: Shared): Gear {
  const object = new Group();
  const heat: IUniform<Color> = { value: new Color(0, 0, 0) };
  const material = tankMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0 }), shared, { glow: heat, caustics: 1 });
  const body = new Mesh(new BufferGeometry(), material);

  // The heater's glass is clear: all that shows of it is what it reflects, so it only ever adds light.
  const glassMaterial = tankMaterial(new MeshStandardMaterial({ color: "#1b3236", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending, envMapIntensity: 1.6 }), shared, { caustics: 0.5 });
  const glass = new Mesh(new BufferGeometry(), glassMaterial);
  glass.renderOrder = 3;

  // The warm halo round the heater's lamp: light, not matter.
  const haloMaterial = new ShaderMaterial({
    uniforms: { uHeat: heat },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec2 aCorner;
      varying vec2 vAt;
      void main() {
        vAt = aCorner;
        vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        mvPosition.xy += aCorner * 0.42;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHeat;
      varying vec2 vAt;
      void main() {
        float fall = max(0.0, 1.0 - length(vAt));
        gl_FragColor = vec4(uHeat * (fall * fall * 0.22 + pow(fall, 9.0) * 0.6), 1.0);
      }
    `,
  });
  const halo = new Mesh(new BufferGeometry(), haloMaterial);
  halo.renderOrder = 7;

  for (const mesh of [body, glass, halo]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }

  let stone: { x: number; y: number; z: number } | null = null;
  let spots: Clearing[] = [];
  let count = 0;
  let wantHeat = 0;
  let heatNow = 0;
  const warm = new Color("#ffb04a");

  return {
    object,
    set(settings, dims) {
      const builder = new Builder("aGlow", 1);
      const still = [0];
      const plastic = new Color("#26343a");
      const pale = new Color("#3d4f55");
      const slot = new Color("#0a1114");
      spots = [];

      // ---------------------------------------------------- Filter intake
      {
        const { x, z } = filterPlace(dims);
        const strainerTop = 2.85;
        const strainerFoot = 1.55;
        // The lift tube, up and out over the rim.
        builder.add(new CylinderGeometry(0.07, 0.07, TOP + 0.3 - strainerTop, 10, 1, true), move(x, (TOP + 0.3 + strainerTop) / 2, z), plastic, still);
        // The strainer: a wider body with rows of slots.
        const strainer = new CylinderGeometry(0.125, 0.125, strainerTop - strainerFoot, 14, 22);
        builder.add(
          strainer,
          move(x, (strainerTop + strainerFoot) / 2, z),
          (point, _normal, out) => {
            const row = (point.y - strainerFoot) / (strainerTop - strainerFoot);
            const slotted = row > 0.06 && row < 0.9 && Math.round(row * 22) % 2 === 0;
            out.copy(slotted ? slot : pale);
          },
          still,
        );
        builder.add(new SphereGeometry(0.125, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), move(x, strainerFoot, z, 1, 0.7, 1), pale, still);
        builder.add(new CylinderGeometry(0.09, 0.125, 0.12, 14, 1), move(x, strainerTop + 0.06, z), plastic, still);
        // A sucker holding it to the back pane.
        builder.add(new CylinderGeometry(0.05, 0.05, z + dims.depth, 8, 1), new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, strainerTop + 0.5, (z - dims.depth) / 2), plastic, still);
        if (settings.filterClogged) {
          // Clogged: a brown-green mass has grown over the strainer, with strands hanging off it.
          const random = seeded(2718);
          const brown = new Color("#4a4324");
          const green = new Color("#39502a");
          const ochre = new Color("#6c6336");
          const mottled = (point: Vector3, _normal: Vector3, out: Color) => {
            const value = Math.sin(point.y * 9 + point.x * 14) * 0.5 + 0.5;
            out.copy(brown).lerp(green, value).lerp(ochre, clamp(Math.sin(point.y * 23 + point.z * 17), 0, 1) * 0.4);
          };
          builder.add(stoneGeometry(random, 12), move(x, (strainerTop + strainerFoot) / 2 - 0.02, z, 0.21, 0.78, 0.21), mottled, still);
          for (let lump = 0; lump < 12; lump += 1) {
            const angle = random() * Math.PI * 2;
            const y = strainerFoot - 0.05 + random() * (strainerTop - strainerFoot + 0.1);
            const size = 0.05 + random() * 0.06;
            builder.add(stoneGeometry(random, 7), move(x + Math.cos(angle) * 0.17, y, z + Math.sin(angle) * 0.17, size * 1.2, size, size * 1.2), mottled, still);
          }
          for (let strand = 0; strand < 9; strand += 1) {
            const angle = random() * Math.PI * 2;
            const from = new Vector3(x + Math.cos(angle) * 0.17, strainerFoot + random() * 1.0, z + Math.sin(angle) * 0.17);
            const hang = 0.25 + random() * 0.4;
            const to = new Vector3(from.x + Math.cos(angle) * 0.12, from.y - hang, from.z + Math.sin(angle) * 0.1);
            tube(builder, {
              spine: curve(from, from.clone().add(new Vector3(Math.cos(angle) * 0.1, -0.03, Math.sin(angle) * 0.1)), to.clone().addScaledVector(UP, hang * 0.4), to, 4),
              radius: (t) => 0.018 * (1 - 0.8 * t) + 0.004,
              sides: 4,
              colour: (t, out) => out.copy(green).lerp(ochre, t * 0.6),
            });
          }
        }
      }

      // ----------------------------------------------------------- Heater
      const glassBuilder = new Builder();
      let lamp: Vector3 | null = null;
      wantHeat = settings.heater === "heating" ? 1 : 0;
      if (settings.heater !== "none") {
        const { x, z } = heaterPlace(dims);
        const top = 3.25;
        const foot = 1.2;
        const radius = 0.1;
        const cap = 0.52;
        glassBuilder.add(new CylinderGeometry(radius, radius, top - foot, 16, 1, true), move(x, (top + foot) / 2, z), new Color(1, 1, 1));
        glassBuilder.add(new SphereGeometry(radius, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), move(x, foot, z), new Color(1, 1, 1));
        // Inside the glass: a ceramic core with the heating coil wound round it.
        const ceramic = new Color("#8f9a98");
        builder.add(new CylinderGeometry(0.03, 0.03, top - foot - 0.2, 8, 1), move(x, (top + foot) / 2 + 0.05, z), ceramic, still);
        const turns = 11;
        const coil: Vector3[] = [];
        for (let step = 0; step <= turns * 10; step += 1) {
          const angle = (step / 10) * Math.PI * 2;
          coil.push(new Vector3(x + Math.cos(angle) * 0.055, foot + 0.15 + (step / (turns * 10)) * (top - foot - 0.5), z + Math.sin(angle) * 0.055));
        }
        const wire = new Color("#8a6f4a");
        tube(builder, { spine: coil, radius: () => 0.011, sides: 4, colour: (_t, out) => out.copy(wire), extra: () => [0.55] });
        // The cap, with the lamp facing the keeper, and the cable up and over the rim.
        builder.add(new CylinderGeometry(radius + 0.012, radius + 0.012, cap, 16, 1), move(x, top + cap / 2 - 0.02, z), plastic, still);
        builder.add(new CylinderGeometry(0.035, radius + 0.012, 0.09, 16, 1), move(x, top + cap + 0.02, z), plastic, still);
        builder.add(new CylinderGeometry(0.022, 0.022, TOP + 0.3 - (top + cap), 6, 1, true), move(x, (TOP + 0.3 + top + cap) / 2, z), plastic, still);
        lamp = new Vector3(x - 0.06, top + cap * 0.55, z + radius + 0.006);
        builder.add(new SphereGeometry(0.034, 10, 8), move(lamp.x, lamp.y, lamp.z, 1, 1, 0.6), new Color("#5a4630"), [2.6]);
        // Two suckers hold it to the pane.
        for (const y of [foot + 0.35, top - 0.2]) {
          builder.add(new CylinderGeometry(0.07, 0.07, 0.1, 10, 1), new Matrix4().makeRotationZ(Math.PI / 2).setPosition(x + radius + 0.04, y, z), pale, still);
        }
        spots.push({ x: x - 0.3, z, radius: 0.75 });
      }
      glass.geometry.dispose();
      glass.geometry = glassBuilder.build();
      glass.visible = glassBuilder.vertexCount > 0;
      halo.geometry.dispose();
      halo.geometry = new BufferGeometry();
      halo.visible = false;
      if (lamp) {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute([lamp.x, lamp.y, lamp.z, lamp.x, lamp.y, lamp.z, lamp.x, lamp.y, lamp.z, lamp.x, lamp.y, lamp.z], 3));
        geometry.setAttribute("aCorner", new Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        halo.geometry = geometry;
      }

      // -------------------------------------------------------- Air stone
      stone = null;
      if (settings.airPump > 0) {
        const { x, z } = airPlace(dims);
        const ground = floorHeight(x, z, dims);
        const grey = new Color("#6c7f88");
        const random = seeded(99);
        // A porous stone bar lying half sunk in the sand, with a pebble or two against it; its hose runs under the sand.
        builder.add(
          new CylinderGeometry(0.075, 0.075, 0.46, 12, 1),
          new Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, ground + 0.035, z),
          (point, _normal, out) => {
            out.copy(grey).multiplyScalar(0.62 + 0.55 * clamp((point.y - ground) / 0.11, 0, 1));
          },
          still,
        );
        for (const [dx, dz, size] of [
          [-0.3, 0.07, 0.07],
          [0.28, -0.06, 0.055],
        ]) {
          builder.add(stoneGeometry(random, 7), move(x + dx, ground + size * 0.3, z + dz, size * 1.3, size * 0.7, size), new Color("#4a565c"), still);
        }
        stone = { x, y: ground + 0.11, z };
        spots.push({ x, z, radius: 0.55 });
      }

      body.geometry.dispose();
      body.geometry = builder.build();
      count = builder.triangles + glassBuilder.triangles;
    },
    update({ dt, motion }) {
      // The glow comes up and dies away like a filament; with motion off it simply is what it should be.
      heatNow = motion ? heatNow + (wantHeat - heatNow) * (1 - Math.exp(-dt * 4)) : wantHeat;
      heat.value.copy(warm).multiplyScalar(heatNow);
      halo.visible = heatNow > 0.01 && halo.geometry.getAttribute("position") !== undefined;
    },
    airStone: () => stone,
    clearings: () => spots,
    triangles: () => count,
    dispose() {
      for (const mesh of [body, glass, halo]) mesh.geometry.dispose();
      material.dispose();
      glassMaterial.dispose();
      haloMaterial.dispose();
    },
  };
}
