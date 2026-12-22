/** Words and tones for fish states. Keep the product's vocabulary in one place. */
import type { ChainStatus, DiseaseCode, Fish, FishCondition, FishLocation, LifeStage, Rarity, Sex } from "../api/types";
import type { Tone } from "../lib/water";

export const rarityColor: Record<Rarity, string> = {
  common: "var(--rarity-common)",
  rare: "var(--rarity-rare)",
  epic: "var(--rarity-epic)",
  legendary: "var(--rarity-legendary)",
};

export const rarityLabel: Record<Rarity, string> = {
  common: "Common",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};

export const rarityOrder: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };

export const conditionLabel: Record<FishCondition, string> = {
  critical: "Critical",
  sick: "Sick",
  stressed: "Stressed",
  hungry: "Hungry",
  healthy: "Healthy",
  thriving: "Thriving",
};

export const conditionTone: Record<FishCondition, Tone> = {
  critical: "bad",
  sick: "bad",
  stressed: "warn",
  hungry: "warn",
  healthy: "good",
  thriving: "good",
};

/** Lower is worse; use to sort a roster so fish that need help come first. */
export const conditionOrder: Record<FishCondition, number> = {
  critical: 0,
  sick: 1,
  stressed: 2,
  hungry: 3,
  healthy: 4,
  thriving: 5,
};

export const stageLabel: Record<LifeStage, string> = {
  fry: "Fry",
  juvenile: "Juvenile",
  adult: "Adult",
};

export const sexLabel: Record<Sex, string> = {
  male: "Male",
  female: "Female",
};

export const diseaseLabel: Record<DiseaseCode, string> = {
  ich: "Ich",
  fin_rot: "Fin rot",
  bloat: "Bloat",
};

export const locationLabel: Record<FishLocation, string> = {
  tank: "Display tank",
  quarantine: "Quarantine",
  market: "On the market",
};

export const chainLabel: Record<ChainStatus, string> = {
  offchain: "Off-chain",
  pending: "Mint pending",
  minted: "On-chain",
};

/** One plain sentence about how a fish is doing, e.g. for the care console. */
export function conditionSentence(fish: Fish): string {
  switch (fish.condition) {
    case "critical":
      return `${fish.name} is in critical condition and needs help now.`;
    case "sick":
      return fish.disease ? `${fish.name} has ${diseaseLabel[fish.disease].toLowerCase()} and needs treatment.` : `${fish.name} is sick.`;
    case "stressed":
      return `${fish.name} is stressed. Check the water and spend some time together.`;
    case "hungry":
      return `${fish.name} is hungry.`;
    case "thriving":
      return `${fish.name} is thriving.`;
    default:
      return `${fish.name} is doing well.`;
  }
}

/** Can this fish be fed, played with or treated right now? */
export function canCareFor(fish: Fish): boolean {
  return fish.location !== "market";
}
