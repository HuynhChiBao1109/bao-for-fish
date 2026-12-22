import type { WaterRange } from "../api/types";
import { clamp } from "../lib/format";
import type { Tone } from "../lib/water";

/** Join class names, skipping falsy parts. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** Tone for a 0–100 "higher is better" value (fullness, health, filter condition, ...). */
export function levelTone(value: number): Tone {
  if (value >= 60) return "good";
  if (value >= 35) return "warn";
  return "bad";
}

/**
 * Position of a value on a gauge, 0–1. Parameters where "zero is ideal"
 * (ammonia, nitrite, nitrate) use a square-root scale so the safe band near
 * zero stays readable.
 */
export function gaugePosition(value: number, range: WaterRange): number {
  const span = range.scale_max - range.scale_min;
  if (span <= 0) return 0;
  const linear = clamp((value - range.scale_min) / span, 0, 1);
  return range.ideal_min <= range.scale_min ? Math.sqrt(linear) : linear;
}
