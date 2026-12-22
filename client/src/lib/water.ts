import type { WaterParams, WaterRange, WaterStatus } from "../api/types";

/** Shared tone vocabulary: every status colour in the app maps to one of these. */
export type Tone = "good" | "warn" | "bad" | "info" | "neutral";

/**
 * Where a reading sits relative to its safe band.
 * good = inside the ideal band, bad = outside the warn band, warn = in between.
 */
export function rangeTone(value: number, range: WaterRange): Tone {
  if (value >= range.ideal_min && value <= range.ideal_max) return "good";
  if (value < range.warn_min || value > range.warn_max) return "bad";
  return "warn";
}

export function waterStatusTone(status: WaterStatus): Tone {
  if (status === "pristine" || status === "good") return "good";
  if (status === "fair") return "warn";
  return "bad";
}

const waterStatusText: Record<WaterStatus, string> = {
  pristine: "Pristine",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
  toxic: "Toxic",
};

export function waterStatusLabel(status: WaterStatus): string {
  return waterStatusText[status];
}

const decimals: Record<keyof WaterParams, number> = {
  temperature: 1,
  ph: 1,
  ammonia: 2,
  nitrite: 2,
  nitrate: 0,
  oxygen: 0,
  clarity: 0,
};

/** "26.4", "7.2", "0.05" — the right precision for each parameter. */
export function formatParam(param: keyof WaterParams, value: number): string {
  return value.toFixed(decimals[param]);
}

/** Short labels for tight spaces such as the vitals strip. */
export const paramShortLabel: Record<keyof WaterParams, string> = {
  temperature: "Temp",
  ph: "pH",
  ammonia: "NH₃",
  nitrite: "NO₂",
  nitrate: "NO₃",
  oxygen: "O₂",
  clarity: "Clarity",
};

/** One plain sentence about a reading, for tooltips and the water lab. */
export function describeReading(value: number, range: WaterRange): string {
  const tone = rangeTone(value, range);
  if (tone === "good") return `${range.label} is in the ideal range.`;
  const direction = value < range.ideal_min ? "low" : "high";
  if (tone === "warn") return `${range.label} is a little ${direction}.`;
  return `${range.label} is dangerously ${direction}.`;
}
