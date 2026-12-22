import { useId, useState } from "react";
import type { Ref } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Hand, Pill, Utensils } from "lucide-react";

import type { Disease, Fish, InventoryEntry } from "../../api/types";
import FishPlate from "../../fish/FishPlate";
import { conditionSentence, diseaseLabel, stageLabel } from "../../fish/labels";
import { ConditionTag, SexMark } from "../../fish/tags";
import { useCare } from "../../fish/useCare";
import { useCatalog, useSnapshot } from "../../state/store";
import { Button, Meter, Tag } from "../../ui";
import { doses, foodGives, portions } from "./tankLogic";
import styles from "./tank.module.css";

type CareConsoleProps = {
  fish: Fish | undefined;
  /** Room left in each tank decides whether a fish can be moved. */
  tankHasRoom: boolean;
  quarantineHasRoom: boolean;
  /** Called after a successful feeding or play session so the stage can act it out. */
  onFed: (fishId: number) => void;
  onPlayed: (fishId: number) => void;
  ref?: Ref<HTMLElement>;
};

/** Everything the keeper can do for the selected fish. */
export default function CareConsole({ fish, tankHasRoom, quarantineHasRoom, onFed, onPlayed, ref }: CareConsoleProps) {
  const care = useCare(fish);
  const catalog = useCatalog();
  const inventory = useSnapshot().inventory;
  const [foodCode, setFoodCode] = useState<string | null>(null);
  const headingId = useId();
  const foodGroup = useId();

  if (!fish) {
    return (
      <section ref={ref} className={styles.console} tabIndex={-1} aria-labelledby={headingId}>
        <h2 id={headingId}>No fish selected</h2>
        <p className={styles.sentence}>Once a fish lives in your tank you can feed it, play with it and treat it from here.</p>
      </section>
    );
  }

  const food = care.foods.find((entry) => entry.item.code === foodCode) ?? care.foods[0];
  const disease = fish.disease ? catalog.diseases.find((entry) => entry.code === fish.disease) : undefined;
  const inQuarantine = fish.location === "quarantine";

  const feed = async () => {
    if (!food) return;
    if (await care.feed(food.item.code)) onFed(fish.id);
  };
  const play = async () => {
    if (await care.play()) onPlayed(fish.id);
  };

  return (
    <section ref={ref} className={styles.console} tabIndex={-1} aria-labelledby={headingId}>
      <header className={styles.consoleHead}>
        <FishPlate fish={fish} size="sm" />
        <div className={styles.identity}>
          <h2 id={headingId}>
            <span>{fish.name}</span>
            <SexMark sex={fish.sex} size={16} />
          </h2>
          <p>
            {fish.species_name}, {stageLabel[fish.stage].toLowerCase()}, level {fish.level}
          </p>
        </div>
      </header>

      <div className={styles.state}>
        <div className={styles.stateTags}>
          <ConditionTag condition={fish.condition} />
          {inQuarantine && <Tag tone="info">In quarantine</Tag>}
        </div>
        <p className={styles.sentence}>{conditionSentence(fish)}</p>
      </div>

      <div className={styles.meters}>
        <Meter value={fish.fullness} label="Fullness" />
        <Meter value={fish.happiness} label="Happiness" />
        <Meter value={fish.health} label="Health" />
        <Meter value={fish.bond} label="Bond" tone="info" />
      </div>

      {fish.disease && (
        <DiseaseBlock
          fish={fish}
          disease={disease}
          cure={care.cure}
          medicineName={inventory.find((entry) => entry.item.code === disease?.medicine_code)?.item.name}
          canQuarantine={!inQuarantine}
          quarantineHasRoom={quarantineHasRoom}
          pending={care.pending}
          locked={care.locked}
          onTreat={(code) => void care.treat(code)}
          onQuarantine={() => void care.move("quarantine")}
        />
      )}

      <div className={styles.feed}>
        {care.foods.length === 0 ? (
          <p className={styles.note}>
            You are out of food. <Link to="/supplies">Buy food in supplies</Link> to feed {fish.name}.
          </p>
        ) : (
          <fieldset className={styles.foods}>
            <legend className="visually-hidden">Food for {fish.name}</legend>
            {care.foods.map((entry) => (
              <label key={entry.item.code} className={styles.food} data-selected={entry.item.code === food?.item.code}>
                <input type="radio" name={foodGroup} checked={entry.item.code === food?.item.code} onChange={() => setFoodCode(entry.item.code)} />
                <span className={styles.foodText}>
                  <b>{entry.item.name}</b>
                  <span>{foodGives(entry.item)}</span>
                </span>
                <span className={`${styles.foodLeft} num`}>{portions(entry.quantity)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {fish.fullness >= 95 && care.foods.length > 0 && <p className={styles.note}>{fish.name} is full. Leftover food fouls the water.</p>}

        <div className={styles.actions}>
          {food && (
            <Button className={styles.grow} icon={<Utensils size={16} aria-hidden="true" />} busy={care.pending === "feed"} disabled={care.locked} onClick={() => void feed()}>
              Feed {food.item.name}
            </Button>
          )}
          <Button className={food ? undefined : styles.grow} icon={<Hand size={16} aria-hidden="true" />} busy={care.pending === "play"} disabled={care.locked} onClick={() => void play()}>
            Play
          </Button>
        </div>
      </div>

      <footer className={styles.consoleFoot}>
        {inQuarantine && (
          <div className={styles.returnRow}>
            <Button busy={care.pending === "move"} disabled={care.locked || !tankHasRoom} onClick={() => void care.move("tank")}>
              Return to tank
            </Button>
            <span className={styles.note}>
              {!tankHasRoom ? "The display tank is full." : fish.disease ? `${fish.name} is still ill. Treat first so nothing spreads.` : `${fish.name} can go back to the others.`}
            </span>
          </div>
        )}
        <Link to={`/fish/${fish.id}`} className={styles.profileLink}>
          Open profile
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </footer>
    </section>
  );
}

type DiseaseBlockProps = {
  fish: Fish;
  disease: Disease | undefined;
  cure: InventoryEntry | undefined;
  /** Name of the medicine if the keeper has ever owned it. */
  medicineName: string | undefined;
  canQuarantine: boolean;
  quarantineHasRoom: boolean;
  pending: string | null;
  locked: boolean;
  onTreat: (medicineCode: string) => void;
  onQuarantine: () => void;
};

function DiseaseBlock({ fish, disease, cure, medicineName, canQuarantine, quarantineHasRoom, pending, locked, onTreat, onQuarantine }: DiseaseBlockProps) {
  const name = disease?.name ?? (fish.disease ? diseaseLabel[fish.disease] : "Illness");
  return (
    <div className={styles.disease} role="group" aria-label={`Illness: ${name}`}>
      <h3>
        <Pill size={15} aria-hidden="true" />
        {name}
      </h3>
      {disease && (
        <>
          <p>{disease.symptoms}</p>
          <p>{disease.treatment}</p>
        </>
      )}

      {cure ? (
        <div className={styles.diseaseRow}>
          <Button busy={pending === "treat"} disabled={locked} onClick={() => onTreat(cure.item.code)}>
            Treat with {cure.item.name}
          </Button>
          <span className={`${styles.note} num`}>{doses(cure.quantity)}</span>
        </div>
      ) : (
        <p className={styles.note}>
          You have no {medicineName ?? `medicine for ${name.toLowerCase()}`}. <Link to="/supplies">Buy {medicineName ?? "it"} in supplies</Link>.
        </p>
      )}

      {canQuarantine && (
        <div className={styles.diseaseRow} data-stack="true">
          <Button busy={pending === "move"} disabled={locked || !quarantineHasRoom} onClick={onQuarantine}>
            Move to quarantine
          </Button>
          <span className={styles.note}>
            {!quarantineHasRoom ? "The quarantine tank is full." : disease?.contagious ? `${name} is contagious and spreads in the display tank.` : "A quiet tank of its own helps a sick fish recover."}
          </span>
        </div>
      )}
    </div>
  );
}
