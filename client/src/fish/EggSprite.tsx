import { useId } from "react";

import type { Rarity } from "../api/types";
import { rarityColor } from "./labels";
import styles from "./fish.module.css";

type EggSpriteProps = {
  /** null = a mystery egg whose rarity is hidden until it hatches. */
  rarity: Rarity | null;
  /** 0–100; the embryo grows as the egg incubates. */
  progress: number;
  /** A ready egg wobbles. */
  ready?: boolean;
  /** Rendered width in px. */
  size?: number;
  className?: string;
};

/** A translucent fish egg. The embryo inside grows with incubation progress. */
export default function EggSprite({ rarity, progress, ready = false, size = 72, className }: EggSpriteProps) {
  const id = useId().replace(/:/g, "");
  const tint = rarity ? rarityColor[rarity] : "var(--mist)";
  const growth = Math.min(1, Math.max(0, progress / 100));
  const embryo = 5 + growth * 9;

  return (
    <svg className={[styles.egg, className].filter(Boolean).join(" ")} style={{ width: size }} viewBox="0 0 80 88" data-ready={ready} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-shell`} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#bff3ea" stopOpacity="0.5" />
          <stop offset="1" stopColor="#2fa7a6" stopOpacity="0.35" />
        </radialGradient>
      </defs>
      <ellipse cx="40" cy="82" rx="20" ry="4" fill="#04202b" opacity="0.35" />
      <g className={styles.eggShell}>
        <circle cx="40" cy="44" r="32" fill={`url(#${id}-shell)`} />
        <circle cx="40" cy="44" r="32" fill="none" stroke={tint} strokeWidth="2.5" opacity="0.9" />
        {/* Yolk, then the curled embryo with its eye. */}
        <circle cx="43" cy="49" r={10 + growth * 6} fill={tint} opacity="0.35" />
        <path d={`M${43 - embryo} 50a${embryo} ${embryo} 0 1 1 ${embryo} ${embryo}`} fill="none" stroke={tint} strokeWidth={3 + growth * 3} strokeLinecap="round" opacity={0.35 + growth * 0.65} />
        {growth > 0.3 && <circle cx={43 - embryo * 0.5} cy={48 - embryo * 0.75} r={1.4 + growth * 1.4} fill="#0a2732" />}
        <ellipse cx="29" cy="30" rx="7" ry="4" fill="#ffffff" opacity="0.6" transform="rotate(-32 29 30)" />
      </g>
    </svg>
  );
}
