import { useState } from "react";
import { Store } from "lucide-react";

import * as api from "../../api/client";
import type { Listing, ListingSort, Rarity } from "../../api/types";
import { FishTile } from "../../fish/FishTile";
import { rarityLabel } from "../../fish/labels";
import { formatNumber } from "../../lib/format";
import { useCatalog } from "../../state/store";
import { useResource } from "../../state/useResource";
import { Button, EmptyState, Field, InlineError, Pearls, Select, Skeleton, Tag } from "../../ui";
import ListingDialog from "./ListingDialog";
import { RARITIES, SORT_OPTIONS } from "./marketRules";
import styles from "./market.module.css";

type Filters = { rarity: Rarity | ""; species: string; sort: ListingSort };

const NO_FILTERS: Filters = { rarity: "", species: "", sort: "newest" };

export default function BrowseListings({ onSell }: { onSell: () => void }) {
  const catalog = useCatalog();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [selected, setSelected] = useState<Listing | null>(null);

  const listings = useResource(
    () =>
      api.getListings({
        rarity: filters.rarity || undefined,
        species_code: filters.species || undefined,
        sort: filters.sort,
      }),
    [filters.rarity, filters.species, filters.sort],
  );

  const filtered = filters.rarity !== "" || filters.species !== "";
  const species = [...catalog.species].sort((a, b) => a.name.localeCompare(b.name));
  const items = listings.data ?? [];

  return (
    <section aria-label="Fish for sale">
      <div className={styles.filterRow}>
        <div className={styles.filters}>
          <Field label="Rarity">
            <Select value={filters.rarity} onChange={(event) => setFilters({ ...filters, rarity: event.target.value as Rarity | "" })}>
              <option value="">All rarities</option>
              {RARITIES.map((rarity) => (
                <option key={rarity} value={rarity}>
                  {rarityLabel[rarity]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Species">
            <Select value={filters.species} onChange={(event) => setFilters({ ...filters, species: event.target.value })}>
              <option value="">All species</option>
              {species.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {entry.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Sort by" className={styles.sortField}>
            <Select value={filters.sort} onChange={(event) => setFilters({ ...filters, sort: event.target.value as ListingSort })}>
              {SORT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {items.length > 0 && (
          <p className={styles.resultLine}>
            <span className="num">{formatNumber(items.length)}</span> {filtered ? (items.length === 1 ? "fish matches" : "fish match") : "fish for sale"}
            {filtered && (
              <Button size="sm" variant="quiet" onClick={() => setFilters({ ...NO_FILTERS, sort: filters.sort })}>
                Clear filters
              </Button>
            )}
          </p>
        )}
      </div>

      {listings.error && <InlineError message={listings.error} onRetry={listings.reload} />}

      {listings.loading ? (
        <div className={styles.grid} role="status" aria-label="Loading the market">
          {Array.from({ length: 10 }, (_, index) => (
            <Skeleton key={index} height={252} />
          ))}
        </div>
      ) : items.length > 0 ? (
        <div className={styles.grid}>
          {items.map((listing) => (
            <FishTile key={listing.id} fish={listing.fish} hideCondition onClick={() => setSelected(listing)} footer={<ListingFooter listing={listing} />} />
          ))}
        </div>
      ) : listings.data ? (
        filtered ? (
          <EmptyState
            align="start"
            title="No fish match these filters"
            action={
              <Button onClick={() => setFilters({ ...NO_FILTERS, sort: filters.sort })}>Clear filters</Button>
            }
          >
            Nobody is selling that combination right now. Clear the filters to see everything on the market.
          </EmptyState>
        ) : (
          <EmptyState align="start" icon={<Store size={20} aria-hidden="true" />} title="The market is empty" action={<Button onClick={onSell}>Sell a fish</Button>}>
            Fish that keepers put up for sale appear here. Yours could be the first.
          </EmptyState>
        )
      ) : null}

      {selected && <ListingDialog listing={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}

/** Price and seller under a tile. Spans only: the tile itself is a button. */
function ListingFooter({ listing }: { listing: Listing }) {
  return (
    <span className={styles.tileFoot}>
      <Pearls amount={listing.price_pearls} className={styles.tilePrice} />
      <span className={styles.tileSeller}>
        {listing.mine ? (
          <Tag tone="info">Your listing</Tag>
        ) : (
          <>
            <span className={styles.sellerName}>{listing.seller_name}</span>
            {listing.seller_is_house && <Tag>House</Tag>}
          </>
        )}
      </span>
    </span>
  );
}
