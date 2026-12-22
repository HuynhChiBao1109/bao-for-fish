/**
 * Geometry for the eight body shapes, drawn on a 200 × 120 canvas with the
 * fish facing right (nose near x = 170). Each species has one body shape;
 * genes then pick the tail kind, pattern and colours.
 */
import type { BodyShape, FinKind } from "../api/types";

export type Shape = {
  /** Body silhouette. Patterns and shading are clipped to it. */
  body: string;
  /** Where the tail joins the body, and how large the tail is. */
  tail: [number, number];
  tailScale: number;
  /** cx, cy, radius */
  eye: [number, number, number];
  dorsal: string;
  ventral: string;
  pectoral: string;
  /** Pivot for the pectoral fin's flutter. */
  pectoralPivot: [number, number];
  /** Thin stroked details: barbels on koi and dragonfish, feelers on angelfish. */
  whiskers?: string[];
};

export const SHAPES: Record<BodyShape, Shape> = {
  guppy: {
    body: "M168 60C162 47 144 40 122 41C102 42 86 50 78 60C86 70 102 78 122 79C144 80 162 73 168 60Z",
    tail: [80, 60],
    tailScale: 1.2,
    eye: [150, 55, 6],
    dorsal: "M130 42C124 26 106 22 96 30C104 33 108 39 110 44Z",
    ventral: "M120 78C116 90 106 94 98 90C104 86 108 82 110 77Z",
    pectoral: "M136 64C128 66 120 74 122 80C130 78 136 72 138 66Z",
    pectoralPivot: [137, 65],
  },
  tetra: {
    body: "M170 60C162 44 142 35 118 36C96 37 78 48 68 60C78 72 96 83 118 84C142 85 162 76 170 60Z",
    tail: [70, 60],
    tailScale: 0.9,
    eye: [151, 54, 6.5],
    dorsal: "M128 37C124 22 110 18 102 24C108 28 110 34 112 38Z",
    ventral: "M118 83C112 96 100 98 94 92C102 90 106 86 108 82Z",
    pectoral: "M134 64C126 66 120 73 121 79C129 77 134 71 136 66Z",
    pectoralPivot: [135, 65],
  },
  betta: {
    body: "M170 60C164 48 146 42 124 43C104 44 90 51 82 60C90 69 104 76 124 77C146 78 164 72 170 60Z",
    tail: [86, 60],
    tailScale: 1.3,
    eye: [152, 56, 5.5],
    dorsal: "M136 44C132 16 102 8 80 24C94 28 102 38 106 46Z",
    ventral: "M138 76C136 104 106 112 82 96C96 92 104 84 108 76Z",
    pectoral: "M140 64C130 68 124 80 128 88C136 82 142 74 142 66Z",
    pectoralPivot: [141, 65],
  },
  angel: {
    body: "M166 60C158 42 142 28 122 28C104 28 90 44 84 60C90 76 104 92 122 92C142 92 158 78 166 60Z",
    tail: [87, 60],
    tailScale: 0.95,
    eye: [148, 54, 6],
    dorsal: "M134 31C128 10 108 3 90 7C102 13 108 23 110 32Z",
    ventral: "M134 89C128 110 108 117 90 113C102 107 108 97 110 88Z",
    pectoral: "M136 66C128 70 124 80 126 86C133 82 138 74 138 68Z",
    pectoralPivot: [137, 67],
    whiskers: ["M142 88C141 98 137 108 130 117", "M146 86C147 96 145 106 140 115"],
  },
  goldfish: {
    body: "M170 62C168 42 148 30 124 31C100 32 80 44 74 60C80 78 100 90 124 91C148 92 168 82 170 62Z",
    tail: [78, 60],
    tailScale: 1.25,
    eye: [152, 54, 7],
    dorsal: "M134 32C130 16 110 12 98 20C106 24 110 30 112 34Z",
    ventral: "M122 90C118 102 106 104 98 98C106 96 110 92 112 88Z",
    pectoral: "M138 68C128 70 122 80 124 86C132 84 138 76 140 70Z",
    pectoralPivot: [139, 69],
  },
  koi: {
    body: "M178 60C170 47 146 41 116 42C88 43 64 51 52 60C64 69 88 77 116 78C146 79 170 73 178 60Z",
    tail: [55, 60],
    tailScale: 1,
    eye: [160, 55, 5.5],
    dorsal: "M136 42C130 30 104 28 90 36C100 38 106 42 108 44Z",
    ventral: "M112 78C108 88 98 90 92 86C98 84 102 80 104 77Z",
    pectoral: "M144 66C134 68 126 78 128 84C138 82 144 74 146 68Z",
    pectoralPivot: [145, 67],
    whiskers: ["M174 64Q178 70 176 75", "M170 66Q173 72 170 77"],
  },
  discus: {
    body: "M162 60C160 34 142 18 118 18C94 18 76 36 74 60C76 84 94 102 118 102C142 102 160 86 162 60Z",
    tail: [77, 60],
    tailScale: 0.8,
    eye: [146, 50, 6.5],
    dorsal: "M150 29C134 5 98 5 82 31C100 20 132 18 150 29Z",
    ventral: "M150 91C134 115 98 115 82 89C100 100 132 102 150 91Z",
    pectoral: "M132 66C124 68 118 76 120 82C128 80 132 74 134 68Z",
    pectoralPivot: [133, 67],
  },
  arowana: {
    body: "M184 56C176 46 150 44 112 45C80 46 54 51 40 60C54 69 82 77 114 78C150 79 174 72 184 62C186 60 186 58 184 56Z",
    tail: [43, 60],
    tailScale: 0.72,
    eye: [168, 54, 5],
    dorsal: "M102 45C94 33 70 33 54 47C70 44 84 46 94 47Z",
    ventral: "M110 78C100 93 70 93 52 73C68 78 86 80 98 78Z",
    pectoral: "M150 66C140 70 134 82 138 90C146 86 152 76 152 68Z",
    pectoralPivot: [151, 67],
    whiskers: ["M185 57Q192 55 194 49", "M185 61Q192 63 194 69"],
  },
};

/** Tail outline for a fin kind, anchored at the body's tail joint. */
export function tailPath(kind: FinKind, [ax, ay]: [number, number], scale: number): string {
  const p = (dx: number, dy: number) => `${(ax + dx * scale).toFixed(1)} ${(ay + dy * scale).toFixed(1)}`;
  switch (kind) {
    case "round":
      return `M${p(5, 0)}C${p(-10, -22)} ${p(-34, -27)} ${p(-41, -5)}C${p(-42, -2)} ${p(-42, 2)} ${p(-41, 5)}C${p(-34, 27)} ${p(-10, 22)} ${p(5, 0)}Z`;
    case "fork":
      return `M${p(5, 0)}C${p(-8, -10)} ${p(-26, -26)} ${p(-45, -29)}C${p(-37, -14)} ${p(-31, -6)} ${p(-28, 0)}C${p(-31, 6)} ${p(-37, 14)} ${p(-45, 29)}C${p(-26, 26)} ${p(-8, 10)} ${p(5, 0)}Z`;
    case "veil":
      return `M${p(5, 0)}C${p(-14, -30)} ${p(-44, -39)} ${p(-58, -19)}C${p(-50, -14)} ${p(-46, -6)} ${p(-50, 0)}C${p(-46, 6)} ${p(-50, 14)} ${p(-58, 19)}C${p(-44, 39)} ${p(-14, 30)} ${p(5, 0)}Z`;
    case "spike":
      return `M${p(5, 0)}L${p(-48, -31)}C${p(-39, -16)} ${p(-34, -6)} ${p(-32, 0)}C${p(-34, 6)} ${p(-39, 16)} ${p(-48, 31)}Z`;
  }
}
