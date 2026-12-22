import { useState } from "react";
import type { Ref } from "react";
import { Link } from "react-router-dom";
import { Droplets, FlaskConical, Waves } from "lucide-react";

import * as api from "../../api/client";
import type { Tank } from "../../api/types";
import { capitalize, timeAgo } from "../../lib/format";
import { useAct, useBusy } from "../../state/store";
import { useNow } from "../../state/useResource";
import { Button, Dialog, Meter, Panel } from "../../ui";
import styles from "./tank.module.css";

type TankCarePanelProps = {
  tank: Tank;
  className?: string;
  ref?: Ref<HTMLDivElement>;
};

const CHANGES: Array<{ percent: 25 | 50; title: string; detail: string }> = [
  { percent: 25, title: "25%, a routine change", detail: "Replaces a quarter of the water, taking a quarter of the ammonia, nitrite and nitrate with it. Fish stay calm." },
  { percent: 50, title: "50%, a deep change", detail: "Replaces half of the water. Use it when readings are dangerous: the sudden change stresses fish a little." },
];

/** The three jobs a keeper does standing at the tank. */
export default function TankCarePanel({ tank, className, ref }: TankCarePanelProps) {
  const act = useAct();
  const locked = useBusy();
  const testing = useBusy("test-water");
  const changing = useBusy("change-water");
  const cleaning = useBusy("clean-filter");
  const now = new Date(useNow(30_000));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [percent, setPercent] = useState<25 | 50>(25);
  const { water, equipment } = tank;

  const changeWater = async () => {
    const done = await act("change-water", () => api.changeWater(percent));
    if (done) setDialogOpen(false);
  };

  return (
    <Panel title="Tank care" className={className} aside={<Link to="/water">Open water lab</Link>}>
      <div ref={ref} className={styles.jobs} tabIndex={-1}>
        <div className={styles.job}>
          <dl className={styles.jobFact}>
            <dt>Last water test</dt>
            <dd>{capitalize(timeAgo(water.last_test_at, now))}</dd>
          </dl>
          <Button icon={<FlaskConical size={16} aria-hidden="true" />} busy={testing} disabled={locked} onClick={() => void act("test-water", () => api.testWater())}>
            Test water
          </Button>
        </div>

        <div className={styles.job}>
          <dl className={styles.jobFact}>
            <dt>Last water change</dt>
            <dd>{capitalize(timeAgo(water.last_change_at, now))}</dd>
          </dl>
          <Button icon={<Droplets size={16} aria-hidden="true" />} disabled={locked} onClick={() => setDialogOpen(true)}>
            Change water
          </Button>
        </div>

        <div className={styles.job}>
          <Meter className={styles.jobMeter} value={equipment.filter_condition} label="Filter condition" />
          <Button icon={<Waves size={16} aria-hidden="true" />} busy={cleaning} disabled={locked} onClick={() => void act("clean-filter", () => api.cleanFilter())}>
            Clean filter
          </Button>
        </div>
      </div>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Change water"
        lede="Fresh water dilutes the waste that builds up between changes."
        footer={
          <>
            <Button variant="quiet" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" busy={changing} disabled={locked} onClick={() => void changeWater()}>
              Change {percent}% of the water
            </Button>
          </>
        }
      >
        <fieldset className={styles.choices}>
          <legend className="visually-hidden">How much water to change</legend>
          {CHANGES.map((option) => (
            <label key={option.percent} className={styles.choice} data-selected={option.percent === percent}>
              <input type="radio" name="water-change" checked={option.percent === percent} onChange={() => setPercent(option.percent)} />
              <span className={styles.choiceText}>
                <b>{option.title}</b>
                <span>{option.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Dialog>
    </Panel>
  );
}
