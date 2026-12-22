/** Pure scale and tick maths for the water history chart. */
import type { WaterRange } from "../../api/types";

export type Domain = readonly [number, number];

export type TimeTick = {
  at: number;
  label: string;
  /** True when the tick starts a new day and shows a date instead of a time. */
  day: boolean;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const TIME_STEPS = [5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 5 * DAY, 7 * DAY, 14 * DAY];

const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const hourFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric" });
const clockFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

function clockLabel(date: Date): string {
  return date.getMinutes() === 0 ? hourFormat.format(date) : clockFormat.format(date);
}

function startOfDay(time: number): Date {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * The value axis always shows the ideal band and both danger limits, grows to
 * fit the data, and never runs past the ends of the parameter's gauge.
 */
export function valueDomain(values: ReadonlyArray<number>, range: WaterRange): Domain {
  let low = Math.min(range.ideal_min, range.warn_min, ...values);
  let high = Math.max(range.ideal_max, range.warn_max, ...values);
  if (high - low <= 0) high = low + 1;
  // Enough headroom for a limit's label between the limit and the edge of the plot.
  const pad = (high - low) * 0.11;
  low = Math.max(Math.min(range.scale_min, ...values), low - pad);
  high = Math.min(Math.max(range.scale_max, ...values), high + pad);
  return [low, high];
}

/** How many decimals a tick step needs: 5 → 0, 0.5 → 1, 0.25 → 2. */
export function stepDecimals(step: number): number {
  for (let digits = 0; digits < 4; digits += 1) {
    const scaled = step * 10 ** digits;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return digits;
  }
  return 4;
}

/** Round, evenly spaced ticks inside the domain. */
export function valueTicks(domain: Domain, target = 4): { ticks: number[]; decimals: number } {
  const [low, high] = domain;
  const rough = (high - low) / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normal = rough / magnitude;
  const nice = normal < 1.5 ? 1 : normal < 2.25 ? 2 : normal < 3.5 ? 2.5 : normal < 7.5 ? 5 : 10;
  const step = nice * magnitude;
  const decimals = stepDecimals(step);
  const ticks: number[] = [];
  for (let index = Math.ceil(low / step - 1e-9); index * step <= high + step * 1e-9; index += 1) {
    ticks.push(Number((index * step).toFixed(decimals)));
  }
  return { ticks, decimals };
}

/** Ticks on local clock boundaries: whole hours inside a day, midnights across days. */
export function timeTicks(start: number, end: number, maxCount: number): TimeTick[] {
  const span = end - start;
  if (span <= 0) return [];
  const limit = Math.max(2, maxCount);
  const step = TIME_STEPS.find((candidate) => span / candidate <= limit) ?? TIME_STEPS[TIME_STEPS.length - 1];
  const ticks: TimeTick[] = [];

  if (step >= DAY) {
    const days = Math.round(step / DAY);
    const cursor = startOfDay(start);
    if (cursor.getTime() < start) cursor.setDate(cursor.getDate() + 1);
    while (cursor.getTime() <= end) {
      ticks.push({ at: cursor.getTime(), label: dayFormat.format(cursor), day: true });
      cursor.setDate(cursor.getDate() + days);
    }
  } else {
    const origin = startOfDay(start).getTime();
    for (let at = origin + Math.ceil((start - origin) / step) * step; at <= end; at += step) {
      const date = new Date(at);
      const midnight = date.getHours() === 0 && date.getMinutes() === 0;
      ticks.push({ at, label: midnight ? dayFormat.format(date) : clockLabel(date), day: midnight });
    }
  }

  if (ticks.length >= 2) return ticks;
  // A span too short for round ticks: label its two ends.
  return [
    { at: start, label: clockFormat.format(new Date(start)), day: false },
    { at: end, label: clockFormat.format(new Date(end)), day: false },
  ];
}

/** Index of the time closest to `time`; `times` must be ascending. */
export function nearestIndex(times: ReadonlyArray<number>, time: number): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < times.length; index += 1) {
    const distance = Math.abs(times[index] - time);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * A gap is "long" when it is far wider than the usual spacing of the log, e.g.
 * the days a keeper was away. The line is drawn faintly across it so a long
 * absence does not read as a measured trend.
 */
export function longGapThreshold(times: ReadonlyArray<number>): number {
  if (times.length < 4) return Infinity;
  const gaps: number[] = [];
  for (let index = 1; index < times.length; index += 1) gaps.push(times[index] - times[index - 1]);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return Math.max(4 * median, 6 * HOUR);
}

/**
 * Whether the drawn line passes through a pixel box. Used to keep an inline
 * label off the series: `pixels` are the plotted points, left to right.
 */
export function lineCrossesBox(
  pixels: ReadonlyArray<readonly [number, number]>,
  box: { left: number; right: number; top: number; bottom: number },
): boolean {
  if (pixels.length === 1) {
    const [px, py] = pixels[0];
    return px >= box.left && px <= box.right && py >= box.top && py <= box.bottom;
  }
  for (let index = 1; index < pixels.length; index += 1) {
    const [x0, y0] = pixels[index - 1];
    const [x1, y1] = pixels[index];
    if (x1 < box.left || x0 > box.right) continue;
    // Clip the segment to the box's horizontal extent, then compare heights.
    const vertical = x1 === x0;
    const at = (px: number) => y0 + ((px - x0) / (x1 - x0)) * (y1 - y0);
    const from = vertical ? y0 : at(Math.max(x0, box.left));
    const to = vertical ? y1 : at(Math.min(x1, box.right));
    if (Math.max(from, to) >= box.top && Math.min(from, to) <= box.bottom) return true;
  }
  return false;
}
