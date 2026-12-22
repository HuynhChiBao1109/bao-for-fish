/** What the keeper holds right now, and what is worth restocking. */
import type { Catalog, Disease, GameSnapshot, Item } from "../../api/types";
import { LOW_STOCK } from "./shelves";

export type StockLine = {
  item: Item;
  quantity: number;
  /** Under LOW_STOCK portions or doses. */
  low: boolean;
};

export type MedicineNeed = {
  disease: Disease;
  /** Names of the keeper's fish that have this disease. */
  fishNames: string[];
  /** Doses of the matching medicine in the inventory. */
  held: number;
};

export type Stock = {
  foods: StockLine[];
  medicines: StockLine[];
  foodPortions: number;
  medicineDoses: number;
  /** Every food is under LOW_STOCK portions (or there is none at all). */
  foodAlmostOut: boolean;
  /** Diseases in the tank with fewer doses held than fish that need one. */
  needs: MedicineNeed[];
};

export function readStock(snapshot: GameSnapshot, catalog: Catalog): Stock {
  const lines = (category: Item["category"]): StockLine[] =>
    snapshot.inventory.filter((entry) => entry.item.category === category).map((entry) => ({ item: entry.item, quantity: entry.quantity, low: entry.quantity < LOW_STOCK }));

  const foods = lines("food");
  const medicines = lines("medicine");

  const needs: MedicineNeed[] = [];
  for (const disease of catalog.diseases) {
    const fishNames = snapshot.fish.filter((fish) => fish.disease === disease.code).map((fish) => fish.name);
    if (fishNames.length === 0) continue;
    const held = snapshot.inventory.find((entry) => entry.item.code === disease.medicine_code)?.quantity ?? 0;
    if (held < fishNames.length) needs.push({ disease, fishNames, held });
  }

  return {
    foods,
    medicines,
    foodPortions: foods.reduce((sum, line) => sum + line.quantity, 0),
    medicineDoses: medicines.reduce((sum, line) => sum + line.quantity, 0),
    foodAlmostOut: foods.every((line) => line.low),
    needs,
  };
}

export function listNames(names: ReadonlyArray<string>): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "Bao has ich" / "Bao and Moss have ich" / "4 fish have ich" */
export function needSentence(need: MedicineNeed): string {
  const count = need.fishNames.length;
  const who = count > 3 ? `${count} fish` : listNames(need.fishNames);
  return `${who} ${count === 1 ? "has" : "have"} ${need.disease.name.toLowerCase()}`;
}

/** One sentence for the page lede about what most needs restocking, or "". */
export function restockSentence(stock: Stock): string {
  if (stock.needs.length > 0) {
    const need = stock.needs[0];
    return `${needSentence(need)} and you hold ${need.held === 0 ? "no medicine" : "too little medicine"} for it.`;
  }
  if (stock.foodPortions === 0) return "You are out of food.";
  if (stock.foodAlmostOut) return "You are almost out of food.";
  const low = stock.foods.filter((line) => line.low).map((line) => line.item.name);
  if (low.length > 0) return `You are running low on ${listNames(low)}.`;
  return "";
}
