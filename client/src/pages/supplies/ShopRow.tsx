import { useState } from "react";
import { Link } from "react-router-dom";
import { Lock } from "lucide-react";

import { purchaseItem } from "../../api/client";
import type { ShopItem } from "../../api/types";
import ItemIcon from "../../fish/ItemIcon";
import { RarityTag } from "../../fish/tags";
import { formatNumber } from "../../lib/format";
import { useAct, useBusy, usePlayer } from "../../state/store";
import { Button, Pearls, Tag } from "../../ui";
import QuantityStepper from "./QuantityStepper";
import { countText, isDecor, LOW_STOCK, MAX_PACKS } from "./shelves";
import styles from "./supplies.module.css";

type ShopRowProps = {
  entry: ShopItem;
  /** Short spec facts built from the item's fields. */
  facts: ReadonlyArray<string>;
  /** Set when fish need this medicine now, e.g. "Bao has ich". */
  need?: string;
  /** True right after this item was bought: shows where to go next. */
  justBought: boolean;
  onBought: (code: string) => void;
};

/** One item on a shelf: what it is, what it does, what it costs, and the button to buy it. */
export default function ShopRow({ entry, facts, need, justBought, onBought }: ShopRowProps) {
  const { item, owned_quantity: owned, available, locked_reason: lockedReason } = entry;
  const { pearls } = usePlayer();
  const act = useAct();
  const buying = useBusy(`buy:${item.code}`);
  const anyBusy = useBusy();
  const [packs, setPacks] = useState(1);

  const quantity = item.consumable ? packs : 1;
  const total = item.pearl_cost * quantity;
  const missing = total - pearls;
  // Medicine comes two doses to a pack, so only food can meaningfully "run low".
  const low = item.category === "food" && owned > 0 && owned < LOW_STOCK;

  async function buy() {
    const result = await act(`buy:${item.code}`, () => purchaseItem(item.code, quantity));
    if (!result) return;
    setPacks(1);
    onBought(item.code);
  }

  return (
    <li className={styles.item}>
      <ItemIcon item={item} size="lg" />

      <div className={styles.itemBody}>
        <div className={styles.itemTitle}>
          <h3>{item.name}</h3>
          {item.category === "egg" && <RarityTag rarity={item.rarity} />}
          {need && <Tag tone="bad">{need}</Tag>}
          {low && <Tag tone="warn">Running low</Tag>}
          {!item.consumable && item.category !== "egg" && owned > 0 && <Tag tone="good">Owned</Tag>}
        </div>
        <p className={styles.itemDescription}>{item.description}</p>
        {facts.length > 0 && (
          <div className={styles.factsClip}>
            <ul className={styles.itemFacts}>
              {facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </div>
        )}
        {item.consumable && <p className={styles.itemOwned}>{owned > 0 ? `You have ${countText(item, owned)}.` : "You have none."}</p>}
        {item.category === "egg" && owned > 0 && <p className={styles.itemOwned}>You have {formatNumber(owned)}.</p>}

        {item.category === "egg" && justBought && (
          <p className={styles.followUp}>
            Your egg is incubating. <Link to="/hatchery">Watch it in the hatchery</Link>.
          </p>
        )}
        {item.category === "equipment" && justBought && (
          <p className={styles.followUp}>
            Fitted to the tank. <Link to="/water">See it in the water lab</Link>.
          </p>
        )}
        {isDecor(item) && justBought && (
          <p className={styles.followUp}>
            Yours now. <Link to="/tank">Place it with Decorate on the tank page</Link>.
          </p>
        )}
      </div>

      <div className={styles.itemBuy}>
        <p className={styles.price}>
          {item.pearl_cost > 0 ? <Pearls amount={item.pearl_cost} tone={item.pearl_cost > pearls ? "short" : "default"} /> : "Free"}
          {item.consumable && <small>per pack</small>}
        </p>

        {available ? (
          <>
            <div className={styles.buyRow}>
              {item.consumable && <QuantityStepper value={packs} max={MAX_PACKS} label={`Packs of ${item.name}`} disabled={anyBusy} onChange={setPacks} />}
              <Button
                busy={buying}
                disabled={anyBusy || missing > 0}
                aria-label={item.consumable ? `Buy ${quantity} ${quantity === 1 ? "pack" : "packs"} of ${item.name}` : `Buy ${item.name}`}
                onClick={() => void buy()}
              >
                Buy
              </Button>
            </div>
            {(item.consumable || missing > 0) && (
              <div className={styles.outcome} aria-live="polite">
                {item.consumable && packs > 1 && (
                  <p>
                    {packs} packs cost <Pearls amount={total} tone={missing > 0 ? "short" : "default"} />
                  </p>
                )}
                {missing > 0 ? (
                  <p className={styles.short}>
                    You need {formatNumber(missing)} more {missing === 1 ? "pearl" : "pearls"}.
                  </p>
                ) : (
                  <p>You will hold {countText(item, owned + quantity * item.pack_size)}.</p>
                )}
              </div>
            )}
          </>
        ) : (
          <p className={styles.locked}>
            <Lock size={14} aria-hidden="true" />
            <span>{lockedReason || "Not for sale right now."}</span>
          </p>
        )}
      </div>
    </li>
  );
}
