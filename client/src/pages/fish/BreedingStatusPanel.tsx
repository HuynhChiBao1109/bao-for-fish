import { Link } from "react-router-dom";

import type { Fish } from "../../api/types";
import { diseaseLabel, stageLabel } from "../../fish/labels";
import { formatDuration } from "../../lib/format";
import { useNow } from "../../state/useResource";
import { Panel, Tag } from "../../ui";
import LinkButton from "./LinkButton";
import { breedingState } from "./profile";
import styles from "./profile.module.css";

/** Can this fish be paired right now, and if not, what is it waiting for? */
export default function BreedingStatusPanel({ fish }: { fish: Fish }) {
  const now = useNow(1000);
  const state = breedingState(fish, now);
  const mate = fish.sex === "male" ? "female" : "male";

  let tag = <Tag tone="good">Ready to breed</Tag>;
  let sentence = `${fish.name} can be paired with an adult ${mate} in the hatchery.`;
  if (state.kind === "growing") {
    tag = <Tag>Not yet adult</Tag>;
    sentence = `${fish.name} is still a ${stageLabel[fish.stage].toLowerCase()}. Fish can breed once they are adult.`;
  } else if (state.kind === "listed") {
    tag = <Tag tone="warn">On the market</Tag>;
    sentence = `${fish.name} cannot breed while it is listed for sale.`;
  } else if (state.kind === "sick") {
    tag = <Tag tone="bad">Unwell</Tag>;
    sentence = `${fish.name} has to recover from ${fish.disease ? diseaseLabel[fish.disease].toLowerCase() : "its illness"} before it can breed.`;
  } else if (state.kind === "resting") {
    tag = <Tag tone="warn">Resting</Tag>;
    sentence = `${fish.name} is resting after its last pairing.`;
  }

  return (
    <Panel title="Breeding" aside={tag}>
      <p>{sentence}</p>
      {state.kind === "resting" && (
        <p className={styles.countdown}>
          Ready again in <b className="num">{formatDuration(state.secondsLeft)}</b>
        </p>
      )}
      <div className={styles.panelAction}>
        {state.kind === "ready" ? <LinkButton to={`/hatchery?parent=${fish.id}`}>Choose a mate</LinkButton> : <Link to="/hatchery">Open the hatchery</Link>}
      </div>
    </Panel>
  );
}
