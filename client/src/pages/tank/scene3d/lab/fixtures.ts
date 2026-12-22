/** Made-up fish for the lab: every body shape, fin and pattern, in the game's own kind of colours. */
import type { BodyShape, DiseaseCode, FinKind, FishLook, PatternKind } from "../../../../api/types";
import type { Mood } from "../../swim";
import type { TankFish } from "../view";

type Sample = { name: string; look: FishLook; size: number; mood: Mood; fry?: boolean; disease?: DiseaseCode };

const look = (body: BodyShape, pattern: PatternKind, fin: FinKind, primary: string, secondary: string, accent: string, shimmer = false): FishLook => ({ body, pattern, fin, primary, secondary, accent, shimmer });

/** `size` is the sprite width in scene units, as `spriteUnits` would give for an adult of that species. */
export const SAMPLES: Sample[] = [
  { name: "Bao", look: look("guppy", "gradient", "veil", "#94e6c8", "#c6f1db", "#42f0c4", true), size: 205, mood: "lively" },
  { name: "Miso", look: look("betta", "plain", "veil", "#ff8fa3", "#ffe3ea", "#e2557b", true), size: 215, mood: "calm" },
  { name: "Pebble", look: look("tetra", "stripes", "fork", "#5fd3c4", "#e9fff9", "#2f9fb8"), size: 194, mood: "hungry" },
  { name: "Sunny", look: look("goldfish", "patches", "veil", "#ffb347", "#fff3d6", "#ff7d4d", true), size: 268, mood: "lively" },
  { name: "Nori", look: look("angel", "stripes", "spike", "#8fb8ff", "#eef4ff", "#5a7fe0"), size: 256, mood: "calm" },
  { name: "Ember", look: look("koi", "patches", "fork", "#f4f1ea", "#ff6b4a", "#ffb199", true), size: 340, mood: "calm" },
  { name: "Opal", look: look("discus", "spots", "round", "#c9a8ff", "#f5edff", "#9b6dff"), size: 268, mood: "skittish" },
  { name: "Dawn", look: look("arowana", "gradient", "round", "#e8c35a", "#fff4c2", "#b8862b", true), size: 400, mood: "lively" },
  { name: "Dot", look: look("guppy", "spots", "round", "#5fd3c4", "#fff3d6", "#2f9fb8"), size: 96, mood: "lively", fry: true },
  { name: "Rook", look: look("tetra", "plain", "fork", "#8fb8ff", "#e9fff9", "#5a7fe0"), size: 194, mood: "sick", disease: "ich" },
  { name: "Plum", look: look("betta", "gradient", "spike", "#7c5cff", "#ffd0f0", "#ff5ea8", true), size: 215, mood: "calm" },
  { name: "Yuzu", look: look("goldfish", "spots", "fork", "#ffd966", "#fffbe0", "#f2a93b"), size: 200, mood: "hungry" },
  { name: "Taro", look: look("angel", "plain", "veil", "#ffe9a8", "#3a3550", "#f2c14e"), size: 256, mood: "sick", disease: "fin_rot" },
  { name: "Moss", look: look("discus", "stripes", "round", "#3fbf8f", "#e2ffd8", "#1f8a70", true), size: 268, mood: "critical", disease: "bloat" },
];

/** The first `count` samples as fish in a tank that holds `count`. */
export function labFish(count: number): Array<TankFish & { name: string }> {
  const crowd = Math.min(1, Math.max(0.7, 1.1 - 0.014 * count));
  return SAMPLES.slice(0, Math.max(0, Math.min(SAMPLES.length, count))).map((sample, index) => ({
    id: index + 1,
    name: sample.name,
    look: sample.look,
    disease: sample.disease ?? null,
    spec: { id: index + 1, size: sample.size * crowd, mood: sample.mood, fry: sample.fry ?? false },
  }));
}
