import { useEffect } from "react";

import PageHeader from "../../shell/PageHeader";
import { useGame, useSnapshot } from "../../state/store";
import BreedingPanel from "./BreedingPanel";
import { hatcheryLede } from "./hatchery";
import Incubator from "./Incubator";
import styles from "./hatchery.module.css";

export default function HatcheryPage() {
  const { eggs } = useSnapshot();
  const refresh = useGame((state) => state.refresh);

  // Egg clocks count from the moment a snapshot arrives, so start from a fresh one.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // One main action in view: hatching a ready egg comes before pairing the next couple.
  const eggReady = eggs.some((egg) => egg.ready);

  return (
    <>
      <PageHeader title="Hatchery" lede={hatcheryLede(eggs)} />
      <div className={styles.page}>
        <Incubator />
        <BreedingPanel primary={!eggReady} />
      </div>
    </>
  );
}
