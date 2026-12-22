/** Clock maths and wording for the hatchery. */
import type { Egg, Fish } from "../../api/types";
import { diseaseLabel, stageLabel } from "../../fish/labels";
import { clamp, formatDuration } from "../../lib/format";

/**
 * Seconds until an egg hatches. The server says how long was left when the
 * snapshot was taken; the client only subtracts the time that has passed
 * since that snapshot arrived, so its own clock setting never matters.
 */
export function eggSecondsLeft(egg: Egg, snapshotArrivedAt: number, now: number): number {
  if (egg.ready) return 0;
  const elapsed = Math.max(0, (now - snapshotArrivedAt) / 1000);
  return Math.max(0, egg.seconds_remaining - elapsed);
}

/** 0–100, moving between snapshots. Never runs behind what the server last reported. */
export function eggProgress(egg: Egg, secondsLeft: number): number {
  if (egg.ready || secondsLeft <= 0) return 100;
  const total = (Date.parse(egg.hatch_at) - Date.parse(egg.laid_at)) / 1000;
  if (!(total > 0)) return clamp(egg.progress, 0, 100);
  return clamp(100 * (1 - secondsLeft / total), clamp(egg.progress, 0, 100), 100);
}

/** Like formatDuration, but keeps the seconds once less than an hour is left. */
export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  if (seconds < 60 || seconds >= 3600) return formatDuration(seconds);
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

/** 0–1 chance as a percentage: "62%", "2.5%", "<0.1%". */
export function formatChance(chance: number): string {
  const percent = clamp(chance, 0, 1) * 100;
  if (percent === 0) return "0%";
  if (percent < 0.1) return "<0.1%";
  if (percent < 10) return `${Number(percent.toFixed(1))}%`;
  return `${Math.round(percent)}%`;
}

/** Fish that could be a parent today: grown up and living with the keeper. */
export function isBreedingAdult(fish: Fish): boolean {
  return fish.stage === "adult" && fish.location !== "market";
}

/**
 * The obvious reasons a fish cannot fill a breeding slot, checked before
 * asking the server. Undefined means the fish can be chosen.
 */
export function pairBlocker(fish: Fish, other: Fish | undefined): string | undefined {
  if (other && fish.id === other.id) return "Already chosen as the other parent";
  if (fish.location === "market") return "On the market";
  if (fish.stage !== "adult") return `Still a ${stageLabel[fish.stage].toLowerCase()}`;
  if (fish.disease) return `Has ${diseaseLabel[fish.disease].toLowerCase()}, treat it first`;
  if (other && fish.sex === other.sex) return `Same sex as ${other.name}`;
  return undefined;
}

/** Fish that can be chosen come first, then by name. */
export function pickerOrder(list: Fish[], other: Fish | undefined): Fish[] {
  return [...list].sort((a, b) => Number(Boolean(pairBlocker(a, other))) - Number(Boolean(pairBlocker(b, other))) || a.name.localeCompare(b.name) || a.id - b.id);
}

export function hatcheryLede(eggs: Egg[]): string {
  if (eggs.length === 0) return "No eggs are incubating. Pair two adult fish or buy an egg to start one.";
  const ready = eggs.filter((egg) => egg.ready).length;
  const count = `${eggs.length} ${eggs.length === 1 ? "egg" : "eggs"} incubating`;
  if (ready === 0) return `${count}, none ready to hatch yet.`;
  if (ready === eggs.length) return eggs.length === 1 ? "1 egg incubating, and it is ready to hatch." : `${count}, all ready to hatch.`;
  return `${count}, ${ready} ready to hatch.`;
}
