import { useEffect, useRef } from "react";

import type { Fish } from "../../api/types";
import FishPlate from "../../fish/FishPlate";
import { conditionLabel, conditionTone } from "../../fish/labels";
import styles from "./tank.module.css";

type FishDockProps = {
  fish: Fish[];
  selectedId: number | null;
  onSelect: (fishId: number) => void;
};

/**
 * The tank's fish as a row of buttons. Swimming fish are hard to hit with a
 * keyboard or a screen reader, so every selection the stage offers is also
 * possible here.
 */
export default function FishDock({ fish, selectedId, onSelect }: FishDockProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // Keep the selected fish in view when the row is scrolled, without moving the page.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-pressed="true"]')?.parentElement;
    if (!list || !item) return;
    const frame = list.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (box.left < frame.left) list.scrollBy({ left: box.left - frame.left - 8, behavior: "smooth" });
    else if (box.right > frame.right) list.scrollBy({ left: box.right - frame.right + 8, behavior: "smooth" });
  }, [selectedId]);

  if (fish.length === 0) return null;

  return (
    <ul ref={listRef} className={styles.dock} aria-label="Fish in the tank">
      {fish.map((entry) => (
        <li key={entry.id}>
          <button type="button" className={styles.dockItem} aria-pressed={entry.id === selectedId} onClick={() => onSelect(entry.id)}>
            <FishPlate fish={entry} size="sm" />
            <span className={styles.dockLabel}>
              <i className={styles.dot} data-tone={conditionTone[entry.condition]} aria-hidden="true" />
              <span className={styles.dockName}>{entry.name}</span>
              <span className="visually-hidden">, {conditionLabel[entry.condition].toLowerCase()}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
