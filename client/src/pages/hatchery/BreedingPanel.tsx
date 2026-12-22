import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, X } from "lucide-react";

import type { Fish } from "../../api/types";
import FishPickerDialog from "../../fish/FishPickerDialog";
import { FishRow, FishTile } from "../../fish/FishTile";
import { sexLabel } from "../../fish/labels";
import { formatDuration } from "../../lib/format";
import { useCatalog, useFishList } from "../../state/store";
import { useNow } from "../../state/useResource";
import { Button, EmptyState, Panel, Pearls } from "../../ui";
import LinkButton from "../fish/LinkButton";
import { isBreedingAdult, pairBlocker, pickerOrder } from "./hatchery";
import PairPreview from "./PairPreview";
import { useMediaQuery } from "./useMediaQuery";
import styles from "./hatchery.module.css";

type Slot = "a" | "b";

/** Choose two parents, see what the server says about the pair, then pair them. */
export default function BreedingPanel({ primary }: { primary: boolean }) {
  const fish = useFishList();
  const { rules } = useCatalog();
  const [params] = useSearchParams();
  // A fish profile can send its fish here as the first parent: /hatchery?parent=12
  const [chosen, setChosen] = useState<Record<Slot, number | null>>(() => {
    const parent = Number(params.get("parent"));
    return { a: Number.isInteger(parent) && parent > 0 ? parent : null, b: null };
  });
  const [picking, setPicking] = useState<Slot | null>(null);

  // Slots hold ids; the fish come from the latest snapshot, so a sold fish simply empties its slot.
  const parents: Record<Slot, Fish | undefined> = {
    a: fish.find((item) => item.id === chosen.a && !pairBlocker(item, undefined)),
    b: fish.find((item) => item.id === chosen.b && !pairBlocker(item, undefined)),
  };
  const adults = fish.filter(isBreedingAdult);
  const sexes = new Set(adults.map((item) => item.sex));
  const other = picking ? parents[picking === "a" ? "b" : "a"] : undefined;

  return (
    <section className={styles.breeding} aria-labelledby="breeding-title">
      <header className={styles.sectionHead}>
        <h2 id="breeding-title">Breeding</h2>
        <p>
          Pairing costs <Pearls amount={rules.breeding_fee_pearls} />, and each parent then rests for <span className="num">{rules.breeding_cooldown_hours}</span> {rules.breeding_cooldown_hours === 1 ? "hour" : "hours"} before it can breed again.
        </p>
      </header>

      {adults.length < 2 ? (
        <Panel tone="sunken">
          <EmptyState
            title="You need two adult fish to breed"
            align="start"
            action={
              <div className={styles.actions}>
                <LinkButton to="/market">Adopt an adult on the market</LinkButton>
                <LinkButton to="/supplies">Buy an egg in supplies</LinkButton>
              </div>
            }
          >
            {adultsSentence(adults.length, fish.filter((item) => item.stage !== "adult" && item.location !== "market").length)} A pair is one adult male and one adult female.
          </EmptyState>
        </Panel>
      ) : (
        <div className={styles.bench}>
          <div className={styles.pair}>
            <ParentSlot label="first" fish={parents.a} onPick={() => setPicking("a")} onClear={() => setChosen((current) => ({ ...current, a: null }))} />
            <X className={styles.join} size={18} aria-hidden="true" />
            <ParentSlot label="second" fish={parents.b} onPick={() => setPicking("b")} onClear={() => setChosen((current) => ({ ...current, b: null }))} />
          </div>

          <div className={styles.outcome}>
            {parents.a && parents.b ? (
              <PairPreview key={`${parents.a.id}-${parents.b.id}`} a={parents.a} b={parents.b} primary={primary} onPaired={() => setChosen({ a: null, b: null })} />
            ) : sexes.size < 2 ? (
              <p className={styles.hint}>
                All your adult fish are {sexLabel[adults[0].sex].toLowerCase()}. A pair needs one male and one female, so adopt a {adults[0].sex === "male" ? "female" : "male"} on the market or raise one from an egg.
              </p>
            ) : (
              <p className={styles.hint}>Choose an adult male and an adult female. You will see whether they can breed, what it costs and what could hatch before anything is spent.</p>
            )}
          </div>
        </div>
      )}

      <FishPickerDialog
        open={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === "b" ? "Choose the second parent" : "Choose the first parent"}
        lede={other ? `Pairing with ${other.name}, ${sexLabel[other.sex].toLowerCase()}.` : "Adult fish that are healthy and not on the market can breed."}
        fish={pickerOrder(fish, other)}
        selectedId={picking ? chosen[picking] : null}
        disabledReason={(item) => pairBlocker(item, other)}
        onPick={(item) => {
          if (picking) setChosen((current) => ({ ...current, [picking]: item.id }));
          setPicking(null);
        }}
        emptyText="You have no fish yet."
      />
    </section>
  );
}

function ParentSlot({ label, fish, onPick, onClear }: { label: "first" | "second"; fish: Fish | undefined; onPick: () => void; onClear: () => void }) {
  const now = useNow(30_000);
  // Two tiles side by side need room; on a phone each parent becomes one row.
  const compact = useMediaQuery("(max-width: 560px)");

  if (!fish) {
    return (
      <button type="button" className={styles.slotEmpty} data-compact={compact} onClick={onPick}>
        {/* An unlit plate: the water lights up once a fish is chosen. */}
        <span className={styles.slotWell}>
          <Plus size={compact ? 18 : 22} aria-hidden="true" />
        </span>
        <span className={styles.slotLabel}>
          <b>Choose the {label} parent</b>
          <span>An adult that is healthy and not for sale</span>
        </span>
      </button>
    );
  }

  const restingFor = fish.breed_ready_at ? (Date.parse(fish.breed_ready_at) - now) / 1000 : 0;
  const resting = restingFor > 0 ? `Resting for ${formatDuration(restingFor)}` : undefined;
  return (
    <div className={styles.slot} data-compact={compact}>
      {compact ? <FishRow fish={fish} reason={resting} /> : <FishTile fish={fish} hideCondition reason={resting} />}
      <div className={styles.slotActions}>
        <Button size="sm" onClick={onPick} aria-label={`Change the ${label} parent`}>
          Change
        </Button>
        <Button variant="quiet" size="sm" onClick={onClear} aria-label={`Remove ${fish.name}`}>
          Remove
        </Button>
      </div>
    </div>
  );
}

function adultsSentence(adults: number, growing: number): string {
  const have = adults === 0 ? "None of your fish is an adult yet." : "You have 1 adult fish.";
  if (growing === 0) return have;
  return `${have} ${growing === 1 ? "1 more is" : `${growing} more are`} still growing.`;
}
