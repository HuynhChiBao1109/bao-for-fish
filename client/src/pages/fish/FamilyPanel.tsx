import { Link } from "react-router-dom";

import type { Fish } from "../../api/types";
import { FishRow } from "../../fish/FishTile";
import { ConditionTag } from "../../fish/tags";
import { useSnapshot } from "../../state/store";
import { Panel } from "../../ui";
import styles from "./profile.module.css";

/** Parents and offspring. Relatives the keeper still owns link to their own profiles. */
export default function FamilyPanel({ fish }: { fish: Fish }) {
  const { fish: allFish, eggs } = useSnapshot();
  const offspring = allFish.filter((item) => item.mother_id === fish.id || item.father_id === fish.id);
  const incubating = eggs.filter((egg) => egg.mother_id === fish.id || egg.father_id === fish.id).length;
  const wild = fish.generation === 0 && fish.mother_id === null && fish.father_id === null;

  return (
    <Panel title="Family" lede={wild ? `${fish.name} is wild-born, so it has no recorded parents.` : `Generation ${fish.generation}.`}>
      {!wild && (
        <dl className={styles.parents}>
          <Parent role="Mother" id={fish.mother_id} all={allFish} />
          <Parent role="Father" id={fish.father_id} all={allFish} />
        </dl>
      )}

      <div className={styles.offspring} data-first={wild}>
        <h3>Offspring</h3>
        {offspring.length === 0 ? (
          <p className={styles.quiet}>{incubating > 0 ? "None hatched yet." : `None of ${fish.name}'s offspring are in your care.`}</p>
        ) : (
          <ul className={styles.rows}>
            {offspring.map((child) => (
              <li key={child.id}>
                <FishRow fish={child} to={`/fish/${child.id}`} aside={<ConditionTag condition={child.condition} />} />
              </li>
            ))}
          </ul>
        )}
        {incubating > 0 && (
          <p className={styles.quiet}>
            {incubating === 1 ? "1 egg is" : `${incubating} eggs are`} incubating. <Link to="/hatchery">Open the hatchery</Link>
          </p>
        )}
      </div>
    </Panel>
  );
}

function Parent({ role, id, all }: { role: string; id: number | null; all: Fish[] }) {
  const parent = id === null ? undefined : all.find((item) => item.id === id);
  return (
    <div>
      <dt>{role}</dt>
      <dd>{parent ? <FishRow fish={parent} to={`/fish/${parent.id}`} /> : <span className={styles.quiet}>{id === null ? "Not recorded" : "No longer in your care"}</span>}</dd>
    </div>
  );
}
