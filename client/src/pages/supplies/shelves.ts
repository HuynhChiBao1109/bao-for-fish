/** How the shop is laid out, and the short spec line of each item. */
import type { Catalog, Item, ItemCategory, ShopItem, Tank } from "../../api/types";
import { formatNumber } from "../../lib/format";

export type ShelfId = "food" | "medicine" | "equipment" | "decor" | "eggs";

export type Shelf = {
  id: ShelfId;
  label: string;
  categories: ReadonlyArray<ItemCategory>;
  /** What the shelf holds, for the empty state. */
  holds: string;
};

export const SHELVES: ReadonlyArray<Shelf> = [
  { id: "food", label: "Food", categories: ["food"], holds: "Food" },
  { id: "medicine", label: "Medicine", categories: ["medicine"], holds: "Medicine" },
  { id: "equipment", label: "Equipment", categories: ["equipment"], holds: "Filters, heaters, air pumps and larger tanks" },
  { id: "decor", label: "Decor", categories: ["light", "plant", "toy"], holds: "Lights, plants and toys" },
  { id: "eggs", label: "Eggs", categories: ["egg"], holds: "Eggs" },
];

export const DEFAULT_SHELF: ShelfId = "food";

export function isShelfId(value: string | null): value is ShelfId {
  return SHELVES.some((shelf) => shelf.id === value);
}

export function groupByShelf(entries: ReadonlyArray<ShopItem>): Record<ShelfId, ShopItem[]> {
  const groups: Record<ShelfId, ShopItem[]> = { food: [], medicine: [], equipment: [], decor: [], eggs: [] };
  for (const entry of entries) {
    const shelf = SHELVES.find((candidate) => candidate.categories.includes(entry.item.category));
    if (shelf) groups[shelf.id].push(entry);
  }
  return groups;
}

/** The server accepts 1 to 20 packs per purchase. */
export const MAX_PACKS = 20;

/** Below this many portions or doses, a consumable counts as running low. */
export const LOW_STOCK = 5;

/** "portions" for food, "doses" for medicine, "" for things that are not counted. */
export function unitWord(item: Pick<Item, "category">, count: number): string {
  if (item.category === "food") return count === 1 ? "portion" : "portions";
  if (item.category === "medicine") return count === 1 ? "dose" : "doses";
  return "";
}

/** "20 portions", "1 dose" */
export function countText(item: Pick<Item, "category">, count: number): string {
  const unit = unitWord(item, count);
  return unit ? `${formatNumber(count)} ${unit}` : formatNumber(count);
}

/** "30 minutes", "1 hour", "1 h 30 min" */
export function incubationText(minutes: number): string {
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `${hours} h ${rest} min`;
}

const partWord: Record<"filter" | "heater" | "air_pump", string> = {
  filter: "filter",
  heater: "heater",
  air_pump: "air pump",
};

function currentLevel(kind: "filter" | "heater" | "air_pump", tank: Tank): number {
  if (kind === "filter") return tank.equipment.filter_level;
  if (kind === "heater") return tank.equipment.heater_level;
  return tank.equipment.air_pump_level;
}

/**
 * What an item does, as a few short facts built from its fields (never from
 * its description, which is shown separately).
 */
export function itemFacts(item: Item, catalog: Catalog, tank: Tank): string[] {
  switch (item.category) {
    case "food": {
      const facts = [`Restores ${item.nutrition} fullness`];
      if (item.happiness_bonus > 0) facts.push(`Adds ${item.happiness_bonus} happiness`);
      if (item.health_bonus > 0) facts.push(`Adds ${item.health_bonus} health`);
      facts.push(`${countText(item, item.pack_size)} per pack`);
      return facts;
    }

    case "medicine": {
      const disease = catalog.diseases.find((entry) => entry.code === item.cures);
      const facts = disease ? [`Cures ${disease.name.toLowerCase()}`] : [];
      facts.push(`${countText(item, item.pack_size)} per pack`);
      return facts;
    }

    case "equipment": {
      if (item.equipment_kind === "tank") {
        const tier = catalog.tank_tiers.find((entry) => entry.tier === item.tank_tier);
        if (!tier) return ["A larger tank"];
        const facts = [`${formatNumber(tier.volume_liters)} litres`, `Room for ${tier.capacity} fish`];
        if (tier.tier === tank.tier) facts.push("This is your tank");
        else facts.push(`Yours holds ${formatNumber(tank.volume_liters)} litres and ${tank.capacity} fish`);
        return facts;
      }
      if (item.equipment_kind === "") return [];
      const part = partWord[item.equipment_kind];
      const current = currentLevel(item.equipment_kind, tank);
      if (current >= item.equipment_level) {
        return [`Level ${item.equipment_level} ${part}`, current === item.equipment_level ? "Fitted to your tank" : `Yours is already level ${current}`];
      }
      return [
        current === 0 ? `Fits a level ${item.equipment_level} ${part}` : `Upgrades the ${part} to level ${item.equipment_level}`,
        current === 0 ? `You have no ${part} yet` : `Yours is level ${current}`,
      ];
    }

    case "egg":
      return [`Hatches in ${incubationText(item.incubation_minutes)}`];

    case "light":
      return ["Changes the tank light"];

    case "plant":
      return ["Planted in the tank"];

    case "toy":
      return item.happiness_bonus > 0 ? ["Sits in the tank", `Passive happiness bonus ${item.happiness_bonus}`] : ["Sits in the tank"];

    default:
      return [];
  }
}

export function isDecor(item: Pick<Item, "category">): boolean {
  return item.category === "light" || item.category === "plant" || item.category === "toy";
}
