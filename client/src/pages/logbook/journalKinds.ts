/** How journal entries are named, drawn and grouped. */
import {
  ArrowLeftRight,
  Award,
  ChevronsUp,
  Coins,
  Dna,
  Droplets,
  Egg,
  Filter,
  Fish,
  FlaskConical,
  Gamepad2,
  Gift,
  HeartPulse,
  Link2,
  Pill,
  Send,
  ShoppingBag,
  Sprout,
  Stethoscope,
  Tag,
  Utensils,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { JournalEntry, JournalKind } from "../../api/types";
import { formatDay } from "../../lib/format";
import type { Tone } from "../../lib/water";

export const kindIcon: Record<JournalKind, LucideIcon> = {
  feed: Utensils,
  play: Gamepad2,
  treat: Pill,
  move: ArrowLeftRight,
  water_change: Droplets,
  filter_clean: Filter,
  water_test: FlaskConical,
  disease: Stethoscope,
  recovery: HeartPulse,
  growth: Sprout,
  level_up: ChevronsUp,
  breed: Dna,
  hatch: Egg,
  purchase: ShoppingBag,
  listing: Tag,
  sale: Coins,
  adoption: Fish,
  mint: Link2,
  transfer: Send,
  reward: Gift,
  achievement: Award,
};

/** Read out by screen readers in place of the icon. */
export const kindLabel: Record<JournalKind, string> = {
  feed: "Feeding",
  play: "Play",
  treat: "Treatment",
  move: "Move",
  water_change: "Water change",
  filter_clean: "Filter cleaning",
  water_test: "Water test",
  disease: "Illness",
  recovery: "Recovery",
  growth: "Growth",
  level_up: "Level up",
  breed: "Pairing",
  hatch: "Hatching",
  purchase: "Purchase",
  listing: "Market listing",
  sale: "Sale",
  adoption: "Adoption",
  mint: "Mint",
  transfer: "Transfer",
  reward: "Reward",
  achievement: "Achievement",
};

/** Only kinds that carry a meaning get a colour; the rest stay neutral. */
export const kindTone: Partial<Record<JournalKind, Tone>> = {
  disease: "bad",
  recovery: "good",
  mint: "info",
  transfer: "info",
};

export type JournalTheme = "all" | "care" | "water" | "health" | "hatchery" | "trade" | "chain";

export const THEMES: ReadonlyArray<{ id: JournalTheme; label: string; kinds: ReadonlyArray<JournalKind> | null }> = [
  { id: "all", label: "Everything", kinds: null },
  { id: "care", label: "Care", kinds: ["feed", "play", "move"] },
  { id: "water", label: "Water", kinds: ["water_change", "filter_clean", "water_test"] },
  { id: "health", label: "Health", kinds: ["disease", "recovery", "treat", "growth", "level_up"] },
  { id: "hatchery", label: "Hatchery", kinds: ["breed", "hatch"] },
  { id: "trade", label: "Trade", kinds: ["purchase", "listing", "sale", "adoption", "reward", "achievement"] },
  { id: "chain", label: "On-chain", kinds: ["mint", "transfer"] },
];

export type JournalDay = { day: string; entries: JournalEntry[] };

/** Entries arrive newest first; keep that order and cut it into calendar days. */
export function groupByDay(entries: JournalEntry[]): JournalDay[] {
  const days: JournalDay[] = [];
  for (const entry of entries) {
    const day = formatDay(entry.created_at);
    const last = days[days.length - 1];
    if (last && last.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}
