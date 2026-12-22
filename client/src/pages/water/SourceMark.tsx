import type { WaterReading } from "../../api/types";
import styles from "./chart.module.css";

/**
 * The glyph a reading's source wears in the chart, its key and the log:
 * a round dot for a keeper's test, a diamond for a water change. Automatic
 * readings have no mark; they are the line itself.
 */
export default function SourceMark({ source }: { source: WaterReading["source"] }) {
  return (
    <svg className={styles.sourceMark} width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
      {source === "test" && <circle cx={6} cy={6} r={4} className={styles.testFill} />}
      {source === "water_change" && <rect x={2.4} y={2.4} width={7.2} height={7.2} transform="rotate(45 6 6)" className={styles.changeFill} />}
      {source === "auto" && <line x1={1} y1={6} x2={11} y2={6} className={styles.autoStroke} />}
    </svg>
  );
}
