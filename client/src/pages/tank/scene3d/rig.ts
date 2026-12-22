/**
 * The tank's light and water: one lamp above, the glow the water scatters
 * back, and the haze that swallows distance. Everything in the box is lit by
 * this rig and reads its eased `state`, so a change of light theme, the lamp
 * switch or dirtier water moves through the whole scene together.
 *
 * The colours mirror the design tokens (`design/tokens.css`) and the light
 * themes of the 2D stage (`stage.module.css`).
 */
import { BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry } from "three";
import type { WebGLRenderer, WebGLRenderTarget } from "three";

import type { LightTheme } from "../tankLogic";
import { EYE_REST } from "./camera";
import type { RigState, TankDims } from "./contract";

type Palette = {
  /** The lamp. */
  key: string;
  top: string;
  mid: string;
  deep: string;
  ray: string;
  /** How strong this lamp is next to daylight. */
  power: number;
};

const PALETTES: Record<LightTheme, Palette> = {
  // Daylight over clear teal water.
  aqua: { key: "#f3fff8", top: "#2bc0b6", mid: "#0f7f92", deep: "#083f5a", ray: "#c9f0ea", power: 1 },
  // Warm dusk: gold at the surface, rose below it, plum in the deep.
  sunset: { key: "#ffd7a1", top: "#ffb066", mid: "#8e5f74", deep: "#1e2f49", ray: "#ffe1a8", power: 0.95 },
  // Moonlight: a cool, thin blue.
  moon: { key: "#cfe0ff", top: "#5aa4d6", mid: "#1f5a80", deep: "#072f45", ray: "#c5dcf7", power: 0.72 },
};

/** --abyss: the dim room around the tank. */
const ROOM = new Color("#061c26");
/** Green-brown of dirty water. */
const ALGAE = new Color("#8fae62");
/** Pale sand, for the light the floor bounces back up. */
const SAND = new Color("#e9dfc0");

const LIT_SECONDS = 0.6;
const MURK_SECONDS = 0.9;

export class Rig {
  readonly state: RigState = {
    lit: 1,
    murk: 0,
    key: new Color(),
    top: new Color(),
    mid: new Color(),
    deep: new Color(),
    ray: new Color(),
    haze: new Color(),
    room: ROOM.clone(),
  };

  private scene: Scene;
  private pmrem: PMREMGenerator;
  private envTarget: WebGLRenderTarget | null = null;
  private envTheme: LightTheme | null = null;

  private hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  private key = new DirectionalLight(0xffffff, 1);
  private fill = new DirectionalLight(0xffffff, 1);
  private fog = new Fog(0x000000, 1, 100);

  private theme: LightTheme = "aqua";
  private wantLit = 1;
  private wantMurk = 0;
  private power = 1;
  private depth = 7;
  private scratch = new Color();

  constructor(scene: Scene, renderer: WebGLRenderer) {
    this.scene = scene;
    this.pmrem = new PMREMGenerator(renderer);
    // The lamp hangs over the tank, a little toward the keeper, so the side of a fish facing the glass is lit.
    this.key.position.set(1.5, 12, 5);
    this.key.target.position.set(0, -2, -3.5);
    // A soft push from the room side, so nothing facing the glass goes black.
    this.fill.position.set(-3, 1, 14);
    this.fill.target.position.set(0, 0, -3.5);
    scene.add(this.hemi, this.key, this.key.target, this.fill, this.fill.target);
    scene.fog = this.fog;
    this.set("aqua", true, 0, true);
  }

  setDims(dims: TankDims) {
    this.depth = dims.depth;
  }

  /** Where the light should go. It eases there unless `immediate`. */
  set(theme: LightTheme, lit: boolean, murk: number, immediate = false) {
    this.theme = theme;
    this.wantLit = lit ? 1 : 0;
    this.wantMurk = Math.min(1, Math.max(0, murk));
    this.power = PALETTES[theme].power;
    if (this.envTheme !== theme) this.bakeSurroundings(theme);
    if (immediate) {
      const palette = PALETTES[theme];
      this.state.lit = this.wantLit;
      this.state.murk = this.wantMurk;
      this.state.key.set(palette.key);
      this.state.top.set(palette.top);
      this.state.mid.set(palette.mid);
      this.state.deep.set(palette.deep);
      this.state.ray.set(palette.ray);
    }
    this.update(0);
  }

  /** True while the light is still moving toward what was asked for. */
  get settling(): boolean {
    return Math.abs(this.state.lit - this.wantLit) > 0.002 || Math.abs(this.state.murk - this.wantMurk) > 0.002;
  }

  update(dt: number) {
    const { state } = this;
    const palette = PALETTES[this.theme];
    const ease = (seconds: number) => (dt <= 0 ? 0 : 1 - Math.exp((-dt * 3) / seconds));
    const step = ease(LIT_SECONDS);
    state.lit += (this.wantLit - state.lit) * step;
    state.murk += (this.wantMurk - state.murk) * ease(MURK_SECONDS);
    state.key.lerp(this.scratch.set(palette.key), step);
    state.top.lerp(this.scratch.set(palette.top), step);
    state.mid.lerp(this.scratch.set(palette.mid), step);
    state.deep.lerp(this.scratch.set(palette.deep), step);
    state.ray.lerp(this.scratch.set(palette.ray), step);

    const { lit, murk } = state;

    // Distance fades into the water's own colour; dirty water turns it green-brown and brings it closer.
    state.haze.copy(state.mid).lerp(state.deep, 0.5);
    state.haze.lerp(this.scratch.copy(ALGAE).lerp(state.mid, 0.35), murk * 0.66);
    state.haze.lerp(this.scratch.copy(ROOM).lerp(state.deep, 0.2), (1 - lit) * 0.86);
    this.fog.color.copy(state.haze);
    this.fog.near = EYE_REST.z + 0.4 - murk * 2;
    this.fog.far = EYE_REST.z + this.depth * (2.7 - 1.9 * murk);
    this.scene.background = state.room;

    this.key.color.copy(state.key);
    this.key.intensity = 3.1 * this.power * lit * (1 - murk * 0.35);
    this.hemi.color.copy(state.top).lerp(this.scratch.set(0xffffff), 0.35);
    this.hemi.groundColor.copy(state.mid).lerp(SAND, 0.4 * lit);
    // With the lamp off only the room's glow is left: enough to tell one fish from another, never enough to out-shine the plants.
    this.hemi.intensity = 0.075 + 1.135 * this.power * lit;
    this.fill.color.copy(state.top).lerp(this.scratch.set(0xffffff), 0.55);
    this.fill.intensity = 0.045 + 0.555 * lit;
    this.scene.environmentIntensity = 0.02 + 0.84 * this.power * lit;
  }

  dispose() {
    this.scene.remove(this.hemi, this.key, this.key.target, this.fill, this.fill.target);
    this.scene.fog = null;
    this.scene.environment = null;
    this.envTarget?.dispose();
    this.pmrem.dispose();
  }

  /**
   * What a glossy scale reflects: the bright lamp overhead, lit water around
   * and pale sand below. Baked once per light theme into the scene's
   * environment map.
   */
  private bakeSurroundings(theme: LightTheme) {
    const palette = PALETTES[theme];
    const surroundings = new Scene();
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uKey: { value: new Color(palette.key) },
        uTop: { value: new Color(palette.top) },
        uMid: { value: new Color(palette.mid) },
        uDeep: { value: new Color(palette.deep) },
        uSand: { value: SAND.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uKey;
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uDeep;
        uniform vec3 uSand;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 colour = mix(uDeep, uMid, smoothstep(-0.9, 0.05, h));
          colour = mix(colour, uTop, smoothstep(0.0, 0.75, h));
          // The floor's pale bounce.
          colour += uSand * uMid * 0.6 * (1.0 - smoothstep(-1.0, -0.15, h));
          // The lamp: a long bright bar over the tank, seen through the surface.
          float along = 1.0 - smoothstep(0.2, 0.95, abs(dir.x));
          float across = 1.0 - smoothstep(0.0, 0.42, abs(dir.z - 0.18));
          colour += uKey * 9.0 * along * across * smoothstep(0.55, 0.9, h);
          gl_FragColor = vec4(colour, 1.0);
        }
      `,
    });
    const geometry = new SphereGeometry(10, 32, 16);
    surroundings.add(new Mesh(geometry, material));
    const target = this.pmrem.fromScene(surroundings, 0.035);
    this.envTarget?.dispose();
    this.envTarget = target;
    this.envTheme = theme;
    this.scene.environment = target.texture;
    geometry.dispose();
    material.dispose();
  }
}
