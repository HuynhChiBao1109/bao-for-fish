/**
 * The water itself: the surface seen from below, the shafts of light that
 * come down from it, and the bits that hang in it when it is dirty.
 */
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, Points, ShaderMaterial } from "three";
import type { WebGLRenderer } from "three";

import { SURFACE_Y } from "../contract";
import type { EnvFrame, TankDims } from "../contract";
import { ENV_GLSL, fogUniforms, MIRROR_REACH, seeded } from "./shared";
import type { Shared } from "./shared";

/** Depths of the curtains the light shafts are drawn on. */
const SHAFT_DEPTHS = [-1.5, -2.8, -4.1, -5.4];
const SPECKS = 150;

export type Water = {
  object: Group;
  setDims(dims: TankDims): void;
  update(frame: EnvFrame, renderer: WebGLRenderer): void;
  dispose(): void;
};

export function createWater(shared: Shared, firstDims: TankDims): Water {
  const object = new Group();

  // ---------------------------------------------------------- The surface
  const surfaceMaterial = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms },
    fog: true,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vWorld = position;
        vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec3 vWorld;
      #include <fog_pars_fragment>

      void main() {
        vec3 p = unmirror(vWorld);
        // Two sets of ripples crossing each other.
        vec2 broad = texture2D(uNoise, p.xz * vec2(0.055, 0.1) + uTime * vec2(0.009, 0.005)).rg - 0.5;
        vec2 fine = texture2D(uNoise, p.xz * vec2(0.17, 0.29) + uTime * vec2(-0.014, 0.011)).ba - 0.5;
        vec2 tilt = broad + fine * 0.55;

        // From below, at this angle, the surface is a mirror: it shows the top of the water behind, pushed about by the ripples.
        vec3 ray = normalize(vWorld - uEye);
        float fall = (uDepth + p.z) * ray.y / max(-ray.z, 0.2);
        float under = clamp(fall * 0.6 + 0.25 + tilt.y * 2.4, 0.0, 6.0);
        float along = p.x / (uHalfWidth + 1.0);
        float shine = exp(-under * 0.34) * (1.0 - 0.42 * along * along);
        vec3 colour = mix(uRoom, uDeep, 0.5) * (0.92 - 0.04 * under);
        colour += uTop * (uGlow * 0.4 * shine) + uMid * (uLit * 0.17);

        // The lamp above shows through the moving surface as a net of light, brightest right under the bar.
        float net = texture2D(uCaustics, p.xz * vec2(0.17, 0.3) + tilt * 0.14).r;
        float across = (p.z - LAMP_Z + tilt.y * 1.4) / 1.2;
        float band = exp(-across * across) * (1.0 - smoothstep(uHalfWidth - 1.8, uHalfWidth - 0.3, abs(p.x)));
        colour += uKey * (uLit * (1.0 - 0.5 * uMurk) * (band * (0.2 + 1.7 * net) + 0.22 * net * lampPool(p)));

        // The reflection behind the back pane dies away with distance, into the room's own dark.
        float behind = smoothstep(0.0, 0.8, (-vWorld.z - uDepth) / uDepth);
        colour = mix(colour, uRoom, behind);

        gl_FragColor = vec4(colour, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth) * (1.0 - behind));
        #endif
        gl_FragColor.rgb += grainAt(gl_FragCoord.xy) / 255.0;
      }
    `,
  });
  const surface = new Mesh(new BufferGeometry(), surfaceMaterial);

  // ----------------------------------------------------------- The shafts
  const shaftMaterial = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms },
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute float aRow;
      varying vec3 vWorld;
      varying float vRow;
      #include <fog_pars_vertex>
      void main() {
        vWorld = position;
        vRow = aRow;
        vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec3 vWorld;
      varying float vRow;
      #include <fog_pars_fragment>

      void main() {
        float under = SURFACE_Y - vWorld.y;
        // Follow the ray back up to where it came through the surface: rays fan out from the lamp and all lean one way.
        float entry = vWorld.x * 15.0 / (15.0 + under) - under * 0.1;
        float broad = texture2D(uNoise, vec2(entry * 0.031 + uTime * 0.0032 + vRow * 0.37, vRow * 0.53 + uTime * 0.0017)).r;
        float fine = texture2D(uNoise, vec2(entry * 0.12 - uTime * 0.0055, vRow * 0.71 + 0.2 + uTime * 0.0026)).b;
        float beam = smoothstep(0.44, 0.82, broad) * (0.35 + 1.1 * fine);
        float reach = exp(-under * 0.27) * (1.0 - smoothstep(6.3, 8.6, under));
        float ends = 1.0 - smoothstep(uHalfWidth - 2.0, uHalfWidth - 0.2, abs(vWorld.x));
        float clear = 1.0;
        #ifdef USE_FOG
          clear = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        gl_FragColor = vec4(uRay * (beam * reach * ends * clear * uGlow * 0.3), 1.0);
      }
    `,
  });
  const shafts = new Mesh(new BufferGeometry(), shaftMaterial);
  // Pure light over whatever is behind it; after the fish shadows the view lays on the sand.
  shafts.renderOrder = 4;

  // ----------------------------------------------------------- The specks
  const speckMaterial = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms, uPixels: { value: 800 }, uShow: { value: 0 } },
    fog: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uHalfWidth;
      uniform float uPixels;
      attribute vec4 aSeed;
      varying float vShade;
      #include <fog_pars_vertex>
      void main() {
        // Each bit hangs where it is and wanders a little: no current carries it away.
        vec3 at = vec3(position.x * uHalfWidth, position.y, position.z);
        float turn = uTime * (0.1 + aSeed.x * 0.12) + aSeed.y * 6.283;
        at += vec3(sin(turn) * 0.32, sin(turn * 0.63 + aSeed.z * 6.283) * 0.2 - 0.04 * sin(uTime * 0.05 + aSeed.w * 6.283), cos(turn * 0.8) * 0.25);
        vec4 mvPosition = viewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (0.035 + aSeed.w * 0.06) * projectionMatrix[1][1] * uPixels * 0.5 / -mvPosition.z;
        vShade = 0.45 + aSeed.z * 0.55;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      uniform float uShow;
      varying float vShade;
      #include <fog_pars_fragment>
      void main() {
        float disc = 1.0 - smoothstep(0.18, 0.5, length(gl_PointCoord - 0.5));
        vec3 colour = mix(vec3(0.5, 0.56, 0.3), vec3(0.8, 0.84, 0.7), vShade) * (0.14 + 0.6 * uLit);
        gl_FragColor = vec4(colour, disc * uShow * (0.3 + 0.5 * vShade));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  const specks = new Points(new BufferGeometry(), speckMaterial);
  // Among the fish; drawn late so nothing behind them punches through.
  specks.renderOrder = 6;
  {
    const random = seeded(97);
    const position: number[] = [];
    const seed: number[] = [];
    for (let speck = 0; speck < SPECKS; speck += 1) {
      position.push(random() * 1.96 - 0.98, -4 + random() * (SURFACE_Y + 3.7), -0.4 - random() * (firstDims.depth - 0.8));
      seed.push(random(), random(), random(), random());
    }
    specks.geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    specks.geometry.setAttribute("aSeed", new Float32BufferAttribute(seed, 4));
  }

  for (const part of [surface, shafts, specks]) {
    part.frustumCulled = false;
    part.matrixAutoUpdate = false;
    object.add(part);
  }

  const build = (dims: TankDims) => {
    const { halfWidth, depth } = dims;
    {
      const wide = halfWidth + MIRROR_REACH;
      const far = -2 * depth - 0.4;
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute([-wide, SURFACE_Y, 0, wide, SURFACE_Y, 0, wide, SURFACE_Y, far, -wide, SURFACE_Y, far], 3));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      surface.geometry.dispose();
      surface.geometry = geometry;
    }
    {
      const position: number[] = [];
      const row: number[] = [];
      const index: number[] = [];
      SHAFT_DEPTHS.forEach((z, at) => {
        const start = position.length / 3;
        position.push(-halfWidth, -4.8, z, halfWidth, -4.8, z, halfWidth, SURFACE_Y, z, -halfWidth, SURFACE_Y, z);
        row.push(at, at, at, at);
        index.push(start, start + 1, start + 2, start, start + 2, start + 3);
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
      geometry.setAttribute("aRow", new Float32BufferAttribute(row, 1));
      geometry.setIndex(index);
      shafts.geometry.dispose();
      shafts.geometry = geometry;
    }
  };

  build(firstDims);

  return {
    object,
    setDims: build,
    update({ rig }, renderer) {
      shafts.visible = shared.uniforms.uGlow.value > 0.004;
      // Bits start to hang in the water once it is clearly dirty.
      const show = Math.min(1, Math.max(0, (rig.murk - 0.3) / 0.3));
      specks.visible = show > 0.004;
      speckMaterial.uniforms.uShow.value = show;
      speckMaterial.uniforms.uPixels.value = renderer.domElement.height;
    },
    dispose() {
      surface.geometry.dispose();
      shafts.geometry.dispose();
      specks.geometry.dispose();
      surfaceMaterial.dispose();
      shaftMaterial.dispose();
      speckMaterial.dispose();
    },
  };
}
