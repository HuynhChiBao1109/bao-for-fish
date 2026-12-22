/**
 * Reading a tank: turns raw water values into a verdict, one sentence of
 * advice and the single thing worth doing first. Advice only names actions
 * that exist in the game.
 */
import type { Tank, WaterParams, WaterRange, WaterReading } from "../../api/types";
import { describeReading, rangeTone, waterStatusLabel } from "../../lib/water";
import type { Tone } from "../../lib/water";
import { levelTone } from "../../ui/helpers";

export type Param = keyof WaterParams;

/** What the advice asks the keeper to do; drives the main button of the page. */
export type CareAction = "change25" | "change50" | "clean" | "heater" | "light" | "supplies" | "stocking" | "wait";

export type Advice = {
  text: string;
  action: CareAction;
};

export type Assessment = {
  range: WaterRange;
  value: number;
  /** good, warn or bad, from the safe band. */
  tone: Tone;
  direction: "low" | "high" | null;
  verdict: string;
  advice: Advice | null;
  /** 0 inside the ideal band, 1 at the warn limit, more beyond it. */
  severity: number;
};

/** The three readings that form the nitrogen cycle, in the order waste moves through them. */
export const NITROGEN: ReadonlyArray<Param> = ["ammonia", "nitrite", "nitrate"];

/** Without a heater the water follows the room. */
export const ROOM_TEMPERATURE = 22;

export function isOverstocked(tank: Tank): boolean {
  return tank.bioload > 100;
}

/** A filter below "good" condition no longer works at full strength. */
export function isFilterClogged(tank: Tank): boolean {
  return levelTone(tank.equipment.filter_condition) !== "good";
}

function severityOf(value: number, range: WaterRange): number {
  if (value < range.ideal_min) {
    const span = range.ideal_min - range.warn_min;
    return span > 0 ? (range.ideal_min - value) / span : 2;
  }
  if (value > range.ideal_max) {
    const span = range.warn_max - range.ideal_max;
    return span > 0 ? (value - range.ideal_max) / span : 2;
  }
  return 0;
}

function degrees(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} °C`;
}

function adviceFor(range: WaterRange, direction: "low" | "high", danger: boolean, tank: Tank): Advice {
  const { equipment } = tank;
  const clogged = isFilterClogged(tank);
  const crowded = isOverstocked(tank);
  const change: CareAction = danger ? "change50" : "change25";
  const share = danger ? "50%" : "25%";

  switch (range.param) {
    case "temperature":
      if (direction === "low") {
        if (equipment.heater_level === 0) {
          return { action: "supplies", text: `Without a heater the water stays at room temperature, ${degrees(ROOM_TEMPERATURE)}: add one from supplies.` };
        }
        if (equipment.target_temperature < range.ideal_min) {
          return { action: "heater", text: `Raise the heater target to at least ${degrees(range.ideal_min)} under Equipment.` };
        }
        return { action: "wait", text: `The heater is warming the water toward ${degrees(equipment.target_temperature)}; if it stalls, upgrade the heater in supplies.` };
      }
      if (equipment.heater_level > 0 && equipment.target_temperature > range.ideal_max) {
        return { action: "heater", text: `Lower the heater target to ${degrees(range.ideal_max)} or less under Equipment.` };
      }
      return { action: "change25", text: "Change 25% of the water: fresh water comes in cooler." };

    case "ph":
      if (direction === "low") {
        return { action: change, text: `Nitrate build-up turns the water acidic: change ${share} of the water to lift the pH.` };
      }
      return { action: change, text: `Change ${share} of the water to bring the pH back toward neutral.` };

    case "ammonia":
      if (danger) {
        const after = clogged ? "clean the filter" : crowded ? "move fish out of the crowded tank" : "feed less until it settles";
        return { action: "change50", text: `Change 50% of the water now, then ${after}.` };
      }
      if (clogged) return { action: "clean", text: "The filter is clogged and cannot convert the waste: clean it, then change 25% of the water." };
      if (crowded) return { action: "change25", text: "The tank is overstocked: change 25% of the water, then move fish out or upgrade the filter in supplies." };
      return { action: "change25", text: "Change 25% of the water and feed less; if it keeps climbing, upgrade the filter in supplies." };

    case "nitrite":
      if (danger) {
        const after = clogged ? "clean the filter so it can finish converting it" : equipment.filter_level < 3 ? "upgrade the filter in supplies" : "feed less until it settles";
        return { action: "change50", text: `Change 50% of the water now, then ${after}.` };
      }
      if (clogged) return { action: "clean", text: "The filter is too clogged to finish converting nitrite: clean it, then change 25% of the water." };
      if (equipment.filter_level < 3) return { action: "change25", text: "Change 25% of the water; a stronger filter from supplies converts nitrite faster." };
      return { action: "change25", text: "Change 25% of the water and feed less for a while." };

    case "nitrate":
      return { action: change, text: `Change ${share} of the water: nothing else removes nitrate.` };

    case "oxygen":
      if (direction === "high") return { action: "wait", text: "Nothing to do: oxygen settles by itself." };
      if (crowded) return { action: "stocking", text: "The tank is overstocked: move fish out, or fit a stronger air pump from supplies." };
      if (equipment.air_pump_level < 2) {
        const pump = equipment.air_pump_level === 0 ? "Add an air pump from supplies" : "Upgrade the air pump in supplies";
        return { action: "supplies", text: equipment.light_on ? `${pump}.` : `${pump}; switching the light on also lets the plants add oxygen.` };
      }
      if (!equipment.light_on) return { action: "light", text: "Switch the light on so the plants add oxygen." };
      return { action: "stocking", text: "The air pump is already at full strength: move some fish out." };

    case "clarity":
      if (direction === "high") return { action: "wait", text: "Nothing to do: the water is clear." };
      if (clogged) return { action: "clean", text: `Clean the filter, then change ${share} of the water to clear it.` };
      return { action: change, text: `Change ${share} of the water to clear it.` };

    default:
      return { action: change, text: `Change ${share} of the water.` };
  }
}

/** One assessment per water range, in catalog order. */
export function assessWater(tank: Tank, ranges: ReadonlyArray<WaterRange>): Assessment[] {
  return ranges.map((range) => {
    const value = tank.water[range.param];
    const tone = rangeTone(value, range);
    const direction = tone === "good" ? null : value < range.ideal_min ? "low" : "high";
    return {
      range,
      value,
      tone,
      direction,
      verdict: describeReading(value, range),
      advice: direction ? adviceFor(range, direction, tone === "bad", tank) : null,
      severity: severityOf(value, range),
    };
  });
}

export type ReadingBlock = {
  /** True for a run of nitrogen-cycle readings, which are shown as one chain. */
  cycle: boolean;
  entries: Assessment[];
};

/** Catalog order, with neighbouring ammonia, nitrite and nitrate readings kept together. */
export function groupReadings(assessments: ReadonlyArray<Assessment>): ReadingBlock[] {
  const blocks: ReadingBlock[] = [];
  for (const entry of assessments) {
    const cycle = NITROGEN.includes(entry.range.param);
    const previous = blocks[blocks.length - 1];
    if (cycle && previous?.cycle) previous.entries.push(entry);
    else blocks.push({ cycle, entries: [entry] });
  }
  return blocks;
}

/** The reading that most needs attention, or null when every reading is ideal. */
export function worstAssessment(assessments: ReadonlyArray<Assessment>): Assessment | null {
  let worst: Assessment | null = null;
  for (const entry of assessments) {
    if (entry.severity > 0 && (!worst || entry.severity > worst.severity)) worst = entry;
  }
  return worst;
}

export type Focus = {
  /** One or two sentences for the page lede. */
  sentence: string;
  /** Which care button is the main action right now. */
  action: CareAction | "test";
  param: Param | null;
};

/** The single most important thing to do, phrased for the lede. */
export function findFocus(tank: Tank, assessments: ReadonlyArray<Assessment>): Focus {
  const worst = worstAssessment(assessments);
  if (worst?.advice) {
    return { sentence: `${worst.verdict} ${worst.advice.text}`, action: worst.advice.action, param: worst.range.param };
  }
  if (isFilterClogged(tank)) {
    return { sentence: "Every reading is in its ideal range, but the filter is clogging: clean it before waste builds up.", action: "clean", param: null };
  }
  if (isOverstocked(tank)) {
    return { sentence: "Every reading is in its ideal range, but the tank is overstocked and will not stay clean for long.", action: "stocking", param: null };
  }
  return { sentence: "Every reading is in its ideal range. Nothing needs doing right now.", action: "test", param: null };
}

export function waterLede(tank: Tank, focus: Focus): string {
  const { water } = tank;
  return `Water is ${waterStatusLabel(water.status).toLowerCase()}, score ${Math.round(water.score)} of 100. ${focus.sentence}`;
}

/** "Ideal", "A little high", "Dangerously low" — the verdict without the parameter name. */
export function verdictWords(value: number, range: WaterRange): string {
  const tone = rangeTone(value, range);
  if (tone === "good") return "In the ideal range";
  const direction = value < range.ideal_min ? "low" : "high";
  return tone === "warn" ? `A little ${direction}` : `Dangerously ${direction}`;
}

const sourceText: Record<WaterReading["source"], string> = {
  auto: "Automatic",
  test: "Your test",
  water_change: "Water change",
};

export function sourceLabel(source: WaterReading["source"]): string {
  return sourceText[source];
}

/** "ppm", "°C" or nothing, with the leading space included. */
export function unitSuffix(range: WaterRange): string {
  return range.unit ? ` ${range.unit}` : "";
}
