/** The demo looks the kit page and its fish gallery draw: one palette per body shape. */
import type { BodyShape, FinKind, FishLook, PatternKind } from "../../api/types";

export const bodies: BodyShape[] = ["guppy", "tetra", "betta", "angel", "goldfish", "koi", "discus", "arowana"];
export const fins: FinKind[] = ["round", "fork", "veil", "spike"];
export const patterns: PatternKind[] = ["plain", "stripes", "spots", "patches", "gradient"];
/** Primary, secondary, accent. */
export const palettes: Array<[string, string, string]> = [
  ["#ffb347", "#fff3d6", "#ff7d4d"],
  ["#5fd3c4", "#e9fff9", "#2f9fb8"],
  ["#ff8fa3", "#ffe3ea", "#e2557b"],
  ["#8fb8ff", "#eef4ff", "#5a7fe0"],
  ["#ffd966", "#fffbe0", "#f2a93b"],
  ["#f4f1ea", "#ff6b4a", "#ffb199"],
  ["#c9a8ff", "#f5edff", "#9b6dff"],
  ["#e8c35a", "#fff4c2", "#b8862b"],
];

export function look(index: number, overrides: Partial<FishLook> = {}): FishLook {
  const [primary, secondary, accent] = palettes[index % palettes.length];
  return { body: bodies[index % bodies.length], fin: fins[index % fins.length], pattern: patterns[index % patterns.length], primary, secondary, accent, shimmer: index % 3 === 0, ...overrides };
}
