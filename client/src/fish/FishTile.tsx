import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Fish } from "../api/types";
import FishPlate from "./FishPlate";
import { stageLabel } from "./labels";
import { ChainTag, ConditionTag, RarityTag, SexMark } from "./tags";
import styles from "./fish.module.css";

type Common = {
  fish: Fish;
  /** Link target. Without `to` or `onClick` the element is a plain block. */
  to?: string;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  /** Why the fish cannot be chosen; shown instead of its meta line. */
  reason?: string;
};

type FishTileProps = Common & {
  /** Replaces the default condition tag row, e.g. with a price. */
  footer?: ReactNode;
  /** Hide the condition tag (market listings: the buyer cares about traits, not hunger). */
  hideCondition?: boolean;
  animated?: boolean;
};

/** Card-sized fish: portrait plate, name, species, rarity and state. */
export function FishTile({ fish, to, onClick, selected = false, disabled = false, reason, footer, hideCondition = false, animated = false }: FishTileProps) {
  const content = (
    <>
      <FishPlate fish={fish} size="md" animated={animated} muted={fish.location === "market" && !footer}>
        <RarityTag rarity={fish.rarity} />
        <ChainTag status={fish.chain.status} />
      </FishPlate>
      <div className={styles.tileBody}>
        <div className={styles.tileName}>
          <span>{fish.name}</span>
          <SexMark sex={fish.sex} />
        </div>
        <div className={styles.tileMeta}>
          {fish.species_name}, {stageLabel[fish.stage].toLowerCase()}, level {fish.level}
        </div>
        {reason ? (
          <div className={styles.tileReason}>{reason}</div>
        ) : (
          !hideCondition && (
            <div className={styles.tileTags}>
              <ConditionTag condition={fish.condition} />
            </div>
          )
        )}
        {footer && <div className={styles.tileFooter}>{footer}</div>}
      </div>
    </>
  );

  if (to) {
    return (
      <Link className={styles.tile} to={to} data-selected={selected}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={styles.tile} onClick={onClick} disabled={disabled} aria-pressed={selected}>
        {content}
      </button>
    );
  }
  return (
    <div className={styles.tile} data-selected={selected}>
      {content}
    </div>
  );
}

type FishRowProps = Common & {
  /** Right-hand slot: a meter, a tag, a button. */
  aside?: ReactNode;
  /** Replaces the default "species, stage, level" line. */
  meta?: ReactNode;
};

/** One-line fish: small plate, name and a meta line. For lists, pickers and the tank dock. */
export function FishRow({ fish, to, onClick, selected = false, disabled = false, reason, aside, meta }: FishRowProps) {
  const content = (
    <>
      <FishPlate fish={fish} size="sm" muted={disabled} />
      <div className={styles.rowText}>
        <div className={styles.rowName}>
          <span>{fish.name}</span>
          <SexMark sex={fish.sex} size={13} />
        </div>
        <div className={styles.rowMeta} style={reason ? { color: "var(--lamp)" } : undefined}>
          {reason ?? meta ?? `${fish.species_name}, ${stageLabel[fish.stage].toLowerCase()}, level ${fish.level}`}
        </div>
      </div>
      {aside && <div className={styles.rowAside}>{aside}</div>}
    </>
  );

  if (to) {
    return (
      <Link className={styles.row} to={to} data-selected={selected}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={styles.row} onClick={onClick} disabled={disabled} aria-pressed={selected}>
        {content}
      </button>
    );
  }
  return (
    <div className={styles.row} data-selected={selected}>
      {content}
    </div>
  );
}
