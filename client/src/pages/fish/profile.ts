/** Derived facts and wording for the fish profile. */
import type { Fish, JournalKind, LifeStage, Species, TankWater, WaterRange } from "../../api/types";
import { formatParam } from "../../lib/water";
import type { Tone } from "../../lib/water";

const XP_PER_LEVEL = 100;

/** A fish gains a level every 100 XP: level = 1 + floor(xp / 100). */
export function levelProgress(xp: number): { into: number; needed: number } {
  const safe = Math.max(0, Math.floor(xp));
  return { into: safe % XP_PER_LEVEL, needed: XP_PER_LEVEL };
}

export function nextStage(stage: LifeStage): LifeStage | null {
  if (stage === "fry") return "juvenile";
  if (stage === "juvenile") return "adult";
  return null;
}

/** 24 stays "24", 6.5 stays "6.5". */
function plain(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export type WaterFit = {
  tone: "good" | "warn";
  /** One finished sentence. */
  sentence: string;
  /** What the species prefers, e.g. "24–28 °C". */
  preferred: string;
  /** The tank's reading, e.g. "26.4 °C". */
  reading: string;
  /** The species' band on the game's scale for this reading, for a gauge. Null when the catalog has no scale. */
  range: WaterRange | null;
  value: number;
};

function gaugeRange(base: WaterRange | undefined, min: number, max: number): WaterRange | null {
  if (!base) return null;
  const scaleMin = Math.min(base.scale_min, min);
  const scaleMax = Math.max(base.scale_max, max);
  // Outside the preferred band is a caution, never a danger: the water lab judges danger.
  return { ...base, ideal_min: min, ideal_max: max, warn_min: scaleMin, warn_max: scaleMax, scale_min: scaleMin, scale_max: scaleMax };
}

export function temperatureFit(species: Species, water: TankWater, ranges: WaterRange[]): WaterFit {
  const value = water.temperature;
  const reading = `${formatParam("temperature", value)} °C`;
  const preferred = `${plain(species.temp_min)}–${plain(species.temp_max)} °C`;
  const range = gaugeRange(
    ranges.find((entry) => entry.param === "temperature"),
    species.temp_min,
    species.temp_max,
  );
  if (value < species.temp_min) {
    return { tone: "warn", sentence: `The tank is ${plain(round1(species.temp_min - value))} °C colder than this species likes.`, preferred, reading, range, value };
  }
  if (value > species.temp_max) {
    return { tone: "warn", sentence: `The tank is ${plain(round1(value - species.temp_max))} °C warmer than this species likes.`, preferred, reading, range, value };
  }
  return { tone: "good", sentence: "The tank's temperature suits this species.", preferred, reading, range, value };
}

export function phFit(species: Species, water: TankWater, ranges: WaterRange[]): WaterFit {
  const value = water.ph;
  const reading = formatParam("ph", value);
  const preferred = `${plain(species.ph_min)}–${plain(species.ph_max)}`;
  const range = gaugeRange(
    ranges.find((entry) => entry.param === "ph"),
    species.ph_min,
    species.ph_max,
  );
  if (value < species.ph_min) {
    return { tone: "warn", sentence: "The tank's water is more acidic than this species likes.", preferred, reading, range, value };
  }
  if (value > species.ph_max) {
    return { tone: "warn", sentence: "The tank's water is more alkaline than this species likes.", preferred, reading, range, value };
  }
  return { tone: "good", sentence: "The tank's pH suits this species.", preferred, reading, range, value };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Colour of a history entry's marker: what kind of moment it was. */
export function journalTone(kind: JournalKind): Tone {
  switch (kind) {
    case "disease":
      return "bad";
    case "recovery":
    case "growth":
    case "level_up":
    case "hatch":
      return "good";
    case "mint":
    case "transfer":
      return "info";
    case "purchase":
    case "listing":
    case "sale":
    case "adoption":
    case "reward":
    case "achievement":
      return "warn";
    default:
      return "neutral";
  }
}

/** Why this fish cannot breed right now, or null when nothing local stands in the way. */
export type BreedingState =
  | { kind: "growing" }
  | { kind: "listed" }
  | { kind: "sick" }
  | { kind: "resting"; secondsLeft: number }
  | { kind: "ready" };

export function breedingState(fish: Fish, now: number): BreedingState {
  if (fish.stage !== "adult") return { kind: "growing" };
  if (fish.location === "market") return { kind: "listed" };
  if (fish.disease) return { kind: "sick" };
  const readyAt = fish.breed_ready_at ? Date.parse(fish.breed_ready_at) : 0;
  if (readyAt > now) return { kind: "resting", secondsLeft: (readyAt - now) / 1000 };
  return { kind: "ready" };
}
