/**
 * The glass box and the room it stands in.
 *
 * Three panes are seen from inside the water: the back one and the two sides.
 * They are dark glass, not walls: behind each of them the floor and the
 * surface are built once more, mirrored (see sand.ts and water.ts), and the
 * pane lets a little of that through, which is what a real pane does with the
 * lit tank in front of it. Past the mirror stands the dim room.
 *
 * Over the tank hangs the lamp, seen through the strip of air above the
 * waterline. Pressed against the front pane are the waterline itself and the
 * cut face of the sand.
 */
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, ShaderMaterial } from "three";
import type { IUniform } from "three";

import { floorHeight, PANE_HEIGHT, SURFACE_Y } from "../contract";
import type { EnvFrame, TankDims } from "../contract";
import { Builder } from "./build";
import { ENV_GLSL, fogUniforms, LAMP, MIRROR_REACH, tankMaterial } from "./shared";
import type { Shared } from "./shared";

const TOP = PANE_HEIGHT / 2;
const BOTTOM = -PANE_HEIGHT / 2;
/** Width of a silicone bead in a corner. */
const SEAM = 0.085;

export type Shell = {
  object: Group;
  setDims(dims: TankDims): void;
  update(frame: EnvFrame): void;
  dispose(): void;
};

/** Collects flat quads that carry one number per vertex saying which part of the shader paints them. */
class Quads {
  position: number[] = [];
  part: number[] = [];
  index: number[] = [];

  /** Corners in order around the quad; `parts` gives each corner's number (or one for all). */
  add(corners: Array<[number, number, number]>, parts: number | [number, number, number, number]) {
    const start = this.position.length / 3;
    corners.forEach((corner, at) => {
      this.position.push(...corner);
      this.part.push(typeof parts === "number" ? parts : parts[at]);
    });
    this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("aPart", new Float32BufferAttribute(this.part, 1));
    geometry.setIndex(this.index);
    return geometry;
  }
}

const PART_VERTEX = /* glsl */ `
  attribute float aPart;
  varying vec3 vWorld;
  varying float vPart;
  #include <fog_pars_vertex>
  void main() {
    vWorld = position;
    vPart = aPart;
    vec4 mvPosition = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

export function createShell(shared: Shared, firstDims: TankDims): Shell {
  const object = new Group();

  // ------------------------------------------------------------- The room
  const roomMaterial = new ShaderMaterial({
    uniforms: { ...shared.uniforms },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec3 vWorld;
      void main() {
        // A wall some way behind the tank, a touch lighter where the lamp spills on it.
        float rise = clamp((vWorld.y + 6.0) / 19.0, 0.0, 1.0);
        vec3 colour = uRoom * mix(0.8, 1.25, rise);
        float up = (vWorld.y - 8.0) / 3.2;
        float along = vWorld.x / (uHalfWidth * 1.25);
        float spill = exp(-up * up) * exp(-along * along);
        colour += (uKey * 0.035 + uTop * 0.05) * (uLit * spill);
        gl_FragColor = vec4(colour, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += grainAt(gl_FragCoord.xy) / 255.0;
      }
    `,
  });
  const room = new Mesh(new BufferGeometry(), roomMaterial);

  // ------------------------------------------------------------- The lamp
  const lampGlow: IUniform<Color> = { value: new Color() };
  const lampMaterial = tankMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55, fog: false }), shared, { glow: lampGlow, caustics: 0 });
  const lamp = new Mesh(new BufferGeometry(), lampMaterial);

  // ------------------------------------------------------------ The panes
  const paneMaterial = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms },
    fog: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: PART_VERTEX,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec3 vWorld;
      varying float vPart;
      #include <fog_pars_fragment>

      void main() {
        vec3 p = vWorld;
        bool side = vPart > 0.5 && vPart < 1.5;
        float under = SURFACE_Y - p.y;
        float wet = smoothstep(-0.012, 0.012, under);

        // Lit water in front of a dark room: deep at the foot, luminous where the lamp reaches.
        float rise = clamp((p.y + 4.4) / (SURFACE_Y + 4.4), 0.0, 1.0);
        float across = (p.z - LAMP_Z) / 3.6;
        float along = p.x / (uHalfWidth + 1.0);
        vec3 colour = mix(uRoom, uDeep, 0.5) * mix(0.55, 1.0, rise) * (side ? 1.0 : 1.0 - 0.3 * along * along);
        float pool = side ? exp(-across * across) : 0.78 * (1.0 - 0.42 * along * along);
        float shine = exp(-max(under, 0.0) * 0.34) * pool;
        colour += uTop * (uGlow * 0.34 * shine) + uMid * (uLit * 0.16 * rise);
        float alpha = side ? 0.58 : 0.9;

        // The net of light plays on the upper glass too, faintly.
        colour += uRay * (causticAt(p) * shine * uGlow * 0.07);

        // The room has a little light of its own, and the back pane mirrors it: a pale shape that moves with the eye.
        if (!side) {
          vec3 ray = normalize(p - uEye);
          ray.z = -ray.z;
          vec2 seen = p.xy + ray.xy * ((26.0 - p.z) / ray.z);
          float window = (1.0 - smoothstep(2.2, 5.0, abs(seen.x + 10.0))) * (1.0 - smoothstep(3.0, 7.0, abs(seen.y - 5.5)));
          colour += vec3(0.42, 0.56, 0.62) * (window * 0.03);
        }

        // Dirty water leaves a green film low on the glass.
        float patchy = texture2D(uNoise, vec2(side ? p.z : p.x, p.y) * 0.11).g;
        float film = smoothstep(0.5, 1.0, uMurk) * (1.0 - smoothstep(-4.6, -1.6 + patchy * 2.6, p.y));
        colour = mix(colour, vec3(0.1, 0.17, 0.04) * (0.3 + 0.7 * uLit), film * 0.6);
        alpha = mix(alpha, 1.0, film * 0.45);

        // Above the waterline the glass stands in air: clear, with the room's dimness in it.
        colour = mix(uRoom * 1.3 + uTop * (uLit * 0.025), colour, wet);
        alpha = mix(0.3, alpha, wet);

        // Where the surface meets the glass it climbs a little and catches the light.
        float line = 1.0 - smoothstep(0.0, 0.04, abs(under + 0.012));
        colour += uRay * (line * (0.08 + 0.5 * uLit));
        alpha = max(alpha, line * 0.9);

        // The polished top edge of the pane glows with whatever light is in the tank.
        float rim = smoothstep(4.95, 4.985, p.y);
        colour = mix(colour, uTop * (0.2 + 0.55 * uLit) + uKey * (0.12 * uLit), rim);
        alpha = max(alpha, rim * 0.95);

        // Silicone in the corners: a dark bead with a soft sheen along it.
        if (vPart > 1.5) {
          float bead = clamp(vPart - 2.0, 0.0, 1.0) - 0.36;
          colour = mix(uRoom, uDeep, 0.25) * 0.5 + uTop * (exp(-bead * bead * 30.0) * 0.05 * (0.3 + uLit));
          alpha = 1.0;
        }

        gl_FragColor = vec4(colour, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          // Only what is under water is seen through water.
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth) * wet);
        #endif
        gl_FragColor.rgb += grainAt(gl_FragCoord.xy) / 255.0;
      }
    `,
  });
  const panes = new Mesh(new BufferGeometry(), paneMaterial);
  // Behind everything in the water, in front of the mirrored floor.
  panes.renderOrder = -10;

  // -------------------------------------------- Pressed to the front pane
  const frontMaterial = new ShaderMaterial({
    uniforms: { ...fogUniforms(), ...shared.uniforms },
    fog: true,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    vertexShader: PART_VERTEX,
    fragmentShader: /* glsl */ `
      ${ENV_GLSL}
      varying vec3 vWorld;
      varying float vPart;
      #include <fog_pars_fragment>

      void main() {
        vec3 colour;
        float alpha;
        if (vPart < 0.5) {
          // The waterline: a crisp bright line, and under it the thin lens of water that climbs the glass.
          float above = vWorld.y - SURFACE_Y;
          float pixel = fwidth(vWorld.y);
          float line = 1.0 - smoothstep(pixel * 0.5, pixel * 1.5, abs(above));
          float lens = above < 0.0 ? 1.0 - smoothstep(0.0, 0.075, -above) : (1.0 - smoothstep(0.0, 0.03, above)) * 0.5;
          vec3 bright = uRay * (0.12 + 0.78 * uLit);
          colour = mix(mix(uDeep, uMid, 0.5) * (0.3 + 0.5 * uLit), bright, line);
          alpha = max(line * 0.92, lens * 0.34);
        } else if (vPart < 1.5) {
          // The cut face of the sand: pale and loose at the top, darker and packed below.
          float below = max(vPart - 1.01, 0.0) * 2.0;
          vec2 at = vWorld.xy;
          float bands = texture2D(uNoise, vec2(at.x * 0.07, below * 0.9 + 0.3)).r;
          float clumps = texture2D(uNoise, at * vec2(0.9, 1.7)).b;
          float grains = grainAt(floor(at * 150.0));
          vec3 sand = mix(vec3(0.5, 0.42, 0.29), vec3(0.2, 0.18, 0.14), smoothstep(0.02, 0.5, below + (bands - 0.5) * 0.22));
          sand *= 0.82 + 0.3 * clumps + 0.22 * grains;
          // Lit from above through the water, so it takes the water's colour and dims with depth.
          vec3 light = mix(uTop, vec3(1.0), 0.55) * (0.07 + 0.6 * uLit * (1.0 - 0.55 * uMurk)) * mix(1.0, 0.5, smoothstep(0.0, 0.45, below));
          sand = mix(vec3(dot(sand, vec3(0.3, 0.5, 0.2))) * vec3(0.62, 0.86, 1.0), sand, 0.25 + 0.75 * uLit);
          colour = sand * light + uRay * ((1.0 - smoothstep(0.0, 0.03, below)) * 0.07 * uLit);
          alpha = 1.0;
        } else {
          // Dirty water: a hint of green film creeping up the front glass.
          float patchy = texture2D(uNoise, vWorld.xy * 0.12).g;
          float fine = texture2D(uNoise, vWorld.xy * 0.63).a;
          float film = smoothstep(0.55, 1.0, uMurk) * (1.0 - smoothstep(-4.9, -3.4 + patchy * 2.0, vWorld.y));
          colour = vec3(0.12, 0.2, 0.05) * (0.25 + 0.75 * uLit);
          alpha = film * (0.16 + 0.2 * fine);
        }
        gl_FragColor = vec4(colour, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  const front = new Mesh(new BufferGeometry(), frontMaterial);
  // On the glass: over everything in the water.
  front.renderOrder = 30;
  let filmStart = 0;

  for (const mesh of [room, lamp, panes, front]) {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    object.add(mesh);
  }

  const build = (dims: TankDims) => {
    const { halfWidth, depth } = dims;

    // --- The room: one wall far enough back to stand behind the mirrored floor.
    {
      const quads = new Quads();
      const z = -2 * depth - 0.4;
      const reach = halfWidth + 14;
      quads.add(
        [
          [-reach, -7, z],
          [reach, -7, z],
          [reach, 14, z],
          [-reach, 14, z],
        ],
        0,
      );
      room.geometry.dispose();
      room.geometry = quads.build();
    }

    // --- The lamp: a slim bar resting on the side panes, its underside one long diffuser.
    {
      const builder = new Builder("aGlow", 1);
      const body = new Color("#2a363b");
      const diffuser = new Color("#aeb8b6");
      const place = new Matrix4();
      const depthSpan = LAMP.halfDepth * 2;
      builder.add(new BoxGeometry(halfWidth * 2 + 0.1, 0.15, depthSpan + 0.16), place.makeTranslation(0, LAMP.y + 0.075, LAMP.z), body, [0]);
      builder.add(new BoxGeometry(halfWidth * 2 - 1.3, 0.025, depthSpan - 0.12), place.makeTranslation(0, LAMP.y - 0.0125, LAMP.z), diffuser, [1]);
      for (const side of [-1, 1]) {
        builder.add(new BoxGeometry(0.05, LAMP.y - TOP, 0.34), place.makeTranslation(side * (halfWidth - 0.01), (LAMP.y + TOP) / 2, LAMP.z), body, [0]);
        builder.add(new BoxGeometry(0.16, 0.05, 0.5), place.makeTranslation(side * halfWidth, TOP + 0.025, LAMP.z), body, [0]);
      }
      lamp.geometry.dispose();
      lamp.geometry = builder.build();
    }

    // --- The panes, and the silicone that joins them.
    {
      const quads = new Quads();
      const wide = halfWidth + MIRROR_REACH;
      // The back pane runs on past the corners: that part is its own reflection in the side glass.
      quads.add(
        [
          [-wide, BOTTOM, -depth],
          [wide, BOTTOM, -depth],
          [wide, TOP, -depth],
          [-wide, TOP, -depth],
        ],
        0,
      );
      for (const side of [-1, 1]) {
        const x = side * halfWidth;
        quads.add(
          [
            [x, BOTTOM, 0],
            [x, BOTTOM, -depth],
            [x, TOP, -depth],
            [x, TOP, 0],
          ],
          1,
        );
      }
      for (const side of [-1, 1]) {
        const x = side * halfWidth;
        const inset = side * (halfWidth - SEAM);
        // Back corner: half the bead on the back pane, half on the side pane.
        quads.add(
          [
            [inset, BOTTOM, -depth + 0.004],
            [x, BOTTOM, -depth + 0.004],
            [x, TOP, -depth + 0.004],
            [inset, TOP, -depth + 0.004],
          ],
          [2.0, 2.5, 2.5, 2.0],
        );
        const near = side * (halfWidth - 0.004);
        quads.add(
          [
            [near, BOTTOM, -depth + SEAM],
            [near, BOTTOM, -depth],
            [near, TOP, -depth],
            [near, TOP, -depth + SEAM],
          ],
          [2.99, 2.5, 2.5, 2.99],
        );
        // Front corner: the bead between the side pane and the pane the keeper looks through.
        quads.add(
          [
            [near, BOTTOM, 0],
            [near, BOTTOM, -SEAM],
            [near, TOP, -SEAM],
            [near, TOP, 0],
          ],
          [2.0, 2.99, 2.99, 2.0],
        );
      }
      panes.geometry.dispose();
      panes.geometry = quads.build();
    }

    // --- On the front pane: the waterline, the sand's cut face and (last, so it can be left out) the film.
    {
      const quads = new Quads();
      const z = -0.003;
      quads.add(
        [
          [-halfWidth, SURFACE_Y - 0.09, z],
          [halfWidth, SURFACE_Y - 0.09, z],
          [halfWidth, SURFACE_Y + 0.045, z],
          [-halfWidth, SURFACE_Y + 0.045, z],
        ],
        0,
      );
      const columns = 72;
      for (let column = 0; column < columns; column += 1) {
        const x0 = -halfWidth + (column / columns) * halfWidth * 2;
        const x1 = -halfWidth + ((column + 1) / columns) * halfWidth * 2;
        const top0 = floorHeight(x0, 0, dims) + 0.008;
        const top1 = floorHeight(x1, 0, dims) + 0.008;
        // The part number also carries how far below the sand's top a point is (in half units).
        quads.add(
          [
            [x0, BOTTOM - 0.02, z],
            [x1, BOTTOM - 0.02, z],
            [x1, top1, z],
            [x0, top0, z],
          ],
          [1.01 + Math.min(0.45, (top0 - BOTTOM) / 2), 1.01 + Math.min(0.45, (top1 - BOTTOM) / 2), 1.01, 1.01],
        );
      }
      filmStart = quads.index.length;
      quads.add(
        [
          [-halfWidth, BOTTOM, z],
          [halfWidth, BOTTOM, z],
          [halfWidth, -1.2, z],
          [-halfWidth, -1.2, z],
        ],
        2,
      );
      front.geometry.dispose();
      front.geometry = quads.build();
    }
  };

  build(firstDims);

  return {
    object,
    setDims: build,
    update({ rig }) {
      // The diffuser burns in the lamp's colour; switched off it is a pale panel in the dark.
      lampGlow.value.copy(rig.key).multiplyScalar(0.012 + 1.5 * rig.lit);
      // The film quad covers a third of the pane: leave it out until the water is dirty enough to show it.
      front.geometry.setDrawRange(0, rig.murk > 0.52 ? Infinity : filmStart);
    },
    dispose() {
      for (const mesh of [room, lamp, panes, front]) mesh.geometry.dispose();
      roomMaterial.dispose();
      lampMaterial.dispose();
      paneMaterial.dispose();
      frontMaterial.dispose();
    },
  };
}
