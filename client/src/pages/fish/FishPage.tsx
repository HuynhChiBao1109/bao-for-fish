import { useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";

import type { Fish } from "../../api/types";
import { FishTile } from "../../fish/FishTile";
import PageHeader from "../../shell/PageHeader";
import { useFishList, useTank } from "../../state/store";
import { Button, EmptyState, Panel, Select, Tabs, TextInput } from "../../ui";
import LinkButton from "./LinkButton";
import { matchesQuery, parseFilter, parseSort, ROSTER_FILTERS, ROSTER_SORTS, rosterLede, sortRoster, tileNote } from "./roster";
import type { RosterFilter } from "./roster";
import styles from "./roster.module.css";

export default function FishPage() {
  const fish = useFishList();
  const tank = useTank();
  // Filters live in the address so the browser's back button returns to the same view.
  const [params, setParams] = useSearchParams();
  const filter = parseFilter(params.get("where"));
  const sort = parseSort(params.get("sort"));
  const query = params.get("q") ?? "";

  const setParam = (key: "where" | "sort" | "q", value: string) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const found = fish.filter((item) => matchesQuery(item, query));
  const shown = sortRoster(filter === "all" ? found : found.filter((item) => item.location === filter), sort);
  const tabs = ROSTER_FILTERS.map((option) => ({
    ...option,
    count: option.id === "all" ? found.length : found.filter((item) => item.location === option.id).length,
  }));
  const filtered = filter !== "all" || query.trim() !== "";

  return (
    <>
      <PageHeader title="Fish" lede={rosterLede(fish, tank)} />

      {fish.length === 0 ? (
        <Panel tone="sunken">
          <EmptyState
            title="Your tank is waiting for its first fish"
            align="start"
            action={
              <div className={styles.emptyActions}>
                <LinkButton to="/hatchery" variant="primary">
                  Open the hatchery
                </LinkButton>
                <LinkButton to="/market">Browse the market</LinkButton>
              </div>
            }
          >
            Hatch an egg in the hatchery or adopt a fish on the market. Every fish you keep is listed here.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <div className={styles.toolbar}>
            <Tabs label="Where the fish live" options={tabs} value={filter} onChange={(value: RosterFilter) => setParam("where", value === "all" ? "" : value)} />
            <div className={styles.controls}>
              <label className={styles.search}>
                <span className="visually-hidden">Search by name or species</span>
                <Search size={16} aria-hidden="true" />
                <TextInput type="search" className={styles.searchInput} placeholder="Search by name or species" value={query} onChange={(event) => setParam("q", event.target.value)} />
              </label>
              <label className={styles.sort}>
                <span>Sort</span>
                <Select value={sort} onChange={(event) => setParam("sort", event.target.value === "attention" ? "" : event.target.value)}>
                  {ROSTER_SORTS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          </div>

          {shown.length === 0 ? (
            <Panel tone="sunken">
              <EmptyState
                title="No fish match"
                align="start"
                action={
                  filtered && (
                    <Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>
                  )
                }
              >
                {emptyReason(filter, query)}
              </EmptyState>
            </Panel>
          ) : (
            <>
              <p className="visually-hidden" role="status">
                Showing {shown.length} of {fish.length} fish
              </p>
              <ul className={styles.grid}>
                {shown.map((item) => (
                  <li key={item.id}>
                    <FishTile fish={item} to={`/fish/${item.id}`} reason={item.location === "market" ? "Listed on the market" : undefined} footer={noteFor(item)} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

/**
 * Names the illness and the quarantine tank under a tile, so a fish that needs
 * help stands out in the grid. Undefined for everyone else: the tile stays plain.
 */
function noteFor(fish: Fish) {
  const note = tileNote(fish);
  if (!note) return undefined;
  return (
    <p className={styles.note}>
      {note.illness && <b>{note.illness}</b>}
      {note.illness && note.place && ", "}
      {note.place}
    </p>
  );
}

function emptyReason(filter: RosterFilter, query: string): string {
  const where = filter === "tank" ? "in the display tank" : filter === "quarantine" ? "in quarantine" : filter === "market" ? "on the market" : "in your care";
  const term = query.trim();
  return term ? `No fish ${where} has “${term}” in its name or species.` : `You have no fish ${where} right now.`;
}
