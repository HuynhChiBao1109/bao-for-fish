import type { CSSProperties } from "react";
import { Egg, Fan, Filter, Gamepad2, Lightbulb, Package, Pill, Sprout, Thermometer, Wheat, Wind } from "lucide-react";

import type { Item } from "../api/types";
import styles from "./fish.module.css";

type ItemIconProps = {
  item: Pick<Item, "category" | "equipment_kind">;
  size?: "sm" | "md" | "lg";
};

const pixel = { sm: 16, md: 20, lg: 28 } as const;

/** A tinted glyph for a supply item, chosen by what the item is for. */
export default function ItemIcon({ item, size = "md" }: ItemIconProps) {
  const [Icon, color] = glyph(item);
  return (
    <span className={styles.itemIcon} data-size={size} style={{ "--item-color": color } as CSSProperties} aria-hidden="true">
      <Icon size={pixel[size]} />
    </span>
  );
}

function glyph(item: Pick<Item, "category" | "equipment_kind">) {
  switch (item.category) {
    case "food":
      return [Wheat, "var(--lamp)"] as const;
    case "medicine":
      return [Pill, "var(--coral)"] as const;
    case "light":
      return [Lightbulb, "var(--lamp)"] as const;
    case "plant":
      return [Sprout, "var(--seagrass)"] as const;
    case "toy":
      return [Gamepad2, "var(--rarity-epic)"] as const;
    case "egg":
      return [Egg, "var(--rarity-rare)"] as const;
    case "equipment":
      if (item.equipment_kind === "filter") return [Filter, "var(--tide)"] as const;
      if (item.equipment_kind === "heater") return [Thermometer, "var(--coral)"] as const;
      if (item.equipment_kind === "air_pump") return [Wind, "var(--tide)"] as const;
      if (item.equipment_kind === "tank") return [Package, "var(--tide)"] as const;
      return [Fan, "var(--tide)"] as const;
    default:
      return [Package, "var(--mist)"] as const;
  }
}
