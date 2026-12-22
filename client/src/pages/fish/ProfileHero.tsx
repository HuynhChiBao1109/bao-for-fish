import { useState } from "react";
import { Mars, Pencil, Venus } from "lucide-react";

import type { Fish } from "../../api/types";
import FishPlate from "../../fish/FishPlate";
import { locationLabel, sexLabel } from "../../fish/labels";
import { ChainTag, RarityTag, StageTag } from "../../fish/tags";
import type { Care } from "../../fish/useCare";
import { capitalize, formatAge, formatDecimal, formatNumber } from "../../lib/format";
import { IconButton, Meter, Tag } from "../../ui";
import { levelProgress } from "./profile";
import RenameDialog from "./RenameDialog";
import styles from "./profile.module.css";

/** The lit plate beside the fish's identity: name, traits and the facts a keeper looks up. */
export default function ProfileHero({ fish, care }: { fish: Fish; care: Care }) {
  const [renaming, setRenaming] = useState(false);
  const xp = levelProgress(fish.xp);
  const SexIcon = fish.sex === "male" ? Mars : Venus;

  return (
    <header className={styles.hero}>
      <FishPlate fish={fish} size="lg" animated className={styles.heroPlate} />

      <div className={styles.identity}>
        <div className={styles.nameRow}>
          <h1>{fish.name}</h1>
          <IconButton label={`Rename ${fish.name}`} size="sm" disabled={care.locked} onClick={() => setRenaming(true)}>
            <Pencil size={15} aria-hidden="true" />
          </IconButton>
        </div>

        <div className={styles.tags}>
          <RarityTag rarity={fish.rarity} />
          <StageTag stage={fish.stage} />
          <Tag icon={<SexIcon size={12} aria-hidden="true" />}>{sexLabel[fish.sex]}</Tag>
          <ChainTag status={fish.chain.status} />
        </div>

        <dl className={styles.facts}>
          <div>
            <dt>Species</dt>
            <dd>{fish.species_name}</dd>
          </div>
          <div>
            <dt>Lives in</dt>
            <dd>{locationLabel[fish.location]}</dd>
          </div>
          <div>
            <dt>Age</dt>
            <dd>{capitalize(formatAge(fish.age_days))}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd className="num">{formatDecimal(fish.size_cm)} cm</dd>
          </div>
          <div>
            <dt>Generation</dt>
            <dd className="num">{fish.generation === 0 ? "0, wild-born" : fish.generation}</dd>
          </div>
          <div>
            <dt>Level</dt>
            <dd className="num">{fish.level}</dd>
          </div>
          <div className={styles.factWide}>
            <dt className="visually-hidden">Experience</dt>
            <dd>
              <Meter value={(xp.into / xp.needed) * 100} tone="info" label={`Experience toward level ${fish.level + 1}`} valueText={`${formatNumber(xp.into)} / ${formatNumber(xp.needed)} XP`} />
            </dd>
          </div>
        </dl>
      </div>

      {renaming && <RenameDialog fish={fish} care={care} onClose={() => setRenaming(false)} />}
    </header>
  );
}
