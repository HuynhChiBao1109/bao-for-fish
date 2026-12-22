import { useId } from "react";
import type { CSSProperties } from "react";

import type { DiseaseCode, FishLook } from "../api/types";
import { SHAPES, tailPath } from "./shapes";
import styles from "./FishSprite.module.css";

type FishSpriteProps = {
  look: FishLook;
  /** Rendered width in px. Height follows the 5:3 canvas. */
  size?: number;
  facing?: "right" | "left";
  /** Tail and fin motion. Leave off in dense lists; turn on in the tank and on portraits. */
  animated?: boolean;
  /** Visible symptoms: white spots (ich), frayed fins (fin rot), a swollen belly (bloat). */
  disease?: DiseaseCode | null;
  /** Greyed out: listed on the market, unavailable in a picker. */
  muted?: boolean;
  /** Accessible name. Omit when the fish's name is printed next to the sprite. */
  title?: string;
  className?: string;
  style?: CSSProperties;
};

const SPOTS: Array<[number, number, number]> = [
  [140, 47, 5],
  [124, 58, 6],
  [108, 46, 5],
  [98, 66, 5],
  [128, 74, 4.5],
  [147, 69, 4],
  [112, 72, 4],
];

const ICH_DOTS: Array<[number, number]> = [
  [142, 50],
  [128, 44],
  [116, 56],
  [104, 50],
  [134, 66],
  [120, 72],
  [150, 62],
  [108, 68],
  [96, 58],
  [126, 60],
];

/**
 * The one fish renderer. Every fish in the product — in the tank, on cards,
 * in pickers and on the market — is drawn by this component from its `look`.
 */
export default function FishSprite({ look, size = 120, facing = "right", animated = false, disease = null, muted = false, title, className, style }: FishSpriteProps) {
  const id = useId().replace(/:/g, "");
  const shape = SHAPES[look.body] ?? SHAPES.guppy;
  const [ex, ey, er] = shape.eye;
  const [tx, ty] = shape.tail;
  const tail = tailPath(look.fin, shape.tail, shape.tailScale);
  const innerTail = tailPath(look.fin, [tx - 3 * shape.tailScale, ty], shape.tailScale * 0.58);
  const clip = `url(#${id}-body)`;

  return (
    <svg
      className={[styles.sprite, className].filter(Boolean).join(" ")}
      style={{ width: size, ...style }}
      viewBox="0 0 200 120"
      data-animated={animated}
      data-facing={facing}
      data-disease={disease ?? undefined}
      data-muted={muted}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <clipPath id={`${id}-body`}>
          <path d={shape.body} />
        </clipPath>
        <linearGradient id={`${id}-fade`} x1="60" y1="0" x2="150" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={look.secondary} stopOpacity="0.95" />
          <stop offset="1" stopColor={look.secondary} stopOpacity="0" />
        </linearGradient>
      </defs>

      <g className={styles.fish}>
        <g className={styles.tail} style={{ transformOrigin: `${tx}px ${ty}px` }}>
          <path d={tail} fill={look.accent} />
          <path d={innerTail} fill={look.secondary} opacity="0.5" />
        </g>

        <g className={styles.fins}>
          <path d={shape.dorsal} fill={look.accent} />
          <path d={shape.ventral} fill={look.accent} opacity="0.9" />
          {shape.whiskers?.map((d) => (
            <path key={d} d={d} fill="none" stroke={look.accent} strokeWidth="2" strokeLinecap="round" />
          ))}
        </g>

        <g className={styles.body}>
          <path d={shape.body} fill={look.primary} />

          <g clipPath={clip}>
            {look.pattern === "stripes" &&
              [150, 128, 106, 86].map((x) => <path key={x} d={`M${x} 0L${x - 12} 120L${x - 23} 120L${x - 11} 0Z`} fill={look.secondary} opacity="0.62" />)}
            {look.pattern === "spots" && SPOTS.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={look.secondary} opacity="0.78" />)}
            {look.pattern === "patches" && (
              <g fill={look.secondary} opacity="0.82">
                <ellipse cx="132" cy="44" rx="17" ry="11" transform="rotate(-12 132 44)" />
                <ellipse cx="102" cy="70" rx="19" ry="11" transform="rotate(10 102 70)" />
                <ellipse cx="152" cy="72" rx="9" ry="6" />
              </g>
            )}
            {look.pattern === "gradient" && <rect x="0" y="0" width="200" height="120" fill={`url(#${id}-fade)`} />}

            {/* Light from above: a darker back and a pale belly. */}
            <ellipse cx="118" cy="26" rx="78" ry="20" fill="#04202b" opacity="0.2" />
            <ellipse cx="120" cy="96" rx="66" ry="20" fill="#ffffff" opacity="0.2" />
            {look.shimmer && (
              <g fill="#ffffff">
                <path d="M100 10L116 10L92 110L76 110Z" opacity="0.2" />
                <path d="M122 10L128 10L104 110L98 110Z" opacity="0.14" />
              </g>
            )}
            {disease === "ich" && ICH_DOTS.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.9" fill="#ffffff" opacity="0.95" />)}
          </g>

          <path d={`M${ex - 11} ${ey - 5}q-6 10 0 20`} fill="none" stroke="#04202b" strokeOpacity="0.22" strokeWidth="1.6" strokeLinecap="round" />
        </g>

        <path className={styles.pectoral} style={{ transformOrigin: `${shape.pectoralPivot[0]}px ${shape.pectoralPivot[1]}px` }} d={shape.pectoral} fill={look.accent} opacity="0.92" />

        <circle cx={ex} cy={ey} r={er} fill="#ffffff" />
        <circle cx={ex + er * 0.18} cy={ey} r={er * 0.58} fill="#0a2732" />
        <circle cx={ex + er * 0.42} cy={ey - er * 0.3} r={er * 0.2} fill="#ffffff" />
      </g>
    </svg>
  );
}
