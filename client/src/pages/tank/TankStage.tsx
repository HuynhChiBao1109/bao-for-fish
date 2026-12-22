/**
 * The lit tank. Layers, back to front: water and light shafts, far plants and
 * sand, the ornament and the main plants, bubbles and equipment, the fish,
 * near plants and the sand lip, then haze, the waterline and the glass.
 *
 * What the keeper sees is data: the light theme and switch, how clear the
 * water is, which plants and ornament are installed, the air pump and heater,
 * and above all how each fish is doing, which shows in the way it swims.
 */
import { useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { Lightbulb, LightbulbOff } from "lucide-react";

import type { Fish, Tank } from "../../api/types";
import FishSprite from "../../fish/FishSprite";
import { clamp } from "../../lib/format";
import { useCatalog } from "../../state/store";
import Bubbles from "./Bubbles";
import ButtonLink from "./ButtonLink";
import { BackScenery, FrontScenery, LightShafts, Specks, Surface } from "./Scenery";
import { layerOf, moodOf, SCENE } from "./swim";
import type { SwimmerSpec } from "./swim";
import { lightTheme, murkLevel, plantTheme, spriteUnits, toyTheme } from "./tankLogic";
import type { ToyTheme } from "./tankLogic";
import { useElementSize } from "./useElementSize";
import { useMediaQuery } from "./useMediaQuery";
import { useSwimmers } from "./useSwimmers";
import type { StageCue } from "./useSwimmers";
import styles from "./stage.module.css";

type TankStageProps = {
  tank: Tank;
  /** The fish swimming in the display tank. Keep the array stable between snapshots. */
  fish: Fish[];
  selectedId?: number | null;
  onSelect?: (fishId: number) => void;
  /** A feeding or a play session to act out. */
  cue?: StageCue | null;
  onToggleLight?: () => void;
  /** Disable the light switch while another action runs. */
  locked?: boolean;
  /** A small, hands-off stage for trying out decor. */
  preview?: boolean;
};

/** Where a playing fish heads for: the middle of each ornament, in scene units. */
const TOY_SPOT: Record<ToyTheme, { x: number; y: number }> = {
  hoop: { x: 1010, y: 702 },
  castle: { x: 1016, y: 610 },
  chest: { x: 1015, y: 700 },
};

export default function TankStage({ tank, fish, selectedId = null, onSelect, cue = null, onToggleLight, locked = false, preview = false }: TankStageProps) {
  const catalog = useCatalog();
  const stageRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(stageRef);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const scale = size.height / SCENE.height;

  const { decor, equipment, water } = tank;
  const light = lightTheme(decor.light_theme);
  const plants = plantTheme(decor.plant_theme);
  const toy = toyTheme(decor.toy_theme);
  const murk = murkLevel(water.clarity);
  const heating = equipment.heater_level > 0 && water.temperature < equipment.target_temperature - 0.2;

  const swimmers = useMemo(() => {
    const adultSize = new Map(catalog.species.map((species) => [species.code, species.adult_size_cm]));
    // On a small stage the fish are drawn a little larger so they stay easy to see and to tap.
    const boost = scale > 0 ? 1 + clamp((0.46 - scale) / 0.2, 0, 1) * 0.26 : 1;
    return fish.map((entry) => {
      const layer = layerOf(entry.id);
      const spec: SwimmerSpec = {
        id: entry.id,
        size: spriteUnits(entry, adultSize.get(entry.species_code), fish.length) * boost,
        mood: moodOf(entry),
        fry: entry.stage === "fry",
      };
      return { fish: entry, layer, spec };
    });
  }, [catalog.species, fish, scale]);
  const specs = useMemo(() => swimmers.map((swimmer) => swimmer.spec), [swimmers]);

  useSwimmers({ stageRef, size, reducedMotion, specs, selectedId: preview ? null : selectedId, cue, toy: TOY_SPOT[toy], pelletClass: styles.pellet });

  const selected = preview ? undefined : fish.find((entry) => entry.id === selectedId);

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      role="group"
      aria-label={preview ? "Preview of the tank" : "Display tank"}
      data-light={light}
      data-plants={plants}
      data-lit={equipment.light_on}
      data-preview={preview}
      style={{ "--u": `${scale.toFixed(4)}px`, "--murk": murk.toFixed(3) } as CSSProperties}
    >
      <div className={styles.sceneBox}>
        <div className={styles.water} />
        <LightShafts />
        <BackScenery plants={plants} toy={toy} airStone={equipment.air_pump_level > 0} />
        <Bubbles ambient={decor.bubbles_enabled} pump={equipment.air_pump_level} />
      </div>

      <FilterIntake clogged={equipment.filter_condition < 35} />
      {equipment.heater_level > 0 && <Heater heating={heating} target={equipment.target_temperature} />}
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
                {!preview && <div className={styles.hit} onClick={() => onSelect?.(entry.id)} />}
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
      <div className={styles.glass} />

      {selected && (
        <div className={styles.nameTag} data-name-tag aria-hidden="true">
          {selected.name}
        </div>
      )}

      {!preview && (
        <>
          <p className={styles.population}>
            <b className="num">
              {fish.length} / {tank.capacity}
            </b>{" "}
            fish
          </p>
          <button
            type="button"
            className={styles.lightSwitch}
            role="switch"
            aria-checked={equipment.light_on}
            aria-label="Tank light"
            title={equipment.light_on ? "Turn the tank light off" : "Turn the tank light on"}
            disabled={locked}
            onClick={onToggleLight}
          >
            {equipment.light_on ? <Lightbulb size={15} aria-hidden="true" /> : <LightbulbOff size={15} aria-hidden="true" />}
            {equipment.light_on ? "Light on" : "Light off"}
          </button>
        </>
      )}

      {!preview && fish.length === 0 && (
        <div className={styles.invite}>
          <h2>This tank is waiting for its first fish</h2>
          <p>Hatch an egg in the hatchery, or adopt a fish from another keeper on the market.</p>
          <div className={styles.inviteActions}>
            <ButtonLink to="/hatchery" variant="primary">
              Open hatchery
            </ButtonLink>
            <ButtonLink to="/market">Browse the market</ButtonLink>
          </div>
        </div>
      )}
    </div>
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
function Heater({ heating, target }: { heating: boolean; target: number }) {
  const label = heating ? `Heater is warming the water to ${target} °C` : `Heater is holding ${target} °C`;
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
