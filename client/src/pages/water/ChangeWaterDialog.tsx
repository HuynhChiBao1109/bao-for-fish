import { useState } from "react";

import { Button, Dialog, Tag } from "../../ui";
import styles from "./water.module.css";

type Percent = 25 | 50;

const OPTIONS: ReadonlyArray<{ percent: Percent; title: string; effect: string }> = [
  {
    percent: 25,
    title: "Change 25%",
    effect: "Removes a quarter of the ammonia, nitrite and nitrate and clears most of the cloudiness, without bothering the fish.",
  },
  {
    percent: 50,
    title: "Change 50%",
    effect: "Removes half of the waste and leaves the water almost clear; it works harder, but the big change stresses the fish a little.",
  },
];

type ChangeWaterDialogProps = {
  /** Which amount is selected when the dialog opens. */
  suggested: Percent;
  onClose: () => void;
  onConfirm: (percent: Percent) => void;
};

/** Mount this only while it is open, so the selection starts from `suggested` each time. */
export default function ChangeWaterDialog({ suggested, onClose, onConfirm }: ChangeWaterDialogProps) {
  const [percent, setPercent] = useState<Percent>(suggested);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Change water"
      lede="Fresh water dilutes what the filter cannot remove."
      width={500}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onConfirm(percent)}>
            Change {percent}% of the water
          </Button>
        </>
      }
    >
      <fieldset className={styles.choices}>
        <legend className="visually-hidden">How much water to change</legend>
        {OPTIONS.map((option) => (
          <label key={option.percent} className={styles.choice} data-selected={option.percent === percent}>
            <input type="radio" name="water-change-percent" value={option.percent} checked={option.percent === percent} onChange={() => setPercent(option.percent)} />
            <span className={styles.choiceText}>
              <strong>
                {option.title}
                {option.percent === suggested && suggested === 50 && <Tag tone="info">Suggested for these readings</Tag>}
              </strong>
              <span>{option.effect}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className={styles.choiceHint}>Fresh water comes in at room temperature, so a heated tank cools slightly until the heater catches up.</p>
    </Dialog>
  );
}
