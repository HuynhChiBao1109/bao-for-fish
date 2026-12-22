import * as api from "../api/client";
import type { Fish, FishLocation, InventoryEntry } from "../api/types";
import { useAct, useGame, useStock } from "../state/store";

export type Care = {
  /** Foods and medicines the keeper has in stock right now. */
  foods: InventoryEntry[];
  medicines: InventoryEntry[];
  /** The medicine in stock that cures this fish's disease, if any. */
  cure: InventoryEntry | undefined;
  /** False for fish listed on the market. */
  available: boolean;
  /** Which action is running for this fish: "feed" | "play" | "treat" | "move" | "rename" | null. */
  pending: string | null;
  /** True while any keeper action is running (buttons should be disabled). */
  locked: boolean;
  feed: (foodCode: string) => Promise<boolean>;
  play: () => Promise<boolean>;
  treat: (medicineCode: string) => Promise<boolean>;
  move: (location: Exclude<FishLocation, "market">) => Promise<boolean>;
  rename: (name: string) => Promise<boolean>;
};

/**
 * Everything a care console needs for one fish. The tank page and the fish
 * profile both use this, so feeding behaves the same everywhere.
 */
export function useCare(fish: Fish | undefined): Care {
  const act = useAct();
  const busy = useGame((state) => state.busy);
  const foods = useStock("food");
  const medicines = useStock("medicine");
  const id = fish?.id ?? 0;

  const run = async (action: string, call: () => ReturnType<typeof api.playWithFish>) => {
    if (!fish) return false;
    return (await act(`${action}:${id}`, call)) !== null;
  };

  const pending = busy && busy.endsWith(`:${id}`) ? busy.slice(0, busy.lastIndexOf(":")) : null;

  return {
    foods,
    medicines,
    cure: fish?.disease ? medicines.find((entry) => entry.item.cures === fish.disease) : undefined,
    available: Boolean(fish) && fish?.location !== "market",
    pending,
    locked: busy !== null,
    feed: (foodCode) => run("feed", () => api.feedFish(id, foodCode)),
    play: () => run("play", () => api.playWithFish(id)),
    treat: (medicineCode) => run("treat", () => api.treatFish(id, medicineCode)),
    move: (location) => run("move", () => api.moveFish(id, location)),
    rename: (name) => run("rename", () => api.renameFish(id, name)),
  };
}
