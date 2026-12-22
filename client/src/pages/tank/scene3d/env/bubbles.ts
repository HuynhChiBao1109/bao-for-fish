/**
 * Bubbles: the column over the air stone and the thin streams of the bubble
 * decor. One instanced mesh; every bubble's whole rise is worked out in the
 * vertex shader from the tank's time, so nothing is updated per frame, and
 * when time stands still the bubbles hang where they are.
 */
import { BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from "three";

import { SURFACE_Y } from "../contract";
import { ENV_GLSL, fogUniforms, mix, seeded } from "./shared";
import type { Shared } from "./shared";

/** One source of bubbles on the sand. */
export type Stream = {
  x: number;
  y: number;
  z: number;
  count: number;
  /** How far the stream has spread sideways by the time it reaches the surface. */
  spread: number;
  /** Radius of a bubble when it leaves the sand, smallest and largest. */
  radius: [number, number];
  /** Seconds a bubble takes to reach the surface, quickest and slowest. */
  seconds: [number, number];
};

export type Bubbles = {
  object: Mesh;
  set(streams: Stream[]): void;
  dispose(): void;
};

export function createBubbles(shared: Shared): Bubbles {
  const quad = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms },
    fog: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec4 aSpot;
      attribute vec4 aRise;
      varying vec2 vAt;
      varying float vShow;
      #include <fog_pars_vertex>
      const float SURFACE_Y = ${SURFACE_Y.toFixed(3)};
      void main() {
        float climb = SURFACE_Y - 0.03 - aSpot.y;
        // 0 as it leaves the sand, 1 as it meets the surface. A bubble swells as the water above it thins, and rises faster for it.
        float u = fract(uTime * aRise.x + aRise.y);
        float turn = aRise.w * 6.2832;
        vec3 centre = vec3(aSpot.x, aSpot.y + climb * (0.8 * u + 0.2 * u * u), aSpot.z);
        // It wobbles on the way up and wanders off the line it started on.
        centre.x += sin(u * 11.0 + turn) * 0.045 * (0.3 + u) + cos(turn * 3.0) * aSpot.w * u;
        centre.z += cos(u * 8.0 + turn * 1.7) * 0.04 * (0.3 + u) + sin(turn * 5.0) * aSpot.w * u * 0.7;
        float size = aRise.z * (0.62 + 0.58 * u);
        vShow = smoothstep(0.0, 0.035, u) * (1.0 - smoothstep(0.988, 1.0, u));
        vAt = position.xy;
        vec4 mvPosition = viewMatrix * vec4(centre, 1.0);
        // Slightly flattened, as a rising bubble is; turned to face the keeper.
        mvPosition.xy += position.xy * size * vec2(1.0, 0.9 - 0.06 * sin(u * 40.0 + turn));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec2 vAt;
      varying float vShow;
      #include <fog_pars_fragment>
      void main() {
        float r = length(vAt);
        if (r > 1.0) discard;
        // A bubble is mostly its edge: a bright rim, a glint of the lamp above, a paler patch from the sand below.
        float rim = smoothstep(0.55, 0.93, r) * (1.0 - smoothstep(0.93, 1.0, r));
        vec2 toGlint = vAt - vec2(-0.34, 0.42);
        float glint = exp(-dot(toGlint, toGlint) * 16.0);
        vec2 toBounce = vAt - vec2(0.2, -0.5);
        float bounce = exp(-dot(toBounce, toBounce) * 7.0) * 0.22;
        float light = 0.16 + 0.84 * uLit;
        vec3 colour = mix(uTop, vec3(1.0), 0.7) * light;
        float alpha = (0.05 + rim * 0.62 + glint * (0.25 + 0.7 * uLit) + bounce) * vShow;
        gl_FragColor = vec4(colour, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.a *= 1.0 - 0.55 * smoothstep(fogNear, fogFar, vFogDepth);
        #endif
      }
    `,
  });
  const empty = new BufferGeometry();
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(empty, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  // After the light shafts, so a bubble is not washed out by a shaft behind it.
  mesh.renderOrder = 5;

  return {
    object: mesh,
    set(streams) {
      const random = seeded(606);
      const spot: number[] = [];
      const rise: number[] = [];
      for (const stream of streams) {
        for (let bubble = 0; bubble < stream.count; bubble += 1) {
          const angle = random() * Math.PI * 2;
          const reach = Math.sqrt(random()) * 0.07;
          const small = random();
          spot.push(stream.x + Math.cos(angle) * reach, stream.y, stream.z + Math.sin(angle) * reach, stream.spread * (0.3 + random() * 0.7));
          // Small bubbles are the slow ones.
          rise.push(1 / mix(stream.seconds[1], stream.seconds[0], small * 0.7 + random() * 0.3), random(), mix(stream.radius[0], stream.radius[1], small * small), random());
        }
      }
      if (mesh.geometry !== empty) mesh.geometry.dispose();
      const count = spot.length / 4;
      mesh.visible = count > 0;
      if (count === 0) {
        mesh.geometry = empty;
        return;
      }
      const geometry = new InstancedBufferGeometry();
      geometry.index = quad.index;
      geometry.setAttribute("position", quad.getAttribute("position"));
      geometry.setAttribute("aSpot", new InstancedBufferAttribute(new Float32Array(spot), 4));
      geometry.setAttribute("aRise", new InstancedBufferAttribute(new Float32Array(rise), 4));
      geometry.instanceCount = count;
      mesh.geometry = geometry;
    },
    dispose() {
      if (mesh.geometry !== empty) mesh.geometry.dispose();
      empty.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}
