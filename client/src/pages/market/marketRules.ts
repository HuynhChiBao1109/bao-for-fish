/** Market vocabulary and rules that more than one market component needs. */
import type { Fish, ListingSort, Rarity } from "../../api/types";

export const SORT_OPTIONS: ReadonlyArray<{ id: ListingSort; label: string }> = [
  { id: "newest", label: "Newest first" },
  { id: "price_asc", label: "Price, low to high" },
  { id: "price_desc", label: "Price, high to low" },
  { id: "rarity", label: "Rarity" },
];

export const RARITIES: ReadonlyArray<Rarity> = ["common", "rare", "epic", "legendary"];

export type SellBlock = "onchain" | "listed" | "only";

/** Why this fish cannot be put on the pearl market, or null when it can. */
export function sellBlock(fish: Fish, all: Fish[]): SellBlock | null {
  if (fish.chain.status !== "offchain") return "onchain";
  if (fish.location === "market") return "listed";
  // A keeper always keeps at least one fish in their care.
  if (all.filter((item) => item.location !== "market").length <= 1) return "only";
  return null;
}

/** One short line for pickers and rows. */
export const sellBlockLabel: Record<SellBlock, string> = {
  onchain: "On-chain fish are traded from your wallet",
  listed: "Already listed on the market",
  only: "Your only fish stays with you",
};

/** The same reasons as full sentences, for the price dialog. */
export function sellBlockSentence(block: SellBlock, fish: Fish): string {
  switch (block) {
    case "onchain":
      return `${fish.name} is ${fish.chain.status === "pending" ? "being minted" : "minted"} on-chain. On-chain fish are traded from your wallet, not for pearls.`;
    case "listed":
      return `${fish.name} is already listed. To change the price, remove the listing under My listings and list again.`;
    default:
      return `${fish.name} is the only fish in your care, and a keeper always keeps at least one. Adopt or hatch another fish first.`;
  }
}

/** The market's cut of a sale, in whole pearls. */
export function marketFee(price: number, feePercent: number): number {
  return Math.floor((price * feePercent) / 100);
}
