import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";

import FishPlate from "../../fish/FishPlate";
import { locationLabel } from "../../fish/labels";
import { useBusy, useCatalog, useGame, useSnapshot } from "../../state/store";
import { useNow } from "../../state/useResource";
import { EmptyState, IconButton, Panel } from "../../ui";
import LinkButton from "../fish/LinkButton";
import EggCard from "./EggCard";
import HatchDialog from "./HatchDialog";
import { eggProgress, eggSecondsLeft, isBreedingAdult } from "./hatchery";
import { useSnapshotArrival } from "./useSnapshotArrival";
import styles from "./hatchery.module.css";

/** Draw one pip per place only while the incubator is small enough to take in at a glance. */
const MAX_DRAWN_PLACES = 12;

/** Every egg the keeper is incubating, with a clock that keeps moving between snapshots. */
export default function Incubator() {
  const { eggs, fish, tank } = useSnapshot();
  const { rules } = useCatalog();
  const refresh = useGame((state) => state.refresh);
  const locked = useBusy();
  const arrivedAt = useSnapshotArrival();
  const now = useNow(1000);
  const [hatchingId, setHatchingId] = useState<number | null>(null);
  const [hatchedId, setHatchedId] = useState<number | null>(null);

  const clocked = eggs
    .map((egg) => {
      const secondsLeft = eggSecondsLeft(egg, arrivedAt, now);
      return { egg, secondsLeft, progress: eggProgress(egg, secondsLeft) };
    })
    .sort((a, b) => a.secondsLeft - b.secondsLeft || a.egg.id - b.egg.id);

  // An egg whose countdown ran out here but which the server has not marked ready yet:
  // ask the server once per egg, so "Ready" is confirmed rather than assumed.
  const due = clocked
    .filter((item) => !item.egg.ready && item.secondsLeft <= 0)
    .map((item) => item.egg.id)
    .join(",");
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!due || locked) return;
    const fresh = due.split(",").filter((id) => !asked.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) asked.current.add(id);
    void refresh();
  }, [due, locked, refresh]);

  const capacity = rules.hatchery_capacity;
  const canPair = fish.filter(isBreedingAdult).length >= 2;
  const tankFull = tank.population >= tank.capacity;
  const firstReady = clocked.find((item) => item.egg.ready || item.secondsLeft <= 0)?.egg.id;
  const hatching = eggs.find((egg) => egg.id === hatchingId);
  const hatched = fish.find((item) => item.id === hatchedId);

  return (
    <section aria-labelledby="incubator-title">
      <header className={styles.sectionHead}>
        <div className={styles.titleRow}>
          <h2 id="incubator-title">Incubator</h2>
          {capacity <= MAX_DRAWN_PLACES && (
            <span className={styles.places} aria-hidden="true">
              {Array.from({ length: capacity }, (_, index) => (
                <i key={index} data-used={index < eggs.length} />
              ))}
            </span>
          )}
        </div>
        <p>
          <span className="num">
            {eggs.length} of {capacity}
          </span>{" "}
          places in use. A fry is released into the display tank, which holds{" "}
          <span className="num">
            {tank.population} of {tank.capacity}
          </span>{" "}
          fish.
        </p>
      </header>

      {tankFull && eggs.length > 0 && (
        <p className={styles.caution} role="status">
          The display tank is full, so a fry has nowhere to go. Before you hatch, move one of <Link to="/fish">your fish</Link> to quarantine or list it for sale, or fit a larger tank from <Link to="/supplies">supplies</Link>.
        </p>
      )}

      {hatched && (
        <div className={styles.hatched} role="status">
          <FishPlate fish={hatched} size="sm" animated />
          <p>
            <b>{hatched.name} has hatched.</b> The {hatched.species_name} fry is now in {hatched.location === "tank" ? "the display tank" : locationLabel[hatched.location].toLowerCase()}.
          </p>
          <LinkButton to={`/fish/${hatched.id}`} size="sm">
            See {hatched.name}
          </LinkButton>
          <IconButton label="Dismiss" size="sm" onClick={() => setHatchedId(null)}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      )}

      {eggs.length === 0 ? (
        <Panel tone="sunken">
          <EmptyState
            title="No eggs are incubating"
            align="start"
            action={
              <div className={styles.actions}>
                <LinkButton to="/supplies">Buy an egg in supplies</LinkButton>
                {canPair && <a href="#breeding-title">Pair two fish below</a>}
              </div>
            }
          >
            There are two ways to get an egg. Pair an adult male and an adult female below and they lay one, or buy an egg in supplies. The incubator holds {capacity} at a time.
          </EmptyState>
        </Panel>
      ) : (
        <ul className={styles.eggGrid}>
          {clocked.map(({ egg, secondsLeft, progress }) => (
            <li key={egg.id}>
              <EggCard
                egg={egg}
                secondsLeft={secondsLeft}
                progress={progress}
                mother={fish.find((item) => item.id === egg.mother_id)}
                father={fish.find((item) => item.id === egg.father_id)}
                primary={egg.id === firstReady}
                disabled={locked}
                onHatch={() => setHatchingId(egg.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {hatching && (
        <HatchDialog
          egg={hatching}
          onClose={() => setHatchingId(null)}
          onHatched={(fishId) => {
            setHatchingId(null);
            setHatchedId(fishId);
          }}
        />
      )}
    </section>
  );
}
