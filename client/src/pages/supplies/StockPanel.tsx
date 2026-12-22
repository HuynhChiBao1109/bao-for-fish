import { purchaseItem } from "../../api/client";
import type { Item, ShopItem } from "../../api/types";
import ItemIcon from "../../fish/ItemIcon";
import { useAct, useBusy, usePlayer } from "../../state/store";
import { Button, Panel, Pearls, Tag } from "../../ui";
import { countText } from "./shelves";
import { needSentence } from "./stock";
import type { Stock, StockLine } from "./stock";
import styles from "./supplies.module.css";

type StockPanelProps = {
  stock: Stock;
  /** Shop entries, for restock prices. Undefined until the shop has loaded. */
  shop: ReadonlyArray<ShopItem> | undefined;
  className?: string;
};

/** A one-tap restock: one pack of an item the keeper is short of. */
function Restock({ entry }: { entry: ShopItem | undefined }) {
  const { pearls } = usePlayer();
  const act = useAct();
  const buying = useBusy(entry ? `buy:${entry.item.code}` : "buy:none");
  const anyBusy = useBusy();
  if (!entry || !entry.available) return null;
  const { item } = entry;
  const short = item.pearl_cost > pearls;

  return (
    <div className={styles.restock}>
      <Button size="sm" busy={buying} disabled={anyBusy || short} aria-label={`Buy one pack of ${item.name}`} onClick={() => void act(`buy:${item.code}`, () => purchaseItem(item.code, 1))}>
        Buy a pack
      </Button>
      <Pearls amount={item.pearl_cost} tone={short ? "short" : "muted"} />
    </div>
  );
}

/** `flag` marks low and empty lines; medicine is bought when needed, so its lines are not flagged. */
function Line({ line, entry, flag }: { line: StockLine; entry?: ShopItem; flag: boolean }) {
  const state = !flag ? (line.quantity === 0 ? "none" : "ok") : line.quantity === 0 ? "out" : line.low ? "low" : "ok";
  return (
    <li className={styles.stockLine}>
      <ItemIcon item={line.item} size="sm" />
      <span className={styles.stockName}>{line.item.name}</span>
      {state === "out" && <Tag tone="bad">Out</Tag>}
      {state === "low" && <Tag tone="warn">Low</Tag>}
      <b className={`${styles.stockQuantity} num`} data-state={state} aria-label={countText(line.item, line.quantity)}>
        {line.quantity}
      </b>
      {(state === "out" || state === "low") && <Restock entry={entry} />}
    </li>
  );
}

function total(item: Pick<Item, "category">, count: number): string {
  return count === 0 ? "none" : countText(item, count);
}

/** What the keeper holds: food and medicine with what is left, and what is running low. */
export default function StockPanel({ stock, shop, className }: StockPanelProps) {
  const find = (code: string) => shop?.find((entry) => entry.item.code === code);

  return (
    <Panel as="aside" title="Your stock" className={className}>
      <div className={styles.stockBox}>
        <div className={styles.stockGroups}>
          <section className={styles.stockGroup}>
            <header className={styles.stockHead}>
              <h3>Food</h3>
              <span className="num">{total({ category: "food" }, stock.foodPortions)}</span>
            </header>
            {stock.foods.length > 0 ? (
              <ul className={styles.stockList}>
                {stock.foods.map((line) => (
                  <Line key={line.item.code} line={line} entry={find(line.item.code)} flag />
                ))}
              </ul>
            ) : (
              <p className={styles.stockEmpty} data-tone="bad">
                You have no food. Buy some from the food shelf before the fish get hungry.
              </p>
            )}
          </section>

          <section className={styles.stockGroup}>
            <header className={styles.stockHead}>
              <h3>Medicine</h3>
              <span className="num">{total({ category: "medicine" }, stock.medicineDoses)}</span>
            </header>
            {stock.needs.map((need) => {
              const medicine = find(need.disease.medicine_code);
              // Until the shop has loaded the medicine has no name to show.
              const name = medicine?.item.name;
              const doses = countText({ category: "medicine" }, need.held);
              return (
                <div key={need.disease.code} className={styles.stockNeed}>
                  <p>
                    {needSentence(need)}, and you hold{" "}
                    {need.held === 0 ? (name ? `no ${name}` : "no medicine for it") : name ? `only ${doses} of ${name}` : `only ${doses} of the medicine for it`}.
                  </p>
                  <Restock entry={medicine} />
                </div>
              );
            })}
            {stock.medicines.length > 0 ? (
              <ul className={styles.stockList}>
                {stock.medicines.map((line) => (
                  // A sick fish already asks for its medicine above; the rest is not urgent.
                  <Line key={line.item.code} line={line} flag={false} />
                ))}
              </ul>
            ) : (
              stock.needs.length === 0 && <p className={styles.stockEmpty}>None in stock. No fish is sick, so there is nothing to treat right now.</p>
            )}
          </section>
        </div>
      </div>
    </Panel>
  );
}
