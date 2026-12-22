/** Facts about tank equipment that the API contract fixes, plus shop lookups. */
import type { Item, ShopItem } from "../../api/types";

export type PartKind = Exclude<Item["equipment_kind"], "" | "tank">;

/** Highest level of each part (TankEquipment in the API contract). */
export const MAX_LEVEL: Record<PartKind, number> = { filter: 3, heater: 2, air_pump: 2 };

/** PATCH /tank accepts a heater target from 20 to 30 °C. */
export const HEATER_TARGET = { min: 20, max: 30, step: 0.5 } as const;

/** Supplies opens on the equipment shelf when linked from the water lab. */
export const SUPPLIES_EQUIPMENT = "/supplies?tab=equipment";

/** The shop item that installs `level` of a part, when the shop has loaded and sells one. */
export function findPart(shop: ReadonlyArray<ShopItem> | undefined, kind: PartKind, level: number): ShopItem | undefined {
  return shop?.find((entry) => entry.item.category === "equipment" && entry.item.equipment_kind === kind && entry.item.equipment_level === level);
}
