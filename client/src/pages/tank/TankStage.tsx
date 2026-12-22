/**
 * The lit tank.
 *
 * It is shown as a real box of water behind the stage's glass (`Stage3D`):
 * fish swim near and far, and looking around changes the view the way it does
 * in front of a real tank. A browser that cannot draw that gets the same tank
 * in flat layers (`Stage2D`). Either way the stage carries the same controls.
 *
 * What the keeper sees is data: the light theme and switch, how clear the
 * water is, which plants and ornament are installed, the air pump and heater,
 * and above all how each fish is doing, which shows in the way it swims.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Lightbulb, LightbulbOff } from "lucide-react";

import type { Fish, Tank } from "../../api/types";
import { clamp } from "../../lib/format";
import { useCatalog } from "../../state/store";
import type { EnvSettings } from "./scene3d/contract";
import type { TankFish } from "./scene3d/view";
import Stage2D from "./Stage2D";
import type { StageSwimmer } from "./Stage2D";
import Stage3D from "./Stage3D";
import { layerOf, moodOf, SCENE } from "./swim";
import { lightTheme, murkLevel, plantTheme, spriteUnits, toyTheme } from "./tankLogic";
import { useElementSize } from "./useElementSize";
import { useMediaQuery } from "./useMediaQuery";
import type { StageCue } from "./useSwimmers";
import { canShowDepth, giveUpDepth } from "./webgl";
import styles from "./stage.module.css";
import { ButtonLink } from "../../ui";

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

export default function TankStage({ tank, fish, selectedId = null, onSelect, cue = null, onToggleLight, locked = false, preview = false }: TankStageProps) {
  const catalog = useCatalog();
  const stageRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(stageRef);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [flat, setFlat] = useState(() => !canShowDepth());
  const fallBack = useCallback(() => {
    giveUpDepth();
    setFlat(true);
  }, []);
  const scale = size.height / SCENE.height;

  const { decor, equipment, water } = tank;
  const light = lightTheme(decor.light_theme);
  const plants = plantTheme(decor.plant_theme);
  const toy = toyTheme(decor.toy_theme);
  const murk = murkLevel(water.clarity);
  const heating = equipment.heater_level > 0 && water.temperature < equipment.target_temperature - 0.2;
  const heaterLabel = heating ? `Heater is warming the water to ${equipment.target_temperature} °C` : `Heater is holding ${equipment.target_temperature} °C`;

  const swimmers = useMemo<StageSwimmer[]>(() => {
    const adultSize = new Map(catalog.species.map((species) => [species.code, species.adult_size_cm]));
    // On a small stage the fish are drawn a little larger so they stay easy to see and to tap.
    const boost = scale > 0 ? 1 + clamp((0.46 - scale) / 0.2, 0, 1) * 0.26 : 1;
    return fish.map((entry) => ({
      fish: entry,
      layer: layerOf(entry.id),
      spec: {
        id: entry.id,
        size: spriteUnits(entry, adultSize.get(entry.species_code), fish.length) * boost,
        mood: moodOf(entry),
        fry: entry.stage === "fry",
      },
    }));
  }, [catalog.species, fish, scale]);
  const specs = useMemo(() => swimmers.map((swimmer) => swimmer.spec), [swimmers]);

  // What the 3D view needs, kept stable so it only hears about real changes.
  const deepFish = useMemo<TankFish[]>(() => swimmers.map(({ fish: entry, spec }) => ({ id: entry.id, look: entry.look, disease: entry.disease, spec })), [swimmers]);
  const airPump = equipment.air_pump_level;
  const lit = equipment.light_on;
  const bubbles = decor.bubbles_enabled;
  const heater = equipment.heater_level > 0 ? (heating ? "heating" : "holding") : "none";
  const filterClogged = equipment.filter_condition < 35;
  const settings = useMemo<EnvSettings>(() => ({ light, lit, plants, toy, murk, bubbles, airPump, heater, filterClogged }), [light, lit, plants, toy, murk, bubbles, airPump, heater, filterClogged]);

  const selected = preview ? undefined : fish.find((entry) => entry.id === selectedId);
  const select = preview ? undefined : onSelect;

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
      data-depth={flat ? "flat" : "deep"}
      style={{ "--u": `${scale.toFixed(4)}px`, "--murk": murk.toFixed(3) } as CSSProperties}
    >
      {flat ? (
        <Stage2D
          stageRef={stageRef}
          size={size}
          scale={scale}
          reducedMotion={reducedMotion}
          tank={tank}
          swimmers={swimmers}
          specs={specs}
          selected={selected}
          cue={cue}
          plants={plants}
          toy={toy}
          murk={murk}
          heating={heating}
          heaterLabel={heaterLabel}
          onSelect={select}
        />
      ) : (
        <>
          <Stage3D size={size} reducedMotion={reducedMotion} settings={settings} fish={deepFish} selectedId={selected?.id ?? null} selectedName={selected?.name ?? null} cue={cue} onSelect={select} onFail={fallBack} />
          {/* The flat stage labels its heater drawing; here the same words are kept for screen readers. */}
          {equipment.heater_level > 0 && <span className="visually-hidden">{heaterLabel}</span>}
        </>
      )}
      <div className={styles.glass} />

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
