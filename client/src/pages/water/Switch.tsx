import styles from "./water.module.css";

type SwitchProps = {
  checked: boolean;
  /** What the switch controls, for screen readers. */
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

/** An on/off control. The shared kit has none yet, so the water lab carries its own. */
export default function Switch({ checked, label, disabled = false, onChange }: SwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={styles.switch} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className={styles.switchThumb} aria-hidden="true" />
    </button>
  );
}
