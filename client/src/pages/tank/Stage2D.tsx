/**
 * The flat stage: the tank drawn in layers of SVG and CSS. It is what the
 * keeper sees when the browser cannot show the 3D tank (see `webgl.ts`).
 *
 * Layers, back to front: water and light shafts, far plants and sand, the
 * ornament and the main plants, bubbles and equipment, the fish, near plants
 * and the sand lip, then haze, the waterline and the lamp's dimmer. The glass
 * and the controls on top belong to `TankStage`.
 */
import type { CSSProperties, RefObject } from "react";

import type { Fish, Tank } from "../../api/types";
import FishSprite from "../../fish/FishSprite";
import Bubbles from "./Bubbles";
import { BackScenery, FrontScenery, LightShafts, Specks, Surface } from "./Scenery";
import type { SwimmerSpec } from "./swim";
import type { PlantTheme, ToyTheme } from "./tankLogic";
import type { ElementSize } from "./useElementSize";
import { useSwimmers } from "./useSwimmers";
import type { StageCue } from "./useSwimmers";
import styles from "./stage.module.css";

export type StageSwimmer = { fish: Fish; layer: number; spec: SwimmerSpec };

type Stage2DProps = {
  stageRef: RefObject<HTMLDivElement | null>;
  size: ElementSize;
  /** px per scene unit. */
  scale: number;
  reducedMotion: boolean;
  tank: Tank;
  swimmers: StageSwimmer[];
  specs: SwimmerSpec[];
  selected: Fish | undefined;
  cue: StageCue | null;
  plants: PlantTheme;
  toy: ToyTheme;
  murk: number;
  heating: boolean;
  heaterLabel: string;
  /** Absent on a hands-off stage. */
  onSelect?: (fishId: number) => void;
};

/** Where a playing fish heads for: the middle of each ornament, in scene units. */
const TOY_SPOT: Record<ToyTheme, { x: number; y: number }> = {
  hoop: { x: 1010, y: 702 },
  castle: { x: 1016, y: 610 },
  chest: { x: 1015, y: 700 },
};

export default function Stage2D({ stageRef, size, scale, reducedMotion, tank, swimmers, specs, selected, cue, plants, toy, murk, heating, heaterLabel, onSelect }: Stage2DProps) {
  const { decor, equipment } = tank;

  useSwimmers({ stageRef, size, reducedMotion, specs, selectedId: selected?.id ?? null, cue, toy: TOY_SPOT[toy], pelletClass: styles.pellet });

  return (
    <>
      <div className={styles.sceneBox}>
        <div className={styles.water} />
        <LightShafts />
        <BackScenery plants={plants} toy={toy} airStone={equipment.air_pump_level > 0} />
        <Bubbles ambient={decor.bubbles_enabled} pump={equipment.air_pump_level} />
      </div>

      <FilterIntake clogged={equipment.filter_condition < 35} />
      {equipment.heater_level > 0 && <Heater heating={heating} label={heaterLabel} />}
      <div className={styles.murkBack} />

      <div className={styles.fishLayer} aria-hidden="true">
        <div className={styles.pellets} data-pellets />
        {scale > 0 &&
          swimmers.map(({ fish: entry, layer, spec }) => {
            const width = Math.max(18, Math.round(spec.size * scale * (0.9 + layer * 0.2)));
            const isSelected = entry.id === selected?.id;
            return (
              <div
                key={entry.id}
                className={styles.swimmer}
                data-swimmer={entry.id}
                data-selected={isSelected}
                style={{ "--w": `${width}px`, zIndex: isSelected ? 40 : 10 + Math.round(layer * 20), opacity: (0.84 + layer * 0.16).toFixed(2) } as CSSProperties}
              >
                <span className={styles.ring} />
                <div className={styles.pose} data-pose>
                  <FishSprite look={entry.look} size={width} disease={entry.disease} animated={!reducedMotion} />
                </div>
                {onSelect && <div className={styles.hit} onClick={() => onSelect(entry.id)} />}
              </div>
            );
          })}
      </div>

      <div className={styles.sceneBox}>
        <FrontScenery plants={plants} toy={toy} />
        {murk > 0.3 && <Specks />}
      </div>
      <div className={styles.murkFront} />
      <Surface />
      <div className={styles.dim} />

      {selected && (
        <div className={styles.nameTag} data-name-tag aria-hidden="true">
          {selected.name}
        </div>
      )}
    </>
  );
}

/** A slotted intake tube hanging in the back corner. It browns over as the filter clogs. */
function FilterIntake({ clogged }: { clogged: boolean }) {
  return (
    <svg className={styles.filter} viewBox="0 0 28 240" data-clogged={clogged} aria-hidden="true">
      <path d="M14 0L14 152" className={styles.gearTube} />
      <rect x="5" y="150" width="18" height="80" rx="7" className={styles.gearBody} />
      <path d="M9 166L19 166M9 178L19 178M9 190L19 190M9 202L19 202M9 214L19 214" className={styles.gearSlot} />
    </svg>
  );
}

/** A glass heater on the side wall. Its lamp glows while the water is below the target temperature. */
function Heater({ heating, label }: { heating: boolean; label: string }) {
  return (
    <svg className={styles.heater} viewBox="0 0 28 230" data-heating={heating} role="img" aria-label={label}>
      <title>{label}</title>
      <path d="M14 0L14 24" className={styles.gearTube} />
      <rect x="6" y="22" width="16" height="30" rx="5" className={styles.gearBody} />
      <rect x="8" y="50" width="12" height="172" rx="6" className={styles.heaterGlass} />
      <path d="M14 70L11 84L17 98L11 112L17 126L11 140L17 154L11 168L17 182L14 196" className={styles.heaterCoil} />
      <circle cx="14" cy="37" r="7" className={styles.heaterHalo} />
      <circle cx="14" cy="37" r="3.2" className={styles.heaterLamp} />
    </svg>
  );
}
