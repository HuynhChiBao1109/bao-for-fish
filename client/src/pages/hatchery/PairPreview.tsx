import { Heart } from "lucide-react";

import * as api from "../../api/client";
import type { Fish } from "../../api/types";
import { rarityColor, rarityLabel, rarityOrder } from "../../fish/labels";
import { formatDuration } from "../../lib/format";
import { useAct, useBusy, usePlayer } from "../../state/store";
import { useResource } from "../../state/useResource";
import { Button, InlineError, Loading, Pearls, Stat, Tag } from "../../ui";
import OddsList from "./OddsList";
import styles from "./hatchery.module.css";

type PairPreviewProps = {
  a: Fish;
  b: Fish;
  /** False while a ready egg holds the page's main action. */
  primary: boolean;
  onPaired: () => void;
};

/** What the server says about one pair: whether they can breed, the cost, and what could hatch. */
export default function PairPreview({ a, b, primary, onPaired }: PairPreviewProps) {
  const preview = useResource(() => api.previewBreeding(a.id, b.id), [a.id, b.id]);
  const act = useAct();
  const pairing = useBusy("breed");
  const locked = useBusy();
  const { pearls } = usePlayer();

  if (preview.loading) return <Loading label={`Checking ${a.name} and ${b.name}`} />;
  if (!preview.data) return <InlineError message={preview.error || "Could not check this pair."} onRetry={preview.reload} />;

  const { can_breed, reasons, fee_pearls, incubation_minutes, species_odds, rarity_odds } = preview.data;
  const species = [...species_odds].sort((x, y) => y.chance - x.chance).map((odd) => ({ key: odd.species_code, label: odd.species_name, chance: odd.chance }));
  const rarities = [...rarity_odds].sort((x, y) => rarityOrder[x.rarity] - rarityOrder[y.rarity]).map((odd) => ({ key: odd.rarity, label: rarityLabel[odd.rarity], chance: odd.chance, color: rarityColor[odd.rarity] }));
  const short = pearls < fee_pearls;

  const pair = async () => {
    const mutation = await act("breed", () => api.breedFish(a.id, b.id));
    if (mutation) onPaired();
  };

  return (
    <div className={styles.preview}>
      <div className={styles.verdict}>
        <Tag tone={can_breed ? "good" : "warn"} dot>
          {can_breed ? "Can breed" : "Cannot breed yet"}
        </Tag>
        <h3>
          {a.name} and {b.name}
        </h3>
      </div>

      {!can_breed && reasons.length > 0 && (
        <ul className={styles.reasons}>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      <div className={styles.terms}>
        <Stat size="sm" label="Pairing fee" value={<Pearls amount={fee_pearls} tone={short ? "short" : "default"} />} />
        <Stat size="sm" label="Incubation" value={formatDuration(incubation_minutes * 60)} />
        {short && (
          <p className={styles.short}>
            You have <Pearls amount={pearls} tone="muted" />, which is not enough for the fee.
          </p>
        )}
      </div>

      {(species.length > 0 || rarities.length > 0) && (
        <div className={styles.oddsGrid}>
          {species.length > 0 && <OddsList title="Species the egg could be" odds={species} />}
          {rarities.length > 0 && <OddsList title="Rarity of the fry" odds={rarities} />}
        </div>
      )}

      <div className={styles.actions}>
        <Button variant={primary ? "primary" : "secondary"} icon={<Heart size={16} aria-hidden="true" />} busy={pairing} disabled={!can_breed || locked} onClick={() => void pair()}>
          Pair fish
        </Button>
      </div>
    </div>
  );
}
