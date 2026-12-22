/**
 * The three materials of a fish: skin, fin membrane and the glossy details.
 *
 * All three are three.js's own lit materials (so the rig's lamp, the baked
 * surroundings and the water's haze act on a fish like on everything else)
 * with small pieces of shader added:
 *   - one shared piece that swims the animal: it bends every vertex round the
 *     moving spine, so body, fins and eyes stay in one piece;
 *   - the skin's pearl and its white spots when ill;
 *   - the membrane itself: rays, a thin edge, light shining through.
 *
 * Fish share programs: the pieces are the same text for every fish and only
 * the uniforms differ.
 */
import { DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk, Vector2 } from "three";
import type { Color, IUniform, Texture, Vector4 } from "three";

/** What moves a fish this frame. One set per fish, shared by its three materials. */
export type SwimUniforms = {
  /** x phase of the body wave, y its size at the tail joint, z bend into a turn, w how softly the tail trails (0–1). */
  uSwim: IUniform<Vector4>;
  /** x the nose, y 1 / body length, z height of the tail joint, w how many radians of wave lie along the body. */
  uSpine: IUniform<Vector4>;
  /** x phase of the fin flutter, y its size, z how swollen the belly is (0–1). */
  uFin: IUniform<Vector4>;
};

type Shader = { uniforms: Record<string, IUniform>; vertexShader: string; fragmentShader: string };

const SWIM_PARS = /* glsl */ `
  uniform vec4 uSwim;
  uniform vec4 uSpine;
  uniform vec4 uFin;
  attribute vec3 aBloat;
  #ifdef FISH_FLEX
    attribute vec3 aRay;
    attribute vec3 aFlexDir;
    attribute vec4 aFlex;
  #endif

  // The spine at a point of the fish: x = how far it is pushed sideways there,
  // y and z = how fast that changes toward the nose and toward the back.
  vec3 fishSpine(vec2 p) {
    float u = (uSpine.x - p.x) * uSpine.y;
    float body = min(u, 1.0);
    float tail = clamp(u - 1.0, 0.0, 1.6);
    // The wave is small at the head and grows toward the tail, and goes on growing through the tail fin.
    float size = 0.06 - 0.22 * body + 1.16 * body * body + 2.1 * tail - 0.55 * tail * tail;
    float sizeRate = u < 1.0 ? -0.22 + 2.32 * u : (u < 2.6 ? 2.1 - 1.1 * tail : 0.0);
    // A soft tail lags behind the body, and its upper and lower lobes lag behind its middle.
    float lobe = p.y - uSpine.z;
    float reach = clamp(tail / 0.3, 0.0, 1.0);
    float into = reach * reach * (3.0 - 2.0 * reach);
    float intoRate = 6.0 * reach * (1.0 - reach) / 0.3;
    float phase = uSwim.x - uSpine.w * u - uSwim.w * (3.4 * tail + 7.5 * abs(lobe) * into);
    float phaseRate = -uSpine.w - uSwim.w * ((u > 1.0 && u < 2.6 ? 3.4 : 0.0) + 7.5 * abs(lobe) * intoRate);
    float wave = uSwim.y * size * sin(phase);
    float waveRate = uSwim.y * (sizeRate * sin(phase) + size * cos(phase) * phaseRate);
    float waveUp = uSwim.y * size * cos(phase) * (-uSwim.w * 7.5 * into * sign(lobe));
    // Turning bends the whole animal into a C, both ends toward the inside of the turn.
    float arm = min(u, 1.7) - 0.32;
    float bend = -uSwim.z * arm * arm;
    float bendRate = u < 1.7 ? -2.0 * uSwim.z * arm : 0.0;
    return vec3(wave + bend, -(waveRate + bendRate) * uSpine.y, waveUp);
  }
`;

/** Replaces `beginnormal_vertex`: works out where the vertex is and which way it faces once the fish swims. */
const SWIM_VERTEX = /* glsl */ `
  vec3 fishPosition = position + aBloat * uFin.z;
  vec3 objectNormal = vec3(normal);
  #ifdef FISH_FLEX
    // A fin's own flutter: it hinges at the root and the swing runs out along the rays.
    float fishBeat = uFin.x + aFlex.z - aFlex.w * aFlex.x;
    float fishSwing = aFlex.y * uFin.y;
    fishPosition += aFlexDir * (fishSwing * aFlex.x * sin(fishBeat));
    objectNormal = normalize(objectNormal - aRay * (fishSwing * (sin(fishBeat) - aFlex.w * aFlex.x * cos(fishBeat)) * dot(objectNormal, aFlexDir)));
  #endif
  // Carry the vertex round the bent spine: slices of the body stay square to it, so the normals stay true.
  vec3 fishBent = fishSpine(fishPosition.xy);
  float fishCos = inversesqrt(1.0 + fishBent.y * fishBent.y);
  float fishSin = fishBent.y * fishCos;
  float fishOut = objectNormal.z;
  objectNormal = normalize(vec3(objectNormal.x * fishCos - fishOut * fishSin, objectNormal.y - fishOut * fishCos * fishBent.z, objectNormal.x * fishSin + fishOut * fishCos));
  fishPosition = vec3(fishPosition.x - fishPosition.z * fishSin, fishPosition.y, fishBent.x + fishPosition.z * fishCos);
`;

/** White spots (ich): a scattering of small dots, some cells of the grid left empty. */
const ICH_PARS = /* glsl */ `
  float fishIch(vec2 grid) {
    vec2 cell = floor(grid);
    vec2 within = fract(grid);
    vec2 chance = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
    float kept = step(0.36, fract(chance.x * 17.0 + chance.y * 5.0));
    float radius = mix(0.15, 0.27, fract(chance.y * 29.0));
    float away = length(within - (0.3 + 0.4 * chance));
    return kept * (1.0 - smoothstep(radius * 0.7, radius, away));
  }
`;

function swim(shader: Shader, uniforms: Record<string, IUniform>, vertexPars = "", vertexMain = "") {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${SWIM_PARS}\n${vertexPars}`)
    .replace("#include <beginnormal_vertex>", `${SWIM_VERTEX}\n${vertexMain}`)
    .replace("#include <begin_vertex>", "vec3 transformed = fishPosition;");
}

// --------------------------------------------------------------------- Skin

export type SkinUniforms = {
  /** x white spots (0–1), y pearl (0–1), z where the scaleless head begins along u. */
  uSkin: IUniform<Vector4>;
  /** The white spots' grid over the skin texture. */
  uCells: IUniform<Vector2>;
};

export type SkinOptions = { map: Texture; scales: Texture; shimmer: boolean; sheen: Color };

export function createSkinMaterial(options: SkinOptions, uniforms: SwimUniforms & SkinUniforms): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    map: options.map,
    normalMap: options.scales,
    normalScale: new Vector2(0.55, 0.55),
    roughness: options.shimmer ? 0.3 : 0.44,
    metalness: options.shimmer ? 0.22 : 0.06,
    // A thin wet coat over the scales.
    clearcoat: options.shimmer ? 0.7 : 0.45,
    clearcoatRoughness: options.shimmer ? 0.14 : 0.24,
  });
  if (options.shimmer) {
    material.iridescence = 1;
    material.iridescenceIOR = 1.38;
    material.iridescenceThicknessRange = [240, 520];
    material.sheen = 0.7;
    material.sheenRoughness = 0.38;
    material.sheenColor = options.sheen;
  }
  material.onBeforeCompile = (shader) => {
    swim(shader, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec4 uSkin;\nuniform vec2 uCells;\n${ICH_PARS}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        float fishSpeck = uSkin.x > 0.0 ? fishIch(vMapUv * uCells) * uSkin.x : 0.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.97, 0.94), fishSpeck);
        `,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, fishSpeck);")
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        // Scales stop at the gill cover: the head is smooth.
        float fishScales = (1.0 - smoothstep(uSkin.z - 0.07, uSkin.z + 0.02, vMapUv.x)) * (1.0 - fishSpeck);
        ${ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * fishScales;")}
        if (uSkin.y > 0.0) {
          // Pearl: the colour drifts with the angle of view, most where the skin turns away.
          float fishFacing = saturate(dot(normal, normalize(vViewPosition)));
          vec3 fishPearl = 0.5 + 0.5 * cos(6.2832 * (fishFacing * 1.3 + vMapUv.x * 1.2 + vMapUv.y * 0.4 + vec3(0.0, 0.33, 0.67)));
          float fishTurned = pow(1.0 - fishFacing, 1.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.72 + 0.56 * fishPearl) + 0.09 * fishPearl, uSkin.y * (0.2 + 0.5 * fishTurned));
        }
        `,
      );
  };
  material.customProgramCacheKey = () => "fish-skin";
  return material;
}

// --------------------------------------------------------------------- Fins

export type FinUniforms = {
  /** The second colour, for the tail's inner zone. */
  uInner: IUniform<Color>;
  /** x white spots (0–1), y fin rot (0–1). */
  uAil: IUniform<Vector4>;
};

const FIN_FRAGMENT = /* glsl */ `
  {
    float fishAlong = vFinUv.y;
    float fishRoot = vPart.w;
    float fishRay = vFinUv.x * vPart.x;
    float fishFine = fwidth(fishRay);
    // How thin the membrane is here: thick at the root, thin toward every free edge.
    float fishThin = smoothstep(0.06, 1.0, max(fishAlong * 0.85, fishRoot));

    // Rays: one bony line per ray, each splitting in two on its way out.
    float fishOff = abs(fract(fishRay) - 0.5);
    float fishFork = smoothstep(0.4, 0.72, max(fishAlong * 0.8, fishRoot));
    float fishLine = 1.0 - smoothstep(0.045, 0.13 + fishFine, abs(fishOff - 0.2 * fishFork));
    fishLine *= 1.0 - smoothstep(0.22, 0.6, fishFine);

    vec3 fishTint = diffuseColor.rgb;
    fishTint = mix(fishTint, uInner, 0.5 * (1.0 - smoothstep(0.84, 1.05, vPart.y)));
    fishTint *= mix(0.78, 1.0, smoothstep(0.0, 0.5, fishRoot));
    fishTint = mix(fishTint, vec3(1.0), 0.16 * smoothstep(0.5, 1.0, fishThin));
    fishTint *= 1.0 - 0.2 * fishLine;
    float fishAlpha = mix(0.97, 0.5, fishThin) + 0.2 * fishLine;
    // A hair of light along the free edge.
    float fishRim = smoothstep(0.92, 0.99, fishAlong);
    fishTint = mix(fishTint, vec3(1.0), 0.2 * fishRim);
    fishAlpha += 0.14 * fishRim;

    if (uAil.y > 0.0) {
      // Fin rot: the membrane is eaten back from the edge, further between the rays than along them, and its new edge is dark.
      float fishLuck = fract(sin(floor(fishRay) * 91.7 + vPart.x * 3.1) * 43758.5453);
      float fishKept = mix(0.4, 0.78, fishLuck) + 0.17 * (1.0 - smoothstep(0.0, 0.42, fishOff));
      float fishSoft = fwidth(fishAlong) + 0.015;
      float fishGone = smoothstep(fishKept - fishSoft, fishKept + fishSoft, fishAlong);
      float fishBurnt = smoothstep(fishKept - 0.3, fishKept, fishAlong);
      fishTint = mix(fishTint, fishTint * vec3(0.3, 0.2, 0.17), 0.8 * fishBurnt * uAil.y);
      fishAlpha *= mix(1.0, 0.7, uAil.y) * (1.0 - fishGone * uAil.y);
    }
    if (uAil.x > 0.0) {
      float fishSpeck = fishIch(vec2(fishRay * 0.42, fishRoot * 4.5 + vPart.x)) * uAil.x;
      fishTint = mix(fishTint, vec3(0.95, 0.97, 0.94), fishSpeck);
      fishAlpha = mix(fishAlpha, 1.0, fishSpeck * step(0.01, fishAlpha));
    }
    diffuseColor = vec4(fishTint, clamp(fishAlpha, 0.0, 1.0) * vPart.z * opacity);
  }
`;

/** Light from behind comes through the membrane in the membrane's own colour. */
const FIN_GLOW = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      float fishThrough = saturate(dot(-geometryNormal, directionalLights[i].direction));
      reflectedLight.directDiffuse += fishThrough * directionalLights[i].color * BRDF_Lambert(material.diffuseContribution) * 0.8;
    }
  #endif
  #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) {
      irradiance += getHemisphereLightIrradiance(hemisphereLights[i], -geometryNormal) * 0.55;
    }
  #endif
`;

export function createFinMaterial(accent: Color, uniforms: SwimUniforms & FinUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    color: accent,
    roughness: 0.4,
    metalness: 0,
    side: DoubleSide,
    transparent: true,
    // The membranes blend over what is behind them and leave the depth to the solid parts; one pass is enough for a sheet with no thickness.
    depthWrite: false,
    forceSinglePass: true,
  });
  material.defines = { ...material.defines, FISH_FLEX: "" };
  material.onBeforeCompile = (shader) => {
    swim(shader, uniforms, "attribute vec4 aPart;\nvarying vec4 vPart;\nvarying vec2 vFinUv;", "vPart = aPart;\nvFinUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uInner;\nuniform vec4 uAil;\nvarying vec4 vPart;\nvarying vec2 vFinUv;\n${ICH_PARS}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FIN_FRAGMENT}`)
      .replace("#include <lights_fragment_end>", `${FIN_GLOW}\n#include <lights_fragment_end>`);
  };
  material.customProgramCacheKey = () => "fish-fin";
  return material;
}

// ------------------------------------------------------------------ Details

export type DetailUniforms = {
  /** The whiskers' colour. */
  uAccent: IUniform<Color>;
};

export function createDetailMaterial(eye: Texture, uniforms: SwimUniforms & DetailUniforms): MeshStandardMaterial {
  // Glass-smooth, so the lamp over the tank puts a real glint on each eye.
  const material = new MeshStandardMaterial({ map: eye, roughness: 0.08, metalness: 0 });
  material.defines = { ...material.defines, FISH_FLEX: "" };
  material.onBeforeCompile = (shader) => {
    swim(shader, uniforms, "attribute float aTone;\nvarying float vTone;", "vTone = aTone;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uAccent;\nvarying float vTone;")
      .replace("#include <map_fragment>", "diffuseColor.rgb = mix(uAccent, texture2D(map, vMapUv).rgb, vTone);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.5, roughnessFactor, vTone);");
  };
  material.customProgramCacheKey = () => "fish-detail";
  return material;
}
