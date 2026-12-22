import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Hand, Pill, Utensils } from "lucide-react";

import type { Fish } from "../../api/types";
import { conditionSentence, diseaseLabel, locationLabel, stageLabel } from "../../fish/labels";
import { ConditionTag } from "../../fish/tags";
import type { Care } from "../../fish/useCare";
import { timeAgo } from "../../lib/format";
import { useCatalog, useSnapshot } from "../../state/store";
import { useNow } from "../../state/useResource";
import { Button, Meter, Panel, Select, Tag } from "../../ui";
import LinkButton from "./LinkButton";
import { nextStage } from "./profile";
import styles from "./profile.module.css";

/** How the fish is doing, and the four things a keeper can do about it. */
export default function ConditionPanel({ fish, care }: { fish: Fish; care: Care }) {
  const { fish: allFish, tank, inventory } = useSnapshot();
  const { diseases, rules } = useCatalog();
  const now = new Date(useNow(30_000));
  const [foodCode, setFoodCode] = useState("");

  const food = care.foods.find((entry) => entry.item.code === foodCode) ?? care.foods[0];
  const disease = fish.disease ? diseases.find((entry) => entry.code === fish.disease) : undefined;
  const growingInto = nextStage(fish.stage);
  const listed = !care.available;
  const off = listed || care.locked;

  // One main action at a time: cure first, then a meal when the fish wants one.
  const main: "treat" | "feed" | null = fish.disease && care.cure ? "treat" : food && (fish.condition === "hungry" || fish.fullness < 60) ? "feed" : null;

  const quarantined = allFish.filter((item) => item.location === "quarantine").length;
  const destination = fish.location === "quarantine" ? "tank" : "quarantine";
  const destinationFull = destination === "tank" ? tank.population >= tank.capacity : quarantined >= rules.quarantine_capacity;
  const moveHint =
    destination === "quarantine"
      ? destinationFull
        ? `Quarantine is full: ${quarantined} of ${rules.quarantine_capacity} places are taken.`
        : `In the display tank. Quarantine has ${rules.quarantine_capacity - quarantined} of ${rules.quarantine_capacity} places free.`
      : destinationFull
        ? `The display tank is full: ${tank.population} of ${tank.capacity} fish.`
        : `In quarantine. The display tank holds ${tank.population} of ${tank.capacity} fish.`;

  const medicineName = disease ? inventory.find((entry) => entry.item.code === disease.medicine_code)?.item.name : undefined;

  return (
    <Panel title="Condition" lede={conditionSentence(fish)} aside={<ConditionTag condition={fish.condition} />}>
      {fish.disease && (
        <section className={styles.disease} aria-label={`${diseaseLabel[fish.disease]} details`}>
          <div className={styles.diseaseHead}>
            <h3>{disease?.name ?? diseaseLabel[fish.disease]}</h3>
            {disease?.contagious && <Tag tone="warn">Contagious</Tag>}
            {fish.disease_since && <span className={styles.diseaseSince}>First seen {timeAgo(fish.disease_since, now)}</span>}
          </div>
          {disease && (
            <dl className={styles.diseaseFacts}>
              <div>
                <dt>Symptoms</dt>
                <dd>{disease.symptoms}</dd>
              </div>
              <div>
                <dt>Cause</dt>
                <dd>{disease.cause}</dd>
              </div>
              <div>
                <dt>Treatment</dt>
                <dd>{disease.treatment}</dd>
              </div>
            </dl>
          )}
          <div className={styles.diseaseAction}>
            {care.cure ? (
              <>
                <Button
                  variant={main === "treat" ? "primary" : "secondary"}
                  icon={<Pill size={16} aria-hidden="true" />}
                  busy={care.pending === "treat"}
                  disabled={off}
                  onClick={() => care.cure && void care.treat(care.cure.item.code)}
                >
                  Treat with {care.cure.item.name}
                </Button>
                <span className={styles.stock}>
                  <span className="num">{care.cure.quantity}</span> {care.cure.quantity === 1 ? "dose" : "doses"} in stock
                </span>
              </>
            ) : (
              <>
                <LinkButton to="/supplies" icon={<Pill size={16} aria-hidden="true" />}>
                  Buy medicine
                </LinkButton>
                <span className={styles.stock}>You have no {medicineName ?? "medicine for this"} in stock.</span>
              </>
            )}
          </div>
          {disease?.contagious && fish.location === "tank" && (
            <p className={styles.diseaseNote}>
              {disease.name} spreads through the display tank. Move {fish.name} to quarantine until it recovers.
            </p>
          )}
        </section>
      )}

      <div className={styles.meters}>
        <Meter value={fish.fullness} label="Fullness" />
        <Meter value={fish.happiness} label="Happiness" />
        <Meter value={fish.health} label="Health" />
        <Meter value={fish.bond} label="Bond" />
        {growingInto && <Meter className={styles.meterWide} value={fish.growth} tone="info" label={`Growth toward ${stageLabel[growingInto].toLowerCase()}`} valueText={`${Math.floor(fish.growth)}%`} />}
      </div>

      <section className={styles.care} aria-label="Care">
        {listed && (
          <p className={styles.careBlocked}>
            {fish.name} is listed on the market, so it cannot be fed, played with, treated or moved. <Link to="/market">Take it off the market</Link> to care for it again.
          </p>
        )}

        <CareRow
          title="Feed"
          hint={`${fish.last_fed_at ? `Last fed ${timeAgo(fish.last_fed_at, now)}.` : "Not fed yet."} ${food ? foodEffect(food.item) : "You have no food in stock."}`}
        >
          {food ? (
            <>
              <Select className={styles.foodSelect} aria-label="Food" value={food.item.code} disabled={off} onChange={(event) => setFoodCode(event.target.value)}>
                {care.foods.map((entry) => (
                  <option key={entry.item.code} value={entry.item.code}>
                    {entry.item.name}, {entry.quantity} left
                  </option>
                ))}
              </Select>
              <Button variant={main === "feed" ? "primary" : "secondary"} icon={<Utensils size={16} aria-hidden="true" />} busy={care.pending === "feed"} disabled={off} onClick={() => void care.feed(food.item.code)}>
                Feed
              </Button>
            </>
          ) : (
            <LinkButton to="/supplies" icon={<Utensils size={16} aria-hidden="true" />}>
              Buy food
            </LinkButton>
          )}
        </CareRow>

        <CareRow title="Play" hint={`${fish.last_played_at ? `Last played ${timeAgo(fish.last_played_at, now)}.` : "Not played with yet."} Playing lifts happiness and builds your bond.`}>
          <Button icon={<Hand size={16} aria-hidden="true" />} busy={care.pending === "play"} disabled={off} onClick={() => void care.play()}>
            Play
          </Button>
        </CareRow>

        <CareRow title="Move" hint={listed ? `${locationLabel[fish.location]}.` : moveHint}>
          <Button icon={<ArrowLeftRight size={16} aria-hidden="true" />} busy={care.pending === "move"} disabled={off || destinationFull} onClick={() => void care.move(destination)}>
            {destination === "quarantine" ? "Move to quarantine" : "Move to display tank"}
          </Button>
        </CareRow>
      </section>
    </Panel>
  );
}

function CareRow({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className={styles.careRow}>
      <div className={styles.careText}>
        <h3>{title}</h3>
        <p>{hint}</p>
      </div>
      <div className={styles.careControls}>{children}</div>
    </div>
  );
}

/** "A portion of Flakes restores 25 fullness and adds 3 happiness." */
function foodEffect(item: { name: string; nutrition: number; happiness_bonus: number; health_bonus: number }): string {
  const extras = [item.happiness_bonus > 0 ? `${item.happiness_bonus} happiness` : "", item.health_bonus > 0 ? `${item.health_bonus} health` : ""].filter(Boolean);
  const bonus = extras.length ? ` and adds ${extras.join(" and ")}` : "";
  return `A portion of ${item.name} restores ${item.nutrition} fullness${bonus}.`;
}
