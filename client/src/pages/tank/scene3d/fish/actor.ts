/**
 * One fish: a solid body, a sheet of fins and a pair of eyes, built from the
 * same look the 2D sprite draws and swum by three numbers a frame.
 *
 * Three meshes, three draw calls. Geometry belongs to the body shape and the
 * tail kind, the skin texture to the look; fish of a kind share them. What is
 * a fish's own is small: its materials' uniforms (where it is in its tail
 * beat, how it is bent, what ails it).
 */
import { CanvasTexture, Color, Group, Mesh, RepeatWrapping, SRGBColorSpace, Vector2, Vector4 } from "three";
import type { BufferGeometry, Texture } from "three";

import type { DiseaseCode } from "../../../../api/types";
import type { FishActor, FishActorOptions } from "../contract";
import { anatomyOf } from "./anatomy";
import { buildBody } from "./body";
import { buildDetails } from "./details";
import type { DetailBuild } from "./details";
import { buildFins, TAIL_SOFTNESS } from "./fins";
import type { FinBuild } from "./fins";
import { createDetailMaterial, createFinMaterial, createSkinMaterial } from "./materials";
import { Shared } from "./shared";
import { paintEye, paintSkin, scaleGrid, scaleNormalTile, skinKey } from "./skin";

const bodies = new Shared<BufferGeometry>((geometry) => geometry.dispose());
const finSets = new Shared<FinBuild>((build) => build.geometry.dispose());
const detailSets = new Shared<DetailBuild>((build) => build.geometry.dispose());
const textures = new Shared<Texture>((texture) => texture.dispose());

/** Radians of tail beat per second at an easy cruise (`beat` = 1): a little over one beat a second. */
const BEAT_RATE = 7;
/** The fins paddle at their own pace, and keep paddling when the fish hangs still. */
const FIN_RATE = 6.2;
/** How much of a wave lies along the body at once: under one full wave, so the fish reads as an S and never a zigzag. */
const WAVES = 5.2;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A steady 0–1 number from a fish's seed. */
function chance(seed: number, salt: number): number {
  const value = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

export function createFishActor({ look, disease, seed, renderer }: FishActorOptions): FishActor {
  const anatomy = anatomyOf(look.body);
  const bodyKey = anatomy.body;
  const finKey = `${anatomy.body}|${look.fin}`;
  const skinId = `skin|${skinKey(look)}`;
  const scaleId = `scales|${anatomy.body}`;
  const sharp = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // --- Shared pieces
  const bodyGeometry = bodies.take(bodyKey, () => buildBody(anatomy));
  const fins = finSets.take(finKey, () => buildFins(anatomy, look.fin));
  const details = detailSets.take(bodyKey, () => buildDetails(anatomy));
  const skin = textures.take(skinId, () => {
    const texture = new CanvasTexture(paintSkin(look, anatomy));
    texture.colorSpace = SRGBColorSpace;
    // Row 0 of the painting is the fish's back (v = 0).
    texture.flipY = false;
    texture.anisotropy = sharp;
    return texture;
  });
  const scales = textures.take(scaleId, () => {
    const grid = scaleGrid(anatomy);
    const texture = new CanvasTexture(scaleNormalTile());
    texture.flipY = false;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    // The tile holds two scales each way, and the skin painting counts the same scales.
    texture.repeat.set(grid.columns / 2, grid.rows / 2);
    texture.anisotropy = sharp;
    return texture;
  });
  const eye = textures.take("eye", () => {
    const texture = new CanvasTexture(paintEye());
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    return texture;
  });

  // --- This fish's own
  const bodyLength = anatomy.length / 200;
  const grid = scaleGrid(anatomy);
  const uniforms = {
    uSwim: { value: new Vector4(0, 0, 0, TAIL_SOFTNESS[look.fin] ?? 0.4) },
    uSpine: { value: new Vector4((anatomy.xNose - 100) / 200, 1 / bodyLength, (60 - anatomy.shape.tail[1]) / 200, WAVES) },
    uFin: { value: new Vector4(0, 1, 0, 0) },
  };
  const skinUniforms = {
    uSkin: { value: new Vector4(0, look.shimmer ? 1 : 0, (anatomy.shape.eye[0] - 13 - anatomy.xTail) / anatomy.length, 0) },
    // About one white spot to every ten sprite units of skin, each way.
    uCells: { value: new Vector2(anatomy.length / 10, (grid.rows * anatomy.species.scale) / 10) },
  };
  const finUniforms = { uInner: { value: new Color(look.secondary) }, uAil: { value: new Vector4(0, 0, 0, 0) } };
  const detailUniforms = { uAccent: { value: new Color(look.accent) } };

  const accent = new Color(look.accent);
  const sheen = new Color(look.secondary).lerp(new Color("#ffffff"), 0.55);
  const skinMaterial = createSkinMaterial({ map: skin, scales, shimmer: look.shimmer, sheen }, { ...uniforms, ...skinUniforms });
  const finMaterial = createFinMaterial(accent, { ...uniforms, ...finUniforms });
  const detailMaterial = createDetailMaterial(eye, { ...uniforms, ...detailUniforms });

  const object = new Group();
  const bodyMesh = new Mesh(bodyGeometry, skinMaterial);
  const detailMesh = new Mesh(details.geometry, detailMaterial);
  const finMesh = new Mesh(fins.geometry, finMaterial);
  object.add(bodyMesh, detailMesh, finMesh);

  // --- Size, fins included
  const box = bodyGeometry.boundingBox?.clone();
  if (box && fins.geometry.boundingBox) box.union(fins.geometry.boundingBox);
  if (box && details.geometry.boundingBox) box.union(details.geometry.boundingBox);
  const extent = box ? { length: box.max.x - box.min.x, height: box.max.y - box.min.y, thickness: box.max.z - box.min.z } : { length: 0.7, height: 0.3, thickness: 0.12 };

  // --- Motion
  // Two fish of one look do not beat in step, or at quite the same pace.
  let phase = chance(seed, 1) * Math.PI * 2;
  let finPhase = chance(seed, 2) * Math.PI * 2;
  const pace = 0.92 + 0.16 * chance(seed, 3);
  let drive = 1;
  let bend = 0;
  let swollen = disease === "bloat" ? 1 : 0;
  let swellGoal = swollen;
  let eased = false;

  const ail = (code: DiseaseCode | null) => {
    skinUniforms.uSkin.value.x = code === "ich" ? 1 : 0;
    finUniforms.uAil.value.x = code === "ich" ? 1 : 0;
    finUniforms.uAil.value.y = code === "fin_rot" ? 1 : 0;
    swellGoal = code === "bloat" ? 1 : 0;
  };
  ail(disease);

  const pose = () => {
    // A harder beat is a wider one: the tail joint swings about 4% of the body's length when idling and 9% when darting.
    uniforms.uSwim.value.x = phase;
    uniforms.uSwim.value.y = bodyLength * (0.03 + 0.024 * drive);
    uniforms.uSwim.value.z = bend * bodyLength * 0.55;
    uniforms.uFin.value.x = finPhase;
    uniforms.uFin.value.y = 0.5 + 0.32 * drive;
    uniforms.uFin.value.z = swollen;
  };
  pose();

  return {
    object,
    extent,
    update({ dt, beat, turn }) {
      const want = clamp(beat, 0.3, 3);
      const turning = clamp(turn, -1, 1);
      // Kept within one turn, so the shader's arithmetic stays exact however long the tank runs.
      phase = (phase + dt * want * pace * BEAT_RATE) % (Math.PI * 2);
      finPhase = (finPhase + dt * (0.6 + 0.4 * want) * pace * FIN_RATE) % (Math.PI * 2);
      if (dt > 0 && eased) {
        drive += (want - drive) * Math.min(1, dt * 4);
        bend += (turning - bend) * Math.min(1, dt * 8);
        swollen += (swellGoal - swollen) * Math.min(1, dt * 2.5);
      } else {
        // Motion is off, or this is the first frame: there is nothing to ease from. The wave held at any phase is a gentle S.
        drive = want;
        bend = turning;
        swollen = swellGoal;
      }
      eased = dt > 0;
      pose();
    },
    setDisease(code) {
      ail(code);
    },
    dispose() {
      object.remove(bodyMesh, detailMesh, finMesh);
      skinMaterial.dispose();
      finMaterial.dispose();
      detailMaterial.dispose();
      bodies.give(bodyKey);
      finSets.give(finKey);
      detailSets.give(bodyKey);
      textures.give(skinId);
      textures.give(scaleId);
      textures.give("eye");
    },
  };
}
