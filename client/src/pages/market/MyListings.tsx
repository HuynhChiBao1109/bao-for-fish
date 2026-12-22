import { Tag as PriceTag } from "lucide-react";

import * as api from "../../api/client";
import { FishRow } from "../../fish/FishTile";
import { timeAgo } from "../../lib/format";
import { useAct, useGame, useTank } from "../../state/store";
import { useNow, useResource } from "../../state/useResource";
import { Button, EmptyState, InlineError, Loading, Panel, Pearls } from "../../ui";
import styles from "./market.module.css";

export default function MyListings({ onSell }: { onSell: () => void }) {
  const tank = useTank();
  const act = useAct();
  const busyKey = useGame((state) => state.busy);
  const now = useNow(60_000);
  const mine = useResource(() => api.getListings({ mine: true }));

  const items = mine.data ?? [];
  const tankFull = tank.population >= tank.capacity;

  if (mine.loading) return <Loading label="Loading your listings" />;

  if (mine.error && !mine.data) return <InlineError message={mine.error} onRetry={mine.reload} />;

  if (items.length === 0) {
    return (
      <EmptyState align="start" icon={<PriceTag size={20} aria-hidden="true" />} title="You have nothing for sale" action={<Button onClick={onSell}>Sell a fish</Button>}>
        Fish you put on the market wait here until another keeper adopts them. You choose the price, and you can take a fish back at any time.
      </EmptyState>
    );
  }

  return (
    <section aria-label="My listings" className={styles.mine}>
      {mine.error && <InlineError message={mine.error} onRetry={mine.reload} />}
      <Panel flush>
        <ul className={styles.listings}>
          {items.map((listing) => {
            const key = `unlist:${listing.id}`;
            return (
              <li key={listing.id} className={styles.listing}>
                <div className={styles.listingFish}>
                  <FishRow fish={listing.fish} to={`/fish/${listing.fish.id}`} />
                </div>
                <div className={styles.listingAside}>
                  <div className={styles.listingPrice}>
                    <Pearls amount={listing.price_pearls} />
                    <span>Listed {timeAgo(listing.created_at, new Date(now))}</span>
                  </div>
                  <Button size="sm" variant="danger" busy={busyKey === key} disabled={busyKey !== null} onClick={() => void act(key, () => api.cancelListing(listing.id))}>
                    Remove listing
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
      <p className={styles.footnote}>
        {tankFull
          ? `Your display tank is full (${tank.population} of ${tank.capacity} fish), so a fish you take off the market goes to quarantine.`
          : "A fish you take off the market goes back to your display tank, or to quarantine when the tank is full."}
      </p>
    </section>
  );
}
