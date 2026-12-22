/**
 * Everything in the 3D tank that is not a fish: the glass box and the room
 * around it, the water and its light, the sand, the plants, the ornament and
 * the equipment. `createEnvironment` builds it from the tank's settings.
 *
 * Each part lives in its own file and makes a handful of meshes at most; they
 * all read the same uniforms (shared.ts), which this file fills from the
 * rig's eased state once per frame, so a change of light theme, the lamp
 * switch and dirty water move through the whole box together.
 *
 * Draw order, for the things that are not simply solid:
 *   -10  the panes (dark glass over the mirrored floor behind them)
 *     1  fish shadows on the sand (view.ts)
 *     3  the heater's glass          4  light shafts
 *     5  bubbles                     6  specks in dirty water
 *     7  the heater lamp's halo     30  waterline, sand face and film on the front pane
 */
import { Group } from "three";

import { floorHeight } from "../contract";
import type { EnvSettings, Environment, EnvironmentOptions, TankDims } from "../contract";
import { createBubbles } from "./bubbles";
import type { Stream } from "./bubbles";
import { createCaustics } from "./caustics";
import { createGear, filterPlace } from "./gear";
import { createPlants } from "./plants";
import { createSand } from "./sand";
import { createShared } from "./shared";
import { createShell } from "./shell";
import { createToy } from "./toys";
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
  const plants = createPlants(shared);
  const toy = createToy(shared);
  const gear = createGear(shared);
  const bubbles = createBubbles(shared);
  object.add(shell.object, sand.object, water.object, plants.object, toy.object, gear.object, bubbles.object);

  const fitGear = () => gear.set(settings, dims);
  const placeToy = () => toy.set(settings.toy, dims);
  /** Plants grow round whatever else stands on the sand, so they come last. */
  const plant = () => {
    const filter = filterPlace(dims);
    plants.set(settings.plants, dims, [toy.clearing(), ...gear.clearings(), { x: filter.x, z: filter.z, radius: 0.7 }]);
  };
  const blow = () => {
    const streams: Stream[] = [];
    const stone = gear.airStone();
    if (stone) {
      const strong = settings.airPump >= 2;
      streams.push({ ...stone, count: strong ? 120 : 64, spread: strong ? 0.55 : 0.32, radius: strong ? [0.028, 0.13] : [0.024, 0.105], seconds: strong ? [2.2, 4] : [2.7, 4.7] });
    }
    if (settings.bubbles) {
      // Thin, lazy streams from three spots on the sand: one in each bed and one at the back.
      const spots: Array<[number, number]> = [
        [-(dims.halfWidth - 2.7), -5.9],
        [-0.5 * (dims.halfWidth / 8), -6.35],
        [dims.halfWidth - 2.4, -4.3],
      ];
      for (const [x, z] of spots) streams.push({ x, y: floorHeight(x, z, dims) + 0.03, z, count: 8, spread: 0.2, radius: [0.035, 0.08], seconds: [8.5, 13] });
    }
    bubbles.set(streams);
  };

  placeToy();
  fitGear();
  plant();
  blow();

  return {
    object,
    setDims(next) {
      if (Math.abs(next.halfWidth - dims.halfWidth) < 1e-4 && Math.abs(next.depth - dims.depth) < 1e-4) return;
      dims = { ...next };
      shared.setDims(dims);
      shell.setDims(dims);
      sand.setDims(dims);
      water.setDims(dims);
      placeToy();
      fitGear();
      plant();
      blow();
    },
    setSettings(next) {
      const before = settings;
      settings = { ...next };
      // Light and murk are not handled here: they arrive eased, through the rig, every frame.
      const toyChanged = settings.toy !== before.toy;
      const gearChanged = settings.airPump !== before.airPump || settings.heater !== before.heater || settings.filterClogged !== before.filterClogged;
      // Plants only move when something they grow round appears or goes.
      const groundChanged = toyChanged || settings.airPump > 0 !== before.airPump > 0 || (settings.heater === "none") !== (before.heater === "none");
      if (toyChanged) placeToy();
      if (gearChanged) fitGear();
      if (settings.plants !== before.plants || groundChanged) plant();
      if (settings.bubbles !== before.bubbles || settings.airPump !== before.airPump) blow();
    },
    update(frame) {
      shared.update(frame);
      caustics.render(renderer, frame.time);
      shell.update(frame);
      water.update(frame, renderer);
      gear.update(frame);
    },
    toySpot: () => toy.spot(),
    obstacles: () => toy.obstacles(),
    dispose() {
      shell.dispose();
      sand.dispose();
      water.dispose();
      plants.dispose();
      toy.dispose();
      gear.dispose();
      bubbles.dispose();
      caustics.dispose();
      shared.dispose();
    },
  };
}
