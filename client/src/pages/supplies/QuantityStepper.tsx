import { Minus, Plus } from "lucide-react";

import { clamp } from "../../lib/format";
import { IconButton } from "../../ui";
import styles from "./supplies.module.css";

type QuantityStepperProps = {
  value: number;
  min?: number;
  max: number;
  /** What is being counted, for screen readers: "Packs of Daily Flakes". */
  label: string;
  disabled?: boolean;
  onChange: (value: number) => void;
};

/** A small minus / count / plus control for how many packs to buy. */
export default function QuantityStepper({ value, min = 1, max, label, disabled = false, onChange }: QuantityStepperProps) {
  const set = (next: number) => onChange(clamp(next, min, max));
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <IconButton size="sm" label="One pack fewer" disabled={disabled || value <= min} onClick={() => set(value - 1)}>
        <Minus size={14} aria-hidden="true" />
      </IconButton>
      <output className="num" aria-live="polite">
        {value}
        <span className="visually-hidden"> {value === 1 ? "pack" : "packs"}</span>
      </output>
      <IconButton size="sm" label="One pack more" disabled={disabled || value >= max} onClick={() => set(value + 1)}>
        <Plus size={14} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
