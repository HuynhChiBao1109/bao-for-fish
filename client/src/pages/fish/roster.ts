/** Filtering, sorting and wording for the fish roster. */
import type { Fish, FishLocation, Tank } from "../../api/types";
import { conditionOrder, diseaseLabel, rarityOrder } from "../../fish/labels";

export type RosterFilter = "all" | FishLocation;
export type RosterSort = "attention" | "name" | "level" | "rarity" | "youngest";

export const ROSTER_FILTERS: ReadonlyArray<{ id: RosterFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "tank", label: "Display tank" },
  { id: "quarantine", label: "Quarantine" },
  { id: "market", label: "On the market" },
];

export const ROSTER_SORTS: ReadonlyArray<{ id: RosterSort; label: string }> = [
  { id: "attention", label: "Needs attention first" },
  { id: "name", label: "Name, A to Z" },
  { id: "level", label: "Level, highest first" },
  { id: "rarity", label: "Rarity, rarest first" },
  { id: "youngest", label: "Youngest first" },
];

export function parseFilter(value: string | null): RosterFilter {
  return ROSTER_FILTERS.find((option) => option.id === value)?.id ?? "all";
}

export function parseSort(value: string | null): RosterSort {
  return ROSTER_SORTS.find((option) => option.id === value)?.id ?? "attention";
}

/** A fish the keeper can and should help right now. Listed fish cannot be cared for. */
export function needsAttention(fish: Fish): boolean {
  return fish.location !== "market" && conditionOrder[fish.condition] < conditionOrder.healthy;
}

export function matchesQuery(fish: Fish, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return fish.name.toLowerCase().includes(needle) || fish.species_name.toLowerCase().includes(needle);
}

const byName = (a: Fish, b: Fish) => a.name.localeCompare(b.name) || a.id - b.id;

export function sortRoster(list: Fish[], sort: RosterSort): Fish[] {
  const sorted = [...list];
  switch (sort) {
    case "name":
      return sorted.sort(byName);
    case "level":
      return sorted.sort((a, b) => b.level - a.level || b.xp - a.xp || byName(a, b));
    case "rarity":
      return sorted.sort((a, b) => rarityOrder[b.rarity] - rarityOrder[a.rarity] || byName(a, b));
    case "youngest":
      return sorted.sort((a, b) => a.age_days - b.age_days || Date.parse(b.born_at) - Date.parse(a.born_at) || byName(a, b));
    default:
      // Listed fish cannot be helped, so they never jump the queue.
      return sorted.sort(
        (a, b) =>
          Number(a.location === "market") - Number(b.location === "market") ||
          conditionOrder[a.condition] - conditionOrder[b.condition] ||
          a.health - b.health ||
          byName(a, b),
      );
  }
}

/** The page's opening sentence, straight from the data. */
export function rosterLede(fish: Fish[], tank: Tank): string {
  if (fish.length === 0) return "No fish in your care yet.";
  const attention = fish.filter(needsAttention).length;
  const care = attention === 0 ? "none need attention" : attention === 1 ? "1 needs attention" : `${attention} need attention`;
  return `${fish.length} fish in your care, ${care}. The display tank holds ${tank.population} of ${tank.capacity}.`;
}

/** Extra line under a tile for a fish that is ill or kept apart; null for the rest. */
export function tileNote(fish: Fish): { illness: string; place: string } | null {
  if (fish.location === "market") return null;
  const illness = fish.disease ? diseaseLabel[fish.disease] : "";
  const place = fish.location === "quarantine" ? (illness ? "in quarantine" : "In quarantine") : "";
  return illness || place ? { illness, place } : null;
}
