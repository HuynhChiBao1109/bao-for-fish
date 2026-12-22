/**
 * Caustics: the moving net of light a rippled surface throws on whatever is
 * below it. A small texture is redrawn as the water moves; the sand, the
 * plants, the ornament and the light shafts all read it, so they shimmer in
 * step.
 *
 * The pattern comes from the optics rather than from a picture. The surface
 * is a handful of swells; a patch of it bends the light passing through, so
 * the light lands a little aside of where it entered. Where neighbouring rays
 * are squeezed together the floor is bright, and how much they are squeezed
 * is the determinant of that mapping, which a sum of sines gives exactly.
 */
import { LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, WebGLRenderTarget } from "three";
import type { Texture, WebGLRenderer } from "three";

/** Wave numbers (whole, so the tile repeats), how much each swell bends the light, its speed and phase. */
const SWELLS: Array<[number, number, number, number, number]> = [
  [1, 1, 0.2, 0.3, 0.6],
  [-1, 2, 0.17, -0.36, 3.9],
  [2, 3, 0.33, 0.5, 0.0],
  [-3, 2, 0.31, -0.56, 1.7],
  [4, 1, 0.3, 0.7, 4.1],
  [1, -4, 0.28, -0.66, 2.6],
  [3, 4, 0.26, 0.85, 5.3],
  [-4, 3, 0.25, 0.8, 0.9],
  [5, -2, 0.21, -0.98, 3.4],
  [2, 5, 0.2, 0.95, 1.2],
  [6, 1, 0.15, 1.2, 2.2],
  [-1, 6, 0.15, -1.16, 4.7],
];

/** Scales every swell: more bend, more lines in the net. */
const BEND = 1.3;

export type Caustics = {
  texture: Texture;
  /** Redraws the texture if the water has moved since the last call. */
  render(renderer: WebGLRenderer, time: number): void;
  dispose(): void;
};

export function createCaustics(): Caustics {
  const target = new WebGLRenderTarget(512, 512, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
  const swells = SWELLS.map(([kx, ky, bend, speed, phase]) => `swell(p, vec2(${kx.toFixed(1)}, ${ky.toFixed(1)}), ${(bend * BEND).toFixed(3)}, ${speed.toFixed(3)}, ${phase.toFixed(3)}, slope, curve);`).join("\n      ");
  const material = new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      const float TAU = 6.28318530718;

      // One swell of the surface. "bend" is how strongly it curves the light, whatever its wavelength.
      void swell(vec2 p, vec2 k, float bend, float speed, float phase, inout vec2 slope, inout vec3 curve) {
        vec2 wave = TAU * k;
        float angle = dot(wave, p) + uTime * speed + phase;
        float size = dot(wave, wave);
        slope += wave * (bend / size) * cos(angle);
        curve -= vec3(wave.x * wave.x, wave.y * wave.y, wave.x * wave.y) * (bend / size) * sin(angle);
      }

      void surface(vec2 p, out vec2 slope, out vec3 curve) {
        slope = vec2(0.0);
        curve = vec3(0.0);
        ${swells}
      }

      void main() {
        vec2 slope;
        vec3 curve;
        surface(vUv, slope, curve);
        // Step back along the bent ray to the patch of surface this light came through.
        surface(vUv - slope, slope, curve);
        float squeeze = (1.0 + curve.x) * (1.0 + curve.y) - curve.z * curve.z;
        // Where the rays are squeezed together the light piles up; where they spread it thins.
        float light = 1.0 / (abs(squeeze) + 0.075);
        float net = clamp((light - 0.8) * 0.12, 0.0, 1.0);
        gl_FragColor = vec4(vec3(net), 1.0);
      }
    `,
  });
  const geometry = new PlaneGeometry(2, 2);
  const scene = new Scene();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let drawn = Number.NaN;

  return {
    texture: target.texture,
    render(renderer, time) {
      if (time === drawn) return;
      drawn = time;
      material.uniforms.uTime.value = time;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(before);
    },
    dispose() {
      target.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
