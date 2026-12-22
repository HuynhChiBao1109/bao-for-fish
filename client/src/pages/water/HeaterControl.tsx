import { useId, useState } from "react";
import type { CSSProperties } from "react";

import { updateTank } from "../../api/client";
import type { WaterRange } from "../../api/types";
import { clamp } from "../../lib/format";
import { useAct, useBusy } from "../../state/store";
import { Button } from "../../ui";
import { HEATER_TARGET } from "./equipment";
import styles from "./water.module.css";

type HeaterControlProps = {
  /** The saved target, from the tank. */
  target: number;
  /** The highest target the fitted heater can hold; the slider ends there. */
  limit: number | null;
  /** The temperature band of the catalog, drawn under the slider. */
  range: WaterRange | undefined;
};

const { min, step } = HEATER_TARGET;

/**
 * Heater target from 20 °C up to what the fitted heater can hold. Dragging only
 * moves a draft; "Set" saves it, so the tank is not updated on every tick of
 * the slider.
 */
export default function HeaterControl({ target, limit, range }: HeaterControlProps) {
  const max = clamp(limit ?? HEATER_TARGET.max, min + step, HEATER_TARGET.max);
  const share = (value: number) => clamp((value - min) / (max - min), 0, 1) * 100;

  const id = useId();
  const act = useAct();
  const saving = useBusy("tank:heater");
  const anyBusy = useBusy();
  const [draft, setDraft] = useState<number | null>(null);

  const saved = clamp(target, min, max);
  const value = draft ?? saved;
  const dirty = draft !== null && draft !== saved;

  async function save() {
    const result = await act("tank:heater", () => updateTank({ target_temperature: value }));
    if (result) setDraft(null);
  }

  const band = range ? ({ "--band-from": `${share(range.ideal_min)}%`, "--band-to": `${share(range.ideal_max)}%` } as CSSProperties) : undefined;

  return (
    <div className={styles.heater}>
      <div className={styles.heaterTop}>
        <label htmlFor={id}>Target temperature</label>
        <output htmlFor={id} className="num" data-dirty={dirty}>
          {value.toFixed(1)} °C
        </output>
      </div>
      <div className={styles.heaterRow}>
        <div className={styles.heaterSlider}>
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-valuetext={`${value.toFixed(1)} degrees Celsius`}
            onChange={(event) => setDraft(Number(event.target.value))}
          />
          {band && <span className={styles.heaterBand} style={band} aria-hidden="true" />}
        </div>
        <Button size="sm" disabled={!dirty || anyBusy} busy={saving} onClick={() => void save()}>
          Set
        </Button>
      </div>
      <div className={`${styles.heaterScale} num`}>
        <span>{min}</span>
        {range && (
          <span>
            ideal {range.ideal_min}–{range.ideal_max} °C
          </span>
        )}
        <span>{max}</span>
      </div>
    </div>
  );
}
