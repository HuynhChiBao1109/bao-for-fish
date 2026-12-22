import { useId } from "react";
import { Link } from "react-router-dom";

import type { Fish, InventoryEntry, Tank, TankDecor } from "../../api/types";
import { useBusy, useStock } from "../../state/store";
import { Button, Dialog } from "../../ui";
import TankStage from "./TankStage";
import styles from "./tank.module.css";

type DecorateDialogProps = {
  /** The design being tried out; null while the dialog is closed. */
  draft: TankDecor | null;
  tank: Tank;
  fish: Fish[];
  onChange: (draft: TankDecor) => void;
  onSave: () => void;
  onClose: () => void;
};

function sameDecor(a: TankDecor, b: TankDecor): boolean {
  return a.light_theme === b.light_theme && a.plant_theme === b.plant_theme && a.toy_theme === b.toy_theme && a.bubbles_enabled === b.bubbles_enabled;
}

/** Try lighting, plants and an ornament on a live copy of the tank, then save the lot at once. */
export default function DecorateDialog({ draft, tank, fish, onChange, onSave, onClose }: DecorateDialogProps) {
  const lights = useStock("light");
  const plants = useStock("plant");
  const toys = useStock("toy");
  const saving = useBusy("decorate");
  const locked = useBusy();
  const bubblesId = useId();

  if (!draft) return null;
  const changed = !sameDecor(draft, tank.decor);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Decorate the tank"
      lede="Changes show in the tank straight away and are kept when you save."
      width={860}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" busy={saving} disabled={locked || !changed} onClick={onSave}>
            Save design
          </Button>
        </>
      }
    >
      <div className={styles.decor}>
        <div className={styles.decorPreview}>
          {/* Always lit here: a light theme cannot be judged with the lamp off. */}
          <TankStage tank={{ ...tank, decor: draft, equipment: { ...tank.equipment, light_on: true } }} fish={fish} preview />
        </div>

        <div className={styles.decorOptions}>
          <OptionGroup label="Lighting" options={lights} value={draft.light_theme} swatch onPick={(code) => onChange({ ...draft, light_theme: code })} />
          <OptionGroup label="Plants" options={plants} value={draft.plant_theme} onPick={(code) => onChange({ ...draft, plant_theme: code })} />
          <OptionGroup label="Ornament" options={toys} value={draft.toy_theme} onPick={(code) => onChange({ ...draft, toy_theme: code })} />

          <div className={styles.switchRow}>
            <div>
              <label htmlFor={bubblesId}>Bubbles</label>
              <p>A few lazy bubbles rise through the water.</p>
            </div>
            <button
              id={bubblesId}
              type="button"
              role="switch"
              className={styles.switch}
              aria-checked={draft.bubbles_enabled}
              onClick={() => onChange({ ...draft, bubbles_enabled: !draft.bubbles_enabled })}
            >
              <i aria-hidden="true" />
            </button>
          </div>

          <p className={styles.note}>
            You can only use what you own. <Link to="/supplies">Find more lights, plants and ornaments in supplies</Link>.
          </p>
        </div>
      </div>
    </Dialog>
  );
}

type OptionGroupProps = {
  label: string;
  options: InventoryEntry[];
  value: string;
  /** Show a dab of the light's colour next to each name. */
  swatch?: boolean;
  onPick: (code: string) => void;
};

function OptionGroup({ label, options, value, swatch = false, onPick }: OptionGroupProps) {
  const name = useId();
  const chosen = options.find((entry) => entry.item.code === value);
  return (
    <fieldset className={styles.optionGroup}>
      <legend>{label}</legend>
      {options.length === 0 ? (
        <p className={styles.note}>You do not own any yet.</p>
      ) : (
        <div className={styles.chips}>
          {options.map((entry) => (
            <label key={entry.item.code} className={styles.chip} data-selected={entry.item.code === value}>
              <input type="radio" name={name} checked={entry.item.code === value} onChange={() => onPick(entry.item.code)} />
              {swatch && <i className={styles.swatch} data-light={entry.item.code} aria-hidden="true" />}
              {entry.item.name}
            </label>
          ))}
        </div>
      )}
      {chosen && <p className={styles.optionNote}>{chosen.item.description}</p>}
    </fieldset>
  );
}
