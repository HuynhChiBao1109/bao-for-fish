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
  // Where the vertex is on the resting fish: what is painted in the shader stays put on the skin as the fish swims.
  varying vec3 vRest;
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
    // (The lobe's height is rounded off near the middle, so no crease runs down the tail.)
    float height = p.y - uSpine.z;
    float lobe = sqrt(height * height + 0.0004) - 0.02;
    float reach = clamp(tail / 0.3, 0.0, 1.0);
    float into = reach * reach * (3.0 - 2.0 * reach);
    float intoRate = 6.0 * reach * (1.0 - reach) / 0.3;
    float phase = uSwim.x - uSpine.w * u - uSwim.w * (3.4 * tail + 7.5 * lobe * into);
    float phaseRate = -uSpine.w - uSwim.w * ((u > 1.0 && u < 2.6 ? 3.4 : 0.0) + 7.5 * lobe * intoRate);
    float wave = uSwim.y * size * sin(phase);
    float waveRate = uSwim.y * (sizeRate * sin(phase) + size * cos(phase) * phaseRate);
    float waveUp = uSwim.y * size * cos(phase) * (-uSwim.w * 7.5 * into * height / (lobe + 0.02));
    // Turning bends the whole animal into a C, both ends toward the inside of the turn. The tail fin carries the stem's line on.
    float arm = body - 0.32;
    float bend = -uSwim.z * (arm * arm + 1.36 * tail);
    float bendRate = -uSwim.z * (u < 1.0 ? 2.0 * arm : (u < 2.6 ? 1.36 : 0.0));
    return vec3(wave + bend, -(waveRate + bendRate) * uSpine.y, waveUp);
  }
`;

/** Replaces `beginnormal_vertex`: works out where the vertex is and which way it faces once the fish swims. */
const SWIM_VERTEX = /* glsl */ `
  vec3 fishPosition = position + aBloat * uFin.z;
  vec3 objectNormal = vec3(normal);
  vRest = position;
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

/**
 * White spots (ich). Small balls are scattered through the space the fish
 * takes up, one to a cell of a grid with some cells left empty; wherever the
 * skin or a fin cuts through one there is a round white speck. Working in the
 * fish's own space keeps the specks round, which a pattern in texture space
 * would not be near the nose and tail.
 * Returns the speck (x) and the speck with a thin rim round it (y).
 */
const ICH_PARS = /* glsl */ `
  varying vec3 vRest;
  vec2 fishIch(vec3 at) {
    // The grid is turned out of line with the fish, or the flat fins would cut it in tidy rows.
    vec3 grid = mat3(0.80, 0.36, -0.48, -0.60, 0.48, -0.64, 0.0, 0.80, 0.60) * at * 31.0;
    vec3 cell = floor(grid);
    vec3 chance = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    float kept = step(0.2, fract(chance.x * 17.0 + chance.y * 5.0));
    float away = length(fract(grid) - (0.33 + 0.34 * chance)) / mix(0.2, 0.33, chance.z);
    return kept * vec2(1.0 - smoothstep(0.58, 0.74, away), 1.0 - smoothstep(0.84, 1.0, away));
  }
`;

/**
 * The water lights a fish from all round in the water's own colour. Taken
 * whole, that light dyes every fish teal (cream turns mint, pink turns grey)
 * and muddies its shaded belly. A fish keeps that light's brightness and only
 * a little of its hue. With the lamp off there is no colour to protect, and the
 * fish sinks into the dark blue of the room with everything else.
 * Goes in just before the indirect light is added up.
 */
const AMBIENT = /* glsl */ `
  float fishAmbient = dot(irradiance, vec3(0.2126, 0.7152, 0.0722));
  float fishLit = smoothstep(0.05, 0.4, fishAmbient);
  irradiance = mix(irradiance, vec3(fishAmbient), 0.78 * fishLit) * mix(0.6, 0.9, fishLit);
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
};

export type SkinOptions = { map: Texture; scales: Texture; shimmer: boolean };

// The lamp is a single point of light to the renderer; on a coat this smooth its glint would be one flickering pixel.
// The coat stays mirror-smooth for what it reflects of the surroundings (the lamp's long bar) and is taken as rougher for point lights.
const COAT_LIGHTS = ShaderChunk.lights_physical_pars_fragment.replace("max( material.clearcoatRoughness, 0.045 )", "max( material.clearcoatRoughness, 0.26 )");

export function createSkinMaterial(options: SkinOptions, uniforms: SwimUniforms & SkinUniforms): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    map: options.map,
    normalMap: options.scales,
    normalScale: new Vector2(0.6, 0.6),
    // Two layers, as on a live fish. Underneath, the skin itself: soft, and coloured by its paint, not by what it reflects.
    roughness: options.shimmer ? 0.44 : 0.52,
    // Hardly metal at all: a metal would mirror the teal water in the fish's own colour and turn warm fish green.
    metalness: options.shimmer ? 0.08 : 0,
    // On top, a thin wet coat, smooth enough to carry the lamp as a crisp band along the upper flank.
    clearcoat: 1,
    clearcoatRoughness: options.shimmer ? 0.08 : 0.1,
  });
  if (options.shimmer) {
    material.iridescence = 1;
    material.iridescenceIOR = 1.38;
    material.iridescenceThicknessMinimum = 240;
    material.iridescenceThicknessMaximum = 520;
  }
  material.onBeforeCompile = (shader) => {
    swim(shader, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec4 uSkin;\n${ICH_PARS}`)
      .replace("#include <lights_physical_pars_fragment>", COAT_LIGHTS)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        vec2 fishSpecks = uSkin.x > 0.0 ? fishIch(vRest) * uSkin.x : vec2(0.0);
        float fishSpeck = fishSpecks.x;
        // Each speck wears a thin dark rim, as on the sprite: without it white spots vanish on a pale fish.
        diffuseColor.rgb *= 1.0 - 0.36 * (fishSpecks.y - fishSpecks.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.98, 0.95), fishSpeck);
        `,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, fishSpeck);")
      .replace(
        "#include <lights_physical_fragment>",
        /* glsl */ `
        #include <lights_physical_fragment>
        // Wet skin under water shines where the lamp strikes it but has none of the mirror glare a wet thing has in air:
        // without this every fish wears a pale outline of reflected water, and a milky veil over its colour.
        material.specularF90 *= 0.3 + 0.4 * uSkin.y;
        material.clearcoatF0 = vec3(0.1) * (1.0 - fishSpeck);
        material.clearcoatF90 = 0.2;
        if (uSkin.y > 0.0) {
          // Mother of pearl: on a fish that shimmers the wet highlight is not white but drifts through pale colours as the skin turns.
          float fishGlance = saturate(dot(normal, normalize(vViewPosition)));
          vec3 fishNacre = 0.5 + 0.5 * cos(6.2832 * (fishGlance * 1.2 + vMapUv.x * 0.8 + vec3(0.0, 0.33, 0.67)));
          material.clearcoatF0 *= mix(vec3(1.0), 0.55 + 1.5 * fishNacre, 0.8 * uSkin.y);
        }
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        // Scales stop at the gill cover: the head is smooth. And a scale only a few pixels wide cannot be drawn:
        // a field of them turns into a halftone. From that distance they melt down to a fine sparkle.
        float fishScaleSize = 0.5 / max(0.00001, length(fwidth(vNormalMapUv)));
        float fishScales = (1.0 - smoothstep(uSkin.z - 0.07, uSkin.z + 0.02, vMapUv.x)) * (1.0 - fishSpeck) * mix(0.2, 1.0, smoothstep(5.0, 15.0, fishScaleSize));
        ${ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * fishScales;")}
        if (uSkin.y > 0.0) {
          // Pearl, as the sprite paints it: a band of sheen across the flank, aqua on one side and rose on the other,
          // with a fainter echo behind. Here it also slides along the body as the fish turns to the eye.
          // Away from the band the skin keeps its own colours.
          float fishFacing = saturate(dot(normal, normalize(vViewPosition)));
          float fishSlide = 6.2832 * (0.85 * vMapUv.x + 0.4 * vMapUv.y + 0.7 * (1.0 - fishFacing) - 0.62);
          float fishBandHere = pow(0.5 + 0.5 * cos(fishSlide), 2.5) * (0.6 + 0.4 * step(0.0, cos(fishSlide * 0.5)));
          vec3 fishPearl = mix(vec3(0.3, 1.0, 0.87), vec3(1.0, 0.55, 0.87), 0.5 + 0.5 * sin(fishSlide));
          fishPearl = mix(fishPearl, vec3(1.0), pow(0.5 + 0.5 * cos(fishSlide), 12.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, 0.45 * diffuseColor.rgb + 0.6 * fishPearl, 0.72 * fishBandHere * uSkin.y);
        }
        `,
      )
      .replace("#include <lights_fragment_end>", `${AMBIENT}\n#include <lights_fragment_end>`);
  };
  material.customProgramCacheKey = () => "fish-skin";
  return material;
}

// --------------------------------------------------------------------- Fins

export type FinUniforms = {
  /** The second colour, which runs out from the tail's root. */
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
    float fishThin = smoothstep(0.04, 1.0, max(fishAlong * 0.85, fishRoot));

    // Rays, seen close: one bony line per ray, each splitting in two on its way out.
    float fishOff = abs(fract(fishRay) - 0.5);
    float fishFork = smoothstep(0.4, 0.72, max(fishAlong * 0.8, fishRoot));
    float fishLine = 1.0 - smoothstep(0.03, 0.11 + fishFine, abs(fishOff - 0.2 * fishFork));
    // Lines finer than a few pixels would shimmer as a hatch, so they melt away with distance...
    fishLine *= 1.0 - smoothstep(0.15, 0.42, fishFine);
    // ...and leave what the eye sees of a fin from further off: broad soft bands, three rays to a band,
    // which hold until the whole fin is a few pixels across.
    float fishBand = (0.5 + 0.5 * cos(2.0944 * (fishRay - 1.5))) * (1.0 - smoothstep(0.55, 1.3, fishFine));
    // The bands are bone at the root and spread into the membrane toward the edge.
    fishBand *= mix(1.0, 0.7, fishThin);

    // Dense and deep where the fin leaves the body (its colour times itself: deeper, not greyer), the fin's own colour
    // a little way out, and lighter toward the edge, where light comes through.
    vec3 fishOwn = diffuseColor.rgb;
    vec3 fishDeep = mix(fishOwn * fishOwn, vec3(0.001, 0.014, 0.024), 0.2);
    vec3 fishTint = mix(fishDeep, fishOwn, smoothstep(0.0, 0.42, fishThin));
    fishTint = mix(fishTint, fishOwn * 1.12 + 0.07, smoothstep(0.42, 1.0, fishThin));
    // The body's second colour runs out from the tail's root and is gone, without an edge, before the tail's margin.
    fishTint = mix(fishTint, uInner, 0.36 * (1.0 - smoothstep(0.0, 1.35, vPart.y)));
    fishTint *= 1.0 - 0.16 * fishLine - 0.3 * fishBand;
    // Clear enough at the edge to let the water through, but never so clear that the water's colour takes over the fin's.
    float fishAlpha = mix(0.98, 0.83, fishThin) + 0.12 * fishLine + 0.07 * fishBand;

    // The free edge is a hair thicker than the membrane behind it and catches the light: a thin bright line right round the fin.
    float fishHair = max(0.035, 2.2 * fwidth(fishAlong));
    float fishRim = smoothstep(1.0 - fishHair, 1.0 - 0.3 * fishHair, fishAlong);
    // A ray may also enter the fin through a free edge (the leading edge of a tail's lobe): far from the root, that is an edge too.
    fishRim = max(fishRim, (1.0 - smoothstep(0.3 * fishHair, fishHair, fishAlong)) * smoothstep(0.3, 0.5, fishRoot));
    fishTint = mix(fishTint, mix(fishOwn, vec3(1.0), 0.45), 0.7 * fishRim);
    fishAlpha = mix(fishAlpha, 0.96, 0.8 * fishRim);

    if (uAil.y > 0.0) {
      // Fin rot: the membrane is eaten back from the edge, further between the rays than along them, and its new edge is dark.
      float fishLuck = 0.5 + 0.3 * sin(fishRay * 0.9 + vPart.x) + 0.2 * sin(fishRay * 2.3 + 1.7);
      float fishKept = mix(0.46, 0.74, fishLuck) + 0.07 * (1.0 - smoothstep(0.0, 0.42, fishOff));
      float fishSoft = fwidth(fishAlong) + 0.015;
      float fishGone = smoothstep(fishKept - fishSoft, fishKept + fishSoft, fishAlong);
      float fishBurnt = smoothstep(fishKept - 0.3, fishKept, fishAlong);
      fishTint = mix(fishTint, fishTint * vec3(0.3, 0.2, 0.17), 0.8 * fishBurnt * uAil.y);
      fishAlpha *= mix(1.0, 0.7, uAil.y) * (1.0 - fishGone * uAil.y);
    }
    if (uAil.x > 0.0) {
      vec2 fishSpecks = fishIch(vRest + 0.013) * uAil.x;
      fishTint *= 1.0 - 0.3 * (fishSpecks.y - fishSpecks.x);
      fishTint = mix(fishTint, vec3(0.96, 0.98, 0.95), fishSpecks.x);
      fishAlpha = mix(fishAlpha, 1.0, fishSpecks.y * step(0.01, fishAlpha));
    }
    diffuseColor = vec4(fishTint, clamp(fishAlpha, 0.0, 1.0) * vPart.z * opacity);
  }
`;

/** Light from behind comes through the membrane in the membrane's own colour. */
const FIN_GLOW = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      // From behind it shines through; along the membrane it scatters inside it. Either way the fin lights up.
      float fishFacing = dot(geometryNormal, directionalLights[i].direction);
      float fishThrough = 0.8 * saturate(-fishFacing) + 0.5 * (1.0 - abs(fishFacing));
      reflectedLight.directDiffuse += fishThrough * directionalLights[i].color * BRDF_Lambert(material.diffuseContribution);
    }
  #endif
  #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) {
      irradiance += getHemisphereLightIrradiance(hemisphereLights[i], -geometryNormal) * 0.55;
    }
  #endif
  ${AMBIENT}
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
  // The eyes lie right on the skin; a nudge toward the viewer keeps the two surfaces from flickering through each other.
  const material = new MeshStandardMaterial({ map: eye, roughness: 0.07, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.defines = { ...material.defines, FISH_FLEX: "" };
  material.onBeforeCompile = (shader) => {
    swim(shader, uniforms, "attribute float aTone;\nvarying float vTone;", "vTone = aTone;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uAccent;\nvarying float vTone;")
      .replace("#include <map_fragment>", "diffuseColor.rgb = mix(uAccent, texture2D(map, vMapUv).rgb, vTone);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.5, roughnessFactor, vTone);")
      // As on the skin: no glare round the rim of the eye, only the glint where the lamp strikes it.
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularF90 = 0.3;")
      .replace("#include <lights_fragment_end>", `${AMBIENT}\n#include <lights_fragment_end>`);
  };
  material.customProgramCacheKey = () => "fish-detail";
  return material;
}
