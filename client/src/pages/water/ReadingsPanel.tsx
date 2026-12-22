import { formatParam } from "../../lib/water";
import { Panel, RangeGauge } from "../../ui";
import { groupReadings } from "./advice";
import type { Assessment } from "./advice";
import styles from "./water.module.css";

function ReadingRow({ entry }: { entry: Assessment }) {
  const { range, value, tone, verdict, advice } = entry;
  return (
    <li className={styles.reading} data-tone={tone}>
      <span className={styles.readingName}>{range.label}</span>
      <span className={`${styles.readingValue} num`}>
        <b>{formatParam(range.param, value)}</b>
        <small>{range.unit}</small>
      </span>
      <RangeGauge value={value} range={range} className={styles.readingGauge} />
      <div className={styles.readingNote}>
        <p className={styles.verdict}>
          <i aria-hidden="true" />
          {verdict}
        </p>
        {advice && <p className={styles.advice}>{advice.text}</p>}
      </div>
    </li>
  );
}

/**
 * Every water parameter against its safe band: value, test-strip gauge,
 * verdict and, when a reading is off, what to do about it.
 */
export default function ReadingsPanel({ assessments }: { assessments: ReadonlyArray<Assessment> }) {
  const blocks = groupReadings(assessments);
  const firstCycle = blocks.findIndex((block) => block.cycle);

  return (
    <Panel title="Readings" lede="What the water holds right now, each value on the scale of its safe range." className={styles.areaReadings}>
      <ul className={styles.readings}>
        {blocks.map((block, index) =>
          block.cycle ? (
            // Ammonia, nitrite and nitrate are one chain: keep them together under one note.
            <li key={block.entries[0].range.param} className={styles.cycle}>
              {index === firstCycle && (
                <div className={styles.cycleNote}>
                  <h3>Nitrogen cycle</h3>
                  <p>Fish waste becomes ammonia, and the filter turns it into nitrite, then nitrate. Only a water change removes nitrate.</p>
                </div>
              )}
              <ul className={styles.cycleRows}>
                {block.entries.map((entry) => (
                  <ReadingRow key={entry.range.param} entry={entry} />
                ))}
              </ul>
            </li>
          ) : (
            <ReadingRow key={block.entries[0].range.param} entry={block.entries[0]} />
          ),
        )}
      </ul>
    </Panel>
  );
}
