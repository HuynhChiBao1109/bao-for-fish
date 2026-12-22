/**
 * Everything in the 3D tank that is not a fish: the glass box and the room
 * around it, the water and its light, the sand, the plants, the ornament and
 * the equipment. `createEnvironment` builds it from the tank's settings.
 *
 * Each part lives in its own file and makes a handful of meshes at most; they
 * all read the same uniforms (shared.ts), which this file fills from the
 * rig's eased state once per frame, so a change of light theme, the lamp
 * switch and dirty water move through the whole box together.
 */
import { Group } from "three";

import type { EnvSettings, Environment, EnvironmentOptions, Obstacle, TankDims, ToySpot } from "../contract";
import { createCaustics } from "./caustics";
import { createSand } from "./sand";
import { createShared } from "./shared";
import { createShell } from "./shell";
import { createWater } from "./water";

export function createEnvironment({ renderer, dims: firstDims, settings: firstSettings }: EnvironmentOptions): Environment {
  const object = new Group();
  let dims: TankDims = { ...firstDims };
  let settings: EnvSettings = { ...firstSettings };

  const shared = createShared(dims);
  const caustics = createCaustics();
  // The floor is seen at a shallow angle: without this the net blurs away toward the back.
  caustics.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  shared.uniforms.uCaustics.value = caustics.texture;
  const shell = createShell(shared, dims);
  const sand = createSand(shared, renderer, dims);
  const water = createWater(shared, dims);
  object.add(shell.object, sand.object, water.object);

  const toySpot = (): ToySpot => ({ x: Math.min(2.1, dims.halfWidth - 2.2), y: -2.2, z: -4.2 });
  const obstacles = (): Obstacle[] => [];

  return {
    object,
    setDims(next) {
      if (Math.abs(next.halfWidth - dims.halfWidth) < 1e-4 && Math.abs(next.depth - dims.depth) < 1e-4) return;
      dims = { ...next };
      shared.setDims(dims);
      shell.setDims(dims);
      sand.setDims(dims);
      water.setDims(dims);
    },
    setSettings(next) {
      settings = { ...next };
      void settings;
    },
    update(frame) {
      shared.update(frame);
      caustics.render(renderer, frame.time);
      shell.update(frame);
      water.update(frame, renderer);
    },
    toySpot,
    obstacles,
    dispose() {
      shell.dispose();
      sand.dispose();
      water.dispose();
      caustics.dispose();
      shared.dispose();
    },
  };
}
