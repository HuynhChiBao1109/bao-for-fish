/**
 * What every part of the scenery shares: the uniforms that carry the rig's
 * light into the shaders, the GLSL they have in common, a noise texture, a
 * repeatable random source and the hook that lets ordinary lit materials
 * catch caustics and sway.
 */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UniformsLib, UniformsUtils, UnsignedByteType, Vector3, Vector4 } from "three";
import type { IUniform, MeshStandardMaterial, Texture } from "three";

import { SURFACE_Y } from "../contract";
import type { EnvFrame, TankDims } from "../contract";

/** The lamp: a slim bar over the tank, running along x. */
export const LAMP = { y: SURFACE_Y + 1.12, z: -3.4, halfDepth: 0.5 };
/** How far the mirrored floor and surface run past a side pane, to fill what the glass reflects. */
export const MIRROR_REACH = 6;
/** How many floating leaves can shade the sand (its shader loops over them). */
export const MAX_SHADE = 16;

type Uniforms = {
  uTime: IUniform<number>;
  /** 0 = lamp off, 1 = lamp on. */
  uLit: IUniform<number>;
  uMurk: IUniform<number>;
  /** The lamp's light as it arrives in the water: `lit`, thinned by dirt. Drives caustics and shafts. */
  uGlow: IUniform<number>;
  uKey: IUniform<Color>;
  uRay: IUniform<Color>;
  uTop: IUniform<Color>;
  uMid: IUniform<Color>;
  uDeep: IUniform<Color>;
  uHaze: IUniform<Color>;
  uRoom: IUniform<Color>;
  uHalfWidth: IUniform<number>;
  uDepth: IUniform<number>;
  uEye: IUniform<Vector3>;
  uCaustics: IUniform<Texture | null>;
  uNoise: IUniform<Texture>;
  /** Shade thrown on the sand from above: x, z, radius and strength of each patch. */
  uShade: IUniform<Vector4[]>;
  uShadeCount: IUniform<number>;
};

export type Shared = {
  uniforms: Uniforms;
  noise: Texture;
  update(frame: EnvFrame): void;
  setDims(dims: TankDims): void;
  dispose(): void;
};

export function createShared(dims: TankDims): Shared {
  const noise = noiseTexture();
  const uniforms: Uniforms = {
    uTime: { value: 0 },
    uLit: { value: 1 },
    uMurk: { value: 0 },
    uGlow: { value: 1 },
    uKey: { value: new Color() },
    uRay: { value: new Color() },
    uTop: { value: new Color() },
    uMid: { value: new Color() },
    uDeep: { value: new Color() },
    uHaze: { value: new Color() },
    uRoom: { value: new Color() },
    uHalfWidth: { value: dims.halfWidth },
    uDepth: { value: dims.depth },
    uEye: { value: new Vector3(0, 0.7, 15) },
    uCaustics: { value: null },
    uNoise: { value: noise },
    uShade: { value: Array.from({ length: MAX_SHADE }, () => new Vector4(0, 0, 1, 0)) },
    uShadeCount: { value: 0 },
  };
  return {
    uniforms,
    noise,
    update({ time, rig, eye }) {
      uniforms.uTime.value = time;
      uniforms.uLit.value = rig.lit;
      uniforms.uMurk.value = rig.murk;
      uniforms.uGlow.value = rig.lit * (1 - 0.82 * Math.min(1, rig.murk * 1.15));
      uniforms.uKey.value.copy(rig.key);
      uniforms.uRay.value.copy(rig.ray);
      uniforms.uTop.value.copy(rig.top);
      uniforms.uMid.value.copy(rig.mid);
      uniforms.uDeep.value.copy(rig.deep);
      uniforms.uHaze.value.copy(rig.haze);
      uniforms.uRoom.value.copy(rig.room);
      uniforms.uEye.value.set(eye.x, eye.y, eye.z);
    },
    setDims(next) {
      uniforms.uHalfWidth.value = next.halfWidth;
      uniforms.uDepth.value = next.depth;
    },
    dispose() {
      noise.dispose();
    },
  };
}

/** The scene's fog uniforms, for a ShaderMaterial made with `fog: true`. */
export function fogUniforms(): Record<string, IUniform> {
  return UniformsUtils.clone(UniformsLib.fog);
}

/**
 * Declarations and helpers shared by every fragment shader of the scenery.
 * The tank's floor, surface and back are also built once more past each pane,
 * mirrored, so the glass has something to reflect; `unmirror` folds a point of
 * that reflection back to the place in the tank it shows.
 */
export const ENV_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uLit;
  uniform float uMurk;
  uniform float uGlow;
  uniform vec3 uKey;
  uniform vec3 uRay;
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uDeep;
  uniform vec3 uHaze;
  uniform vec3 uRoom;
  uniform float uHalfWidth;
  uniform float uDepth;
  uniform vec3 uEye;
  uniform sampler2D uCaustics;
  uniform sampler2D uNoise;

  const float SURFACE_Y = ${SURFACE_Y.toFixed(3)};
  const float LAMP_Z = ${LAMP.z.toFixed(3)};

  vec3 unmirror(vec3 p) {
    float x = abs(p.x);
    if (x > uHalfWidth) x = 2.0 * uHalfWidth - x;
    float z = p.z < -uDepth ? -2.0 * uDepth - p.z : p.z;
    return vec3(p.x < 0.0 ? -x : x, p.y, z);
  }

  // The lamp is a bar over the middle of the tank: its light pools under it and thins toward the panes and the far ends.
  float lampPool(vec3 p) {
    float across = (p.z - LAMP_Z) / 3.3;
    float along = p.x / (uHalfWidth + 1.2);
    return exp(-across * across) * (1.0 - 0.5 * along * along);
  }

  // The moving net of light a rippled surface throws down, at a point in the water.
  float causticAt(vec3 p) {
    vec2 uv = (p.xz + p.y * vec2(0.07, 0.2)) * 0.2;
    float net = texture2D(uCaustics, uv).r;
    float patches = texture2D(uNoise, uv * 0.31 + uTime * 0.004).r;
    return net * (0.4 + 1.2 * patches);
  }

  // A little noise to keep long dark gradients from banding.
  float grainAt(vec2 at) {
    return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  }
`;

// ------------------------------------------------------------ Lit materials

export type TankMaterialOptions = {
  /** Soft plants: vertices carry `aSway` (reach, phase, flutter) and lean with the current. */
  sway?: boolean;
  /** Vertices carry `aGlow`: how much of `glow` each one emits (lamp faces, a heater's coil). */
  glow?: IUniform<Color>;
  /** How strongly caustics play on it; 0 for things above the water. */
  caustics?: number;
  /** Extra GLSL run on `diffuseColor` before lighting; it may use `vEnvWorld` and everything in `ENV_GLSL`, and lower `envShade`. */
  tint?: string;
  /** Declarations the `tint` code needs. */
  pars?: string;
  /** Thin leaves let light through: this much of the lamp shows on a face whichever way it looks. */
  translucent?: number;
};

/**
 * Makes a standard material part of the tank: it catches the caustics the
 * surface throws, and (optionally) sways and glows. Fog, the rig's lights and
 * its environment map already reach it as they are.
 */
export function tankMaterial<T extends MeshStandardMaterial>(material: T, shared: Shared, options: TankMaterialOptions = {}): T {
  const { sway = false, glow, caustics = 1, tint = "", pars = "", translucent = 0 } = options;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared.uniforms);
    if (glow) shader.uniforms.uEmit = glow;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vEnvWorld;
        ${sway ? "uniform float uTime;\nattribute vec3 aSway;" : ""}
        ${glow ? "attribute float aGlow;\nvarying float vEnvGlow;" : ""}`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        ${
          sway
            ? /* glsl */ `
          // A slow current: the whole bed leans together, each plant a little out of step, tips most of all.
          float swayPhase = aSway.y + transformed.y * 0.42;
          float swayLean = sin(uTime * 0.52 + swayPhase) * 0.6 + sin(uTime * 0.23 + aSway.y * 0.37) * 0.55 + sin(uTime * 0.91 + swayPhase * 1.7) * 0.16;
          transformed.x += swayLean * aSway.x;
          transformed.z += (cos(uTime * 0.41 + swayPhase * 1.3) * 0.5 + sin(uTime * 0.19 + aSway.y) * 0.3) * aSway.x * 0.7;
          transformed.y += sin(uTime * 1.1 + aSway.y * 5.0 + transformed.x * 2.0) * aSway.z;`
            : ""
        }
        ${glow ? "vEnvGlow = aGlow;" : ""}
        vEnvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vEnvWorld;
        ${glow ? "uniform vec3 uEmit;\nvarying float vEnvGlow;" : ""}
        ${ENV_GLSL}
        ${pars}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        // How much of the lamp reaches this point: 1 in the open, less under something that floats above.
        float envShade = 1.0;
        ${tint}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        ${
          caustics > 0
            ? /* glsl */ `{
          vec3 envPoint = unmirror(vEnvWorld);
          vec3 envNormal = inverseTransformDirection(normal, viewMatrix);
          // Light comes from above: faces that look up catch the net, walls only a little of it.
          float envFacing = mix(0.28, 1.0, smoothstep(-0.35, 0.75, envNormal.y));
          float envWet = 1.0 - smoothstep(SURFACE_Y - 0.06, SURFACE_Y + 0.02, envPoint.y);
          float envNet = causticAt(envPoint) * lampPool(envPoint) * envFacing * envWet * envShade;
          // The net is the lamp's own light gathered by the ripples, so it takes the lamp's colour: softer under the moon and at sunset.
          totalEmissiveRadiance += diffuseColor.rgb * uRay * uKey * (envNet * uGlow * ${caustics.toFixed(3)});
        }`
            : ""
        }
        ${translucent > 0 ? `totalEmissiveRadiance += diffuseColor.rgb * uKey * (uLit * ${translucent.toFixed(3)});` : ""}
        ${glow ? "totalEmissiveRadiance += uEmit * vEnvGlow;" : ""}`,
      );
  };
  material.customProgramCacheKey = () => `tank-env|${sway}|${glow ? 1 : 0}|${caustics}|${translucent}|${tint}|${pars}`;
  return material;
}

// ------------------------------------------------------------------- Chance

/** A repeatable random source: the same seed always grows the same tank. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
export const smooth = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

// -------------------------------------------------------------------- Noise

/**
 * Smooth noise that repeats seamlessly: `cells` lattice cells across the
 * tile, each octave twice as fine and half as strong. Values are 0–1.
 */
export function tileNoise(size: number, cells: number, octaves: number, random: () => number): Float32Array {
  const out = new Float32Array(size * size);
  let strength = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    const count = cells << octave;
    const lattice = new Float32Array(count * count);
    for (let index = 0; index < lattice.length; index += 1) lattice[index] = random();
    for (let y = 0; y < size; y += 1) {
      const fy = (y / size) * count;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const wy = ty * ty * (3 - 2 * ty);
      const row0 = (y0 % count) * count;
      const row1 = ((y0 + 1) % count) * count;
      for (let x = 0; x < size; x += 1) {
        const fx = (x / size) * count;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const wx = tx * tx * (3 - 2 * tx);
        const xa = x0 % count;
        const xb = (x0 + 1) % count;
        const top = lattice[row0 + xa] + (lattice[row0 + xb] - lattice[row0 + xa]) * wx;
        const bottom = lattice[row1 + xa] + (lattice[row1 + xb] - lattice[row1 + xa]) * wx;
        out[y * size + x] += (top + (bottom - top) * wy) * strength;
      }
    }
    total += strength;
    strength *= 0.5;
  }
  for (let index = 0; index < out.length; index += 1) out[index] /= total;
  return out;
}

/** Four unrelated layers of repeating noise in one texture: r and g are broad, b and a finer. */
function noiseTexture(): Texture {
  const size = 256;
  const random = seeded(4127);
  const layers = [tileNoise(size, 4, 4, random), tileNoise(size, 4, 4, random), tileNoise(size, 8, 4, random), tileNoise(size, 8, 4, random)];
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    for (let channel = 0; channel < 4; channel += 1) {
      // Stretch the middle of the range: summed octaves crowd around one half.
      data[index * 4 + channel] = Math.round(clamp((layers[channel][index] - 0.5) * 1.9 + 0.5, 0, 1) * 255);
    }
  }
  return repeating(new DataTexture(data, size, size, RGBAFormat, UnsignedByteType));
}

/** Sets a generated texture up to tile and to stay smooth when it is far away. */
export function repeating<T extends Texture>(texture: T): T {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
