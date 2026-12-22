import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router-dom";
import { Info } from "lucide-react";

import * as api from "../../api/client";
import type { Listing } from "../../api/types";
import FishPlate from "../../fish/FishPlate";
import { sexLabel, stageLabel } from "../../fish/labels";
import { RarityTag } from "../../fish/tags";
import { formatAge, formatNumber, timeAgo } from "../../lib/format";
import { useAct, useBusy, usePlayer, useTank } from "../../state/store";
import { Button, Dialog, Pearls, Tag } from "../../ui";
import styles from "./market.module.css";

type ListingDialogProps = {
  listing: Listing;
  onClose: () => void;
};

/** Everything a buyer wants to know about one listed fish, and the button to adopt it. */
export default function ListingDialog({ listing, onClose }: ListingDialogProps) {
  const player = usePlayer();
  const tank = useTank();
  const act = useAct();
  const key = `buy:${listing.id}`;
  const adopting = useBusy(key);
  const locked = useBusy();
  const { fish } = listing;

  const short = listing.price_pearls - player.pearls;
  const tankFull = tank.population >= tank.capacity;

  const reasons: ReactNode[] = [];
  if (listing.mine) {
    reasons.push(`This is your own listing. To take ${fish.name} back, remove it under My listings.`);
  } else {
    if (short > 0) reasons.push(`You are ${formatNumber(short)} ${short === 1 ? "pearl" : "pearls"} short.`);
    if (tankFull) {
      reasons.push(
        <>
          Your display tank is full ({tank.population} of {tank.capacity} fish). A bigger tank from <Link to="/supplies">supplies</Link> makes room.
        </>,
      );
    }
  }

  const adopt = () =>
    act(key, async () => {
      const mutation = await api.buyListing(listing.id);
      // Close before the new snapshot lands, so the dialog never shows the after-sale balance.
      flushSync(onClose);
      return mutation;
    });

  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={fish.name}
      lede={
        <span className={styles.sellerLine}>
          {listing.mine ? "Your listing" : `Sold by ${listing.seller_name}`}
          {listing.seller_is_house && <Tag>House</Tag>}
          <span>listed {timeAgo(listing.created_at)}</span>
        </span>
      }
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" busy={adopting} disabled={reasons.length > 0 || locked} onClick={() => void adopt()}>
            Adopt {fish.name}
          </Button>
        </>
      }
    >
      <FishPlate fish={fish} size="lg" animated className={styles.adoptPlate} />

      <dl className={styles.facts}>
        <div className={styles.factWide}>
          <dt>Species</dt>
          <dd>{fish.species_name}</dd>
        </div>
        <div>
          <dt>Rarity</dt>
          <dd>
            <RarityTag rarity={fish.rarity} />
          </dd>
        </div>
        <div>
          <dt>Sex</dt>
          <dd>{sexLabel[fish.sex]}</dd>
        </div>
        <div>
          <dt>Life stage</dt>
          <dd>{stageLabel[fish.stage]}</dd>
        </div>
        <div>
          <dt>Age</dt>
          <dd>{formatAge(fish.age_days)}</dd>
        </div>
        <div>
          <dt>Level</dt>
          <dd className="num">{fish.level}</dd>
        </div>
        <div>
          <dt>Generation</dt>
          <dd className="num">{fish.generation}</dd>
        </div>
      </dl>

      <dl className={styles.ledger}>
        <div>
          <dt>Price</dt>
          <dd>
            <Pearls amount={listing.price_pearls} />
          </dd>
        </div>
        <div>
          <dt>Your pearls</dt>
          <dd>
            <Pearls amount={player.pearls} tone="muted" />
          </dd>
        </div>
        {!listing.mine && short <= 0 && (
          <div className={styles.ledgerTotal}>
            <dt>Left after adopting</dt>
            <dd>
              <Pearls amount={-short} />
            </dd>
          </div>
        )}
      </dl>

      {reasons.length > 0 && (
        <div className={styles.notice} data-tone={listing.mine ? "neutral" : "warn"} role="note">
          <Info size={16} aria-hidden="true" />
          <div>
            {reasons.map((reason, index) => (
              <p key={index}>{reason}</p>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
