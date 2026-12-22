import type { CSSProperties } from "react";

import { formatChance } from "./hatchery";
import styles from "./hatchery.module.css";

export type Odd = {
  key: string;
  label: string;
  /** 0–1 */
  chance: number;
  /** Any CSS colour for the bar; defaults to the informational tide. */
  color?: string;
};

/** A short list of chances as bars on one shared 0–100% scale, so lengths compare honestly. */
export default function OddsList({ title, odds }: { title: string; odds: Odd[] }) {
  return (
    <div className={styles.odds}>
      <h4>{title}</h4>
      <ul>
        {odds.map((odd, index) => (
          <li key={`${odd.key}:${index}`} className={styles.odd}>
            <span className={styles.oddLabel} title={odd.label}>
              {odd.label}
            </span>
            <span className={styles.oddTrack} aria-hidden="true">
              <span className={styles.oddFill} style={{ "--bar-width": `${Math.min(1, Math.max(0, odd.chance)) * 100}%`, "--bar-color": odd.color } as CSSProperties} />
            </span>
            <span className={`${styles.oddChance} num`}>{formatChance(odd.chance)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
