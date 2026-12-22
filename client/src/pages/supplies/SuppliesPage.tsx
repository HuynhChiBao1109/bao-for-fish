import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PackageOpen } from "lucide-react";

import { getShop } from "../../api/client";
import PageHeader from "../../shell/PageHeader";
import { useCatalog, useSnapshot } from "../../state/store";
import { useResource } from "../../state/useResource";
import { Button, EmptyState, InlineError, Panel, Pearls, Skeleton, Tabs } from "../../ui";
import { DEFAULT_SHELF, groupByShelf, isShelfId, itemFacts, SHELVES } from "./shelves";
import type { ShelfId } from "./shelves";
import ShopRow from "./ShopRow";
import { needSentence, readStock, restockSentence } from "./stock";
import StockPanel from "./StockPanel";
import styles from "./supplies.module.css";

/**
 * Supplies: the shop on five shelves, with the keeper's own stock beside it
 * so it is clear what needs restocking.
 */
export default function SuppliesPage() {
  const snapshot = useSnapshot();
  const catalog = useCatalog();
  const shop = useResource(getShop);
  const [params, setParams] = useSearchParams();
  const [lastBought, setLastBought] = useState<string | null>(null);

  // The open shelf lives in the URL (?tab=equipment), so other pages can link straight to one.
  const requested = params.get("tab");
  const shelfId: ShelfId = isShelfId(requested) ? requested : DEFAULT_SHELF;
  const shelf = SHELVES.find((entry) => entry.id === shelfId) ?? SHELVES[0];

  const stock = useMemo(() => readStock(snapshot, catalog), [snapshot, catalog]);
  const groups = useMemo(() => (shop.data ? groupByShelf(shop.data) : null), [shop.data]);
  const entries = groups ? groups[shelfId] : [];
  const restock = restockSentence(stock);

  const options = SHELVES.map((entry) => ({ id: entry.id, label: entry.label, count: groups ? groups[entry.id].length : undefined }));

  function openShelf(next: ShelfId) {
    setParams(next === DEFAULT_SHELF ? {} : { tab: next }, { replace: true });
  }

  return (
    <>
      <PageHeader
        title="Supplies"
        lede={`Food, medicine, equipment, decor and eggs, all paid for with pearls.${restock ? ` ${restock}` : ""}`}
        actions={
          <p className={styles.balance}>
            Your pearls
            <Pearls amount={snapshot.player.pearls} />
          </p>
        }
      />

      <div className={styles.layout}>
        <StockPanel stock={stock} shop={shop.data} className={styles.stock} />

        <section className={styles.catalogue} aria-label="Shop">
          <div className={styles.shelfBar}>
            <Tabs label="Shelves" options={options} value={shelfId} onChange={openShelf} />
            {shelfId === "eggs" && (
              <p className={styles.shelfNote}>
                <span className="num">
                  {snapshot.eggs.length} of {catalog.rules.hatchery_capacity}
                </span>{" "}
                places in the <Link to="/hatchery">hatchery</Link> are in use.
              </p>
            )}
            {shelfId === "decor" && (
              <p className={styles.shelfNote}>
                Decor you own is placed with <Link to="/tank">Decorate on the tank page</Link>.
              </p>
            )}
          </div>

          {shop.error && <InlineError message={shop.data ? `The shop could not be refreshed. ${shop.error}` : shop.error} onRetry={shop.reload} />}

          {!shop.data && !shop.error && (
            <Panel flush>
              <div className={styles.loadingRows} role="status" aria-label="Loading the shop">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className={styles.loadingRow}>
                    <Skeleton width={56} height={56} />
                    <div>
                      <Skeleton width="34%" height={18} />
                      <Skeleton width="82%" height={14} />
                      <Skeleton width="48%" height={14} />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {shop.data && entries.length === 0 && (
            <Panel tone="sunken">
              <EmptyState
                align="start"
                icon={<PackageOpen size={20} aria-hidden="true" />}
                title={`The ${shelf.label.toLowerCase()} shelf is empty`}
                action={<Button onClick={shop.reload}>Check again</Button>}
              >
                {shelf.holds} for sale will show up here. The other shelves are still stocked.
              </EmptyState>
            </Panel>
          )}

          {entries.length > 0 && (
            <Panel flush>
              <ul className={styles.items}>
                {entries.map((entry) => {
                  const need = entry.item.category === "medicine" ? stock.needs.find((candidate) => candidate.disease.medicine_code === entry.item.code) : undefined;
                  return (
                    <ShopRow
                      key={entry.item.code}
                      entry={entry}
                      facts={itemFacts(entry.item, catalog, snapshot.tank)}
                      need={need ? needSentence(need) : undefined}
                      justBought={lastBought === entry.item.code}
                      onBought={setLastBought}
                    />
                  );
                })}
              </ul>
            </Panel>
          )}
        </section>
      </div>
    </>
  );
}
