import { Fragment } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Egg, Fish } from "../../api/types";
import EggSprite from "../../fish/EggSprite";
import { RarityTag } from "../../fish/tags";
import { Button, Meter, Tag } from "../../ui";
import { formatCountdown } from "./hatchery";
import styles from "./hatchery.module.css";

type EggCardProps = {
  egg: Egg;
  /** Live values worked out by the incubator's clock. */
  secondsLeft: number;
  progress: number;
  /** Parents the keeper still owns. */
  mother?: Fish;
  father?: Fish;
  /** The page's main action: only the first ready egg gets the foam button. */
  primary: boolean;
  disabled: boolean;
  onHatch: () => void;
};

/** One egg in the incubator: what it is, where it came from and how long it needs. */
export default function EggCard({ egg, secondsLeft, progress, mother, father, primary, disabled, onHatch }: EggCardProps) {
  const ready = egg.ready || secondsLeft <= 0;
  const mystery = egg.rarity === null && egg.source === "shop";
  const title = mystery ? "Mystery egg" : `${egg.species_name} egg`;

  return (
    <article className={styles.egg}>
      <div className={styles.eggWater}>
        <EggSprite rarity={egg.rarity} progress={progress} ready={ready} size={68} />
      </div>
      <div className={styles.eggBody}>
        <div className={styles.eggHead}>
          <h3>{title}</h3>
          {egg.rarity ? <RarityTag rarity={egg.rarity} /> : <Tag title="The rarity shows when the egg hatches">Rarity hidden</Tag>}
        </div>
        <p className={styles.eggSource}>{source(egg, mother, father)}</p>
        <Meter
          value={progress}
          tone={ready ? "good" : "info"}
          label={
            ready ? (
              <span className={styles.eggReady}>Ready to hatch</span>
            ) : (
              <>
                Hatches in <span className={`${styles.eggTime} num`}>{formatCountdown(secondsLeft)}</span>
              </>
            )
          }
          valueText={`${Math.floor(progress)}%`}
        />
        {ready && (
          <div className={styles.eggAction}>
            <Button variant={primary ? "primary" : "secondary"} size="sm" disabled={disabled} onClick={onHatch}>
              Hatch
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function source(egg: Egg, mother: Fish | undefined, father: Fish | undefined): ReactNode {
  if (egg.source === "shop") return "Bought in supplies";
  if (egg.source === "gift") return "A gift";
  const parents = [mother, father].filter((parent): parent is Fish => Boolean(parent));
  if (parents.length === 0) return "Laid in your hatchery";
  return (
    <>
      Laid by{" "}
      {parents.map((parent, index) => (
        <Fragment key={parent.id}>
          {index > 0 && " and "}
          <Link to={`/fish/${parent.id}`}>{parent.name}</Link>
        </Fragment>
      ))}
      {parents.length === 1 && " and a fish no longer in your care"}
    </>
  );
}
