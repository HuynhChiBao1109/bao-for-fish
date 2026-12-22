import type { Fish } from "../../api/types";
import { FishRow } from "../../fish/FishTile";
import { ConditionTag } from "../../fish/tags";
import { Panel } from "../../ui";
import styles from "./tank.module.css";

type QuarantinePanelProps = {
  fish: Fish[];
  capacity: number;
  selectedId: number | null;
  onSelect: (fishId: number) => void;
};

/** The hospital tank. Selecting a fish here loads it into the care console. */
export default function QuarantinePanel({ fish, capacity, selectedId, onSelect }: QuarantinePanelProps) {
  if (fish.length === 0) {
    return (
      <section className={styles.quiet} aria-label="Quarantine">
        The quarantine tank is empty. Move a sick fish there so it cannot infect the others; it holds {capacity}.
      </section>
    );
  }

  return (
    <Panel
      title="Quarantine"
      aside={
        <span className={`${styles.count} num`}>
          {fish.length} / {capacity}
        </span>
      }
      flush
    >
      <ul className={styles.rows}>
        {fish.map((entry) => (
          <li key={entry.id}>
            <FishRow fish={entry} selected={entry.id === selectedId} onClick={() => onSelect(entry.id)} aside={<ConditionTag condition={entry.condition} />} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}
