import { useState } from "react";
import { Droplets, FlaskConical, Wrench } from "lucide-react";

import { changeWater, cleanFilter, testWater } from "../../api/client";
import type { Tank } from "../../api/types";
import { timeAgo } from "../../lib/format";
import { useAct, useBusy } from "../../state/store";
import { useNow } from "../../state/useResource";
import { Button, Meter, Panel } from "../../ui";
import type { Focus } from "./advice";
import ChangeWaterDialog from "./ChangeWaterDialog";
import styles from "./water.module.css";

type CarePanelProps = {
  tank: Tank;
  /** Decides which of the three buttons is the main action right now. */
  focus: Focus;
};

/** The three things a keeper does to the water: test it, change it, clean the filter. */
export default function CarePanel({ tank, focus }: CarePanelProps) {
  const act = useAct();
  const anyBusy = useBusy();
  const testing = useBusy("water:test");
  const changing = useBusy("water:change");
  const cleaning = useBusy("water:clean");
  const now = new Date(useNow(30_000));
  const [dialogOpen, setDialogOpen] = useState(false);

  const { water, equipment } = tank;
  const wantsChange = focus.action === "change25" || focus.action === "change50";
  const wantsClean = focus.action === "clean";
  const main = wantsChange ? "change" : wantsClean ? "clean" : "test";

  return (
    <Panel title="Water care" className={styles.areaCare}>
      <ul className={styles.care}>
        <li className={styles.careRow}>
          <div className={styles.careText}>
            <p>{water.last_test_at ? `Last tested ${timeAgo(water.last_test_at, now)}.` : "Not tested yet."}</p>
            <p>Adds a reading to the water log.</p>
          </div>
          <Button
            className={styles.careButton}
            variant={main === "test" ? "primary" : "secondary"}
            icon={<FlaskConical size={16} aria-hidden="true" />}
            busy={testing}
            disabled={anyBusy}
            onClick={() => void act("water:test", () => testWater())}
          >
            Test water
          </Button>
        </li>

        <li className={styles.careRow}>
          <div className={styles.careText}>
            <p>{water.last_change_at ? `Last changed ${timeAgo(water.last_change_at, now)}.` : "Not changed yet."}</p>
            <p>Dilutes waste and clears the water.</p>
          </div>
          <Button
            className={styles.careButton}
            variant={main === "change" ? "primary" : "secondary"}
            icon={<Droplets size={16} aria-hidden="true" />}
            busy={changing}
            disabled={anyBusy}
            onClick={() => setDialogOpen(true)}
          >
            Change water
          </Button>
        </li>

        <li className={styles.careRow}>
          <div className={styles.careText}>
            <Meter value={equipment.filter_condition} label="Filter condition" />
            <p>A clogged filter stops converting waste.</p>
          </div>
          <Button
            className={styles.careButton}
            variant={main === "clean" ? "primary" : "secondary"}
            icon={<Wrench size={16} aria-hidden="true" />}
            busy={cleaning}
            disabled={anyBusy}
            onClick={() => void act("water:clean", () => cleanFilter())}
          >
            Clean filter
          </Button>
        </li>
      </ul>

      {dialogOpen && (
        <ChangeWaterDialog
          suggested={focus.action === "change50" ? 50 : 25}
          onClose={() => setDialogOpen(false)}
          onConfirm={(percent) => {
            // Close first: result and error toasts must not sit behind the dialog backdrop.
            setDialogOpen(false);
            void act("water:change", () => changeWater(percent));
          }}
        />
      )}
    </Panel>
  );
}
