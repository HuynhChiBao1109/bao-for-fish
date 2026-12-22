/** Pure helpers for the tank page: who needs help first, what the header says, which decor is drawn. */
import type { AgendaItem, Fish, InventoryEntry, Item, Tank } from "../../api/types";
import { conditionOrder } from "../../fish/labels";
import { waterStatusLabel } from "../../lib/water";

/** A fish below this fullness counts as hungry for "Feed hungry fish". */
export const HUNGRY_BELOW = 70;

/** Worst condition first, then the weakest, then the hungriest. */
export function byUrgency(a: Fish, b: Fish): number {
  return conditionOrder[a.condition] - conditionOrder[b.condition] || a.health - b.health || a.fullness - b.fullness || a.id - b.id;
}

/** The fish the keeper should look at first. */
export function worstFish(list: Fish[]): Fish | undefined {
  return [...list].sort(byUrgency)[0];
}

/** One factual sentence pair for the page header. */
export function tankLede(tank: Tank, inTank: number, inQuarantine: number): string {
  const water = `Water is ${waterStatusLabel(tank.water.status).toLowerCase()}.`;
  const volume = `${Math.round(tank.volume_liters)} L`;
  const aside = inQuarantine > 0 ? `, ${inQuarantine} in quarantine` : "";
  if (inTank === 0) return `No fish yet in a ${volume} tank with room for ${tank.capacity}${aside}. ${water}`;
  return `${inTank} of ${tank.capacity} fish in a ${volume} tank${aside}. ${water}`;
}

/** The food the keeper has the most portions of (ties keep shop order). */
export function mostStockedFood(foods: InventoryEntry[]): InventoryEntry | undefined {
  return foods.reduce<InventoryEntry | undefined>((best, entry) => (!best || entry.quantity > best.quantity ? entry : best), undefined);
}

/** "+25 fullness, +10 happiness" */
export function foodGives(item: Item): string {
  const parts = [`+${item.nutrition} fullness`];
  if (item.happiness_bonus > 0) parts.push(`+${item.happiness_bonus} happiness`);
  if (item.health_bonus > 0) parts.push(`+${item.health_bonus} health`);
  return parts.join(", ");
}

export function portions(quantity: number): string {
  return `${quantity} ${quantity === 1 ? "portion" : "portions"} left`;
}

export function doses(quantity: number): string {
  return `${quantity} ${quantity === 1 ? "dose" : "doses"} left`;
}

// ------------------------------------------------------------------ Decor

export type LightTheme = "aqua" | "sunset" | "moon";
export type PlantTheme = "kelp" | "coral" | "lotus";
export type ToyTheme = "hoop" | "castle" | "chest";

/** Unknown codes fall back to the decor every keeper starts with. */
export function lightTheme(code: string): LightTheme {
  return code === "sunset" || code === "moon" ? code : "aqua";
}

export function plantTheme(code: string): PlantTheme {
  return code === "coral" || code === "lotus" ? code : "kelp";
}

export function toyTheme(code: string): ToyTheme {
  return code === "castle" || code === "chest" ? code : "hoop";
}

/** 0 = clear water, 1 = as dirty as it gets. Murk starts below a clarity of 70. */
export function murkLevel(clarity: number): number {
  return Math.min(1, Math.max(0, (70 - clarity) / 55));
}

// ----------------------------------------------------------------- Agenda

const severityRank: Record<AgendaItem["severity"], number> = { urgent: 0, warn: 1, info: 2 };

export function sortAgenda(items: AgendaItem[]): AgendaItem[] {
  return items.map((item, index) => ({ item, index })).sort((a, b) => severityRank[a.item.severity] - severityRank[b.item.severity] || a.index - b.index).map((entry) => entry.item);
}

export const severityLabel: Record<AgendaItem["severity"], string> = {
  urgent: "Urgent",
  warn: "Soon",
  info: "For later",
};

export const routeLabel: Record<Exclude<AgendaItem["route"], "tank">, string> = {
  fish: "Open fish",
  water: "Open water lab",
  hatchery: "Open hatchery",
  supplies: "Open supplies",
  logbook: "Open logbook",
};

// --------------------------------------------------------------- Stage size

/**
 * Width of a fish sprite in scene units (the tank is 1000 units tall).
 * Species set the adult size on a compressed scale so a dragonfish is clearly
 * bigger than a guppy without filling the tank; fry and juveniles shrink with
 * their real length, and a crowded tank scales everyone down a little.
 */
export function spriteUnits(fish: Fish, adultSizeCm: number | undefined, population: number): number {
  const adultCm = adultSizeCm && adultSizeCm > 0 ? adultSizeCm : Math.max(fish.size_cm, 5);
  const adultUnits = 128 + 33 * Math.sqrt(adultCm);
  const grown = Math.min(1, Math.max(0.05, fish.size_cm / adultCm));
  const stageCap = fish.stage === "fry" ? 0.46 : fish.stage === "juvenile" ? 0.74 : 1;
  const share = Math.min(stageCap, Math.max(0.3, Math.pow(grown, 0.55)));
  const crowd = Math.min(1, Math.max(0.7, 1.1 - 0.014 * population));
  return adultUnits * share * crowd;
}
