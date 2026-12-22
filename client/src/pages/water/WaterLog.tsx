import { useMemo, useState } from "react";

import type { WaterRange, WaterReading } from "../../api/types";
import { formatDateTime } from "../../lib/format";
import { describeReading, formatParam, rangeTone } from "../../lib/water";
import { Button } from "../../ui";
import { sourceLabel } from "./advice";
import type { Param } from "./advice";
import SourceMark from "./SourceMark";
import styles from "./water.module.css";

type WaterLogProps = {
  readings: ReadonlyArray<WaterReading>;
  ranges: ReadonlyArray<WaterRange>;
  /** The parameter drawn in the chart; its column is picked out. */
  activeParam: Param;
  /** "the last 7 days" */
  periodLabel: string;
};

const PREVIEW = 8;

/** The readings behind the chart as a table, newest first. Every value the chart shows is here too. */
export default function WaterLog({ readings, ranges, activeParam, periodLabel }: WaterLogProps) {
  const [showAll, setShowAll] = useState(false);
  const newestFirst = useMemo(() => [...readings].sort((a, b) => new Date(b.recorded_at).getTime() - new Date(a.recorded_at).getTime()), [readings]);
  const rows = showAll ? newestFirst : newestFirst.slice(0, PREVIEW);
  const hidden = newestFirst.length - PREVIEW;

  return (
    <div className={styles.log}>
      <div className={styles.logHead}>
        <h3>Water log</h3>
        <p>
          {hidden > 0 && !showAll ? `The latest ${PREVIEW} of ${newestFirst.length} readings from ${periodLabel}.` : `Every reading from ${periodLabel}, newest first.`} Gold values are outside
          the ideal range, coral ones are dangerous.
        </p>
      </div>

      <div className={styles.logScroll} data-expanded={showAll} tabIndex={0} role="region" aria-label="Water log table">
        <table className={`${styles.logTable} num`}>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Source</th>
              <th scope="col">Score</th>
              {ranges.map((range) => (
                <th key={range.param} scope="col" data-active={range.param === activeParam}>
                  {range.label}
                  {range.unit && <small> {range.unit}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((reading) => (
              <tr key={reading.id}>
                <th scope="row">{formatDateTime(reading.recorded_at)}</th>
                <td>
                  <span className={styles.logSource} data-source={reading.source}>
                    {reading.source !== "auto" && <SourceMark source={reading.source} />}
                    {sourceLabel(reading.source)}
                  </span>
                </td>
                <td>{Math.round(reading.score)}</td>
                {ranges.map((range) => {
                  const value = reading[range.param];
                  const tone = rangeTone(value, range);
                  return (
                    <td key={range.param} data-tone={tone} data-active={range.param === activeParam} title={tone === "good" ? undefined : describeReading(value, range)}>
                      {formatParam(range.param, value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hidden > 0 && (
        <div>
          <Button variant="quiet" size="sm" onClick={() => setShowAll((current) => !current)}>
            {showAll ? `Show only the latest ${PREVIEW}` : `Show all ${newestFirst.length} readings`}
          </Button>
        </div>
      )}
    </div>
  );
}
