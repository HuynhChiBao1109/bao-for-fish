import { useState } from "react";
import { FlaskConical } from "lucide-react";

import { getWaterReadings, testWater } from "../../api/client";
import type { TankWater, WaterRange } from "../../api/types";
import { rangeTone } from "../../lib/water";
import { useAct, useBusy } from "../../state/store";
import { useResource } from "../../state/useResource";
import { Button, EmptyState, InlineError, Panel, Select, Skeleton, Tabs } from "../../ui";
import type { TabOption } from "../../ui";
import type { Param } from "./advice";
import { DEFAULT_PERIOD, periodById, PERIODS } from "./periods";
import type { PeriodId } from "./periods";
import ReadingChart from "./ReadingChart";
import WaterLog from "./WaterLog";
import styles from "./water.module.css";

type HistoryPanelProps = {
  ranges: ReadonlyArray<WaterRange>;
  /** Live readings, to flag in the picker which parameters are off right now. */
  water: TankWater;
  /** The parameter the chart opens on. */
  initialParam: Param;
};

const periodOptions: ReadonlyArray<TabOption<PeriodId>> = PERIODS.map((period) => ({
  id: period.id,
  label: (
    <>
      <span className={styles.labelLong}>{period.label}</span>
      <span className={styles.labelShort} aria-label={period.label}>
        {period.short}
      </span>
    </>
  ),
}));

/** The water log over time: one parameter as a line, and every reading as a table. */
export default function HistoryPanel({ ranges, water, initialParam }: HistoryPanelProps) {
  const [periodId, setPeriodId] = useState<PeriodId>(DEFAULT_PERIOD);
  const [param, setParam] = useState<Param>(initialParam);
  const act = useAct();
  const anyBusy = useBusy();
  const testing = useBusy("water:test");

  const period = periodById(periodId);
  const { hours } = period;
  // The period travels with the data, so a slower answer for an old choice is recognisable.
  const log = useResource(() => getWaterReadings(hours).then((readings) => ({ hours, readings })), [hours]);

  const range = ranges.find((entry) => entry.param === param) ?? ranges[0];
  if (!range) return null;

  const paramOptions: Array<TabOption<Param>> = ranges.map((entry) => {
    const tone = rangeTone(water[entry.param], entry);
    return {
      id: entry.param,
      label: entry.label,
      icon: tone === "good" ? undefined : <span className={styles.paramDot} data-tone={tone} role="img" aria-label={tone === "bad" ? "Dangerous now" : "Off now"} />,
    };
  });

  const data = log.data;
  const stale = data !== undefined && data.hours !== hours;

  return (
    <Panel title="History" lede="How each reading has moved over time. Tests and water changes are marked, because they explain most of the jumps.">
      <div className={styles.historyBody}>
        {/* One row of filters above everything they scope: the chart and the log. */}
        <div className={styles.historyControls}>
          <Tabs className={styles.paramTabs} label="Parameter" options={paramOptions} value={range.param} onChange={setParam} />
          <Select className={styles.paramSelect} aria-label="Parameter" value={range.param} onChange={(event) => setParam(event.target.value as Param)}>
            {ranges.map((entry) => (
              <option key={entry.param} value={entry.param}>
                {entry.label}
              </option>
            ))}
          </Select>
          <Tabs label="Period" options={periodOptions} value={periodId} onChange={setPeriodId} />
        </div>

        {log.error && <InlineError message={data ? `The water log could not be refreshed. ${log.error}` : log.error} onRetry={log.reload} />}

        {!data && !log.error && (
          <div className={styles.historyLoading} role="status" aria-label="Loading the water log">
            <Skeleton height={300} />
            <Skeleton height={140} />
          </div>
        )}

        {data && data.readings.length === 0 && (
          <div className={styles.historyEmpty}>
            <EmptyState
              align="start"
              icon={<FlaskConical size={20} aria-hidden="true" />}
              title={`No readings in ${period.phrase}`}
              action={
                <Button icon={<FlaskConical size={16} aria-hidden="true" />} busy={testing} disabled={anyBusy} onClick={() => void act("water:test", () => testWater())}>
                  Test water
                </Button>
              }
            >
              The tank logs a reading by itself every few hours, and each test or water change adds one. Test the water to record the first.
            </EmptyState>
          </div>
        )}

        {data && data.readings.length > 0 && (
          <>
            <ReadingChart readings={data.readings} range={range} periodLabel={period.phrase} stale={stale} />
            <WaterLog readings={data.readings} ranges={ranges} activeParam={range.param} periodLabel={stale ? periodById(String(data.hours) as PeriodId).phrase : period.phrase} />
          </>
        )}
      </div>
    </Panel>
  );
}
