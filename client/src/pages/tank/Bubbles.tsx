import type { CSSProperties } from "react";

import { seeded } from "./sceneryPaths";
import styles from "./stage.module.css";

type Bubble = {
  /** Horizontal position in percent of the scene. */
  x: number;
  /** Diameter and sideways drift in scene units. */
  size: number;
  drift: number;
  /** Seconds for one rise, and how far into it the bubble starts. */
  duration: number;
  offset: number;
};

function stream(seed: number, x: number, count: number, spread: number, size: [number, number], duration: [number, number]): Bubble[] {
  const random = seeded(seed);
  return Array.from({ length: count }, () => {
    const seconds = duration[0] + random() * (duration[1] - duration[0]);
    return {
      x: x + (random() - 0.5) * spread,
      size: size[0] + random() * (size[1] - size[0]),
      drift: (random() - 0.5) * 46,
      duration: seconds,
      offset: random(),
    };
  });
}

/** A few lazy bubbles here and there: the "bubbles" decor setting. */
const AMBIENT: Bubble[] = [...stream(3, 13.5, 4, 1.4, [8, 15], [9, 13]), ...stream(4, 48, 4, 1.6, [7, 13], [10, 14]), ...stream(5, 87.5, 4, 1.4, [8, 15], [9, 13])];

/** The column above the air stone; a stronger pump makes a denser, wider column. */
const COLUMN: Record<1 | 2, Bubble[]> = {
  1: [...stream(6, 35, 14, 2.2, [10, 24], [3.2, 4.8]), ...stream(9, 35, 8, 1.4, [5, 10], [2.8, 4])],
  2: [...stream(7, 35, 22, 3.6, [11, 28], [2.6, 4]), ...stream(8, 35.6, 14, 2.2, [5, 12], [2.4, 3.8])],
};

type BubblesProps = {
  /** Decor bubbles are switched on. */
  ambient: boolean;
  /** Air pump level: 0 none, 1 or 2. */
  pump: number;
};

/** Rising bubbles. Pure CSS animation; with reduced motion they hang still in the water. */
export default function Bubbles({ ambient, pump }: BubblesProps) {
  const bubbles = [...(ambient ? AMBIENT : []), ...(pump > 0 ? COLUMN[pump >= 2 ? 2 : 1] : [])];
  if (bubbles.length === 0) return null;
  return (
    <div className={styles.bubbles} aria-hidden="true">
      {bubbles.map((bubble, index) => (
        <i
          key={index}
          className={styles.bubble}
          style={
            {
              left: `${bubble.x.toFixed(2)}%`,
              "--size": bubble.size.toFixed(1),
              "--drift": bubble.drift.toFixed(1),
              "--at": bubble.offset.toFixed(3),
              animationDuration: `${bubble.duration.toFixed(2)}s`,
              animationDelay: `${(-bubble.offset * bubble.duration).toFixed(2)}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
