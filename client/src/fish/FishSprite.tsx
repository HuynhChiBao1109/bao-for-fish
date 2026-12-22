import { useId } from "react";
import type { CSSProperties } from "react";

import type { BodyShape, DiseaseCode, FishLook } from "../api/types";
import { EYE, PATCHES, artFor, dot, finKind, finRoot, frayed, glow, shadow, tailRays } from "./fishArt";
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

// One decimal, as fishArt.ts prints its coordinates.
const f = (value: number) => value.toFixed(1);

/**
 * The one fish renderer. Every fish in the product — in the tank, on cards,
 * in pickers and on the market — is drawn by this component from its `look`.
 *
 * The drawing is lit from above: a deep back, a pale belly and a soft
 * highlight on the upper flank give the body its form; the gene pattern lies
 * under that light; fins are membranes, dense at the root and clear at the
 * edge. The shapes come from shapes.ts and the marks on them from fishArt.ts.
 * The server draws the NFT picture as a port of this file
 * (server/internal/chain/svg.go): after a change, run
 * server/internal/chain/testdata/golden.cjs.
 */
export default function FishSprite({ look, size = 120, facing = "right", animated = false, disease = null, muted = false, title, className, style }: FishSpriteProps) {
  const id = useId().replace(/:/g, "");
  const body: BodyShape = Object.hasOwn(SHAPES, look.body) ? look.body : "guppy";
  const fin = finKind(look.fin);
  const shape = SHAPES[body];
  const art = artFor(body);
  const { box } = art;
  const [ex, ey, er] = shape.eye;
  const [tx, ty] = shape.tail;
  const tail = tailPath(fin, shape.tail, shape.tailScale);
  const innerTail = tailPath(fin, [tx - 3 * shape.tailScale, ty], shape.tailScale * 0.58);
  const url = (name: string) => `url(#${id}-${name})`;

  const back = shadow(look.primary);
  const root = shadow(look.accent);
  const edge = glow(look.accent);
  // Rays, scales and the eye's second glint are finer than a pixel on a small sprite, so it goes without them.
  const fine = size >= 80;
  const rot = disease === "fin_rot";
  // Bloat swells the body downward from a point high on it, so the back stays where the fins are.
  const bodyOrigin = { transformOrigin: `${box.x + box.w / 2}px ${box.y + box.h / 4}px` };
  const membrane = { stroke: look.accent, strokeOpacity: 0.9, strokeWidth: 0.8, strokeLinejoin: "round" } as const;
  const rays = { fill: "none", stroke: look.accent, strokeOpacity: 0.8, strokeWidth: 0.6, strokeLinecap: "round" } as const;
  // A membrane is dense and deep where it leaves the body, and clear and bright at its edge.
  const fade = (
    <>
      <stop offset="0" stopColor={root} stopOpacity="0.97" />
      <stop offset="0.4" stopColor={look.accent} stopOpacity="0.9" />
      <stop offset="1" stopColor={edge} stopOpacity="0.68" />
    </>
  );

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
        {/* The tail fades from its root on the right, the dorsal fin upward, the ventral and pectoral fins downward. */}
        <linearGradient id={`${id}-tail`} x1="1" y1="0" x2="0" y2="0">
          {fade}
        </linearGradient>
        <linearGradient id={`${id}-core`} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor={look.secondary} stopOpacity="0.5" />
          <stop offset="1" stopColor={look.secondary} stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id={`${id}-up`} x1="0" y1="1" x2="0" y2="0">
          {fade}
        </linearGradient>
        <linearGradient id={`${id}-down`} x1="0" y1="0" x2="0" y2="1">
          {fade}
        </linearGradient>
        {/* Light from above: a deep back, a pale belly, and a soft highlight on the upper flank. */}
        <linearGradient id={`${id}-form`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={back} stopOpacity="0.82" />
          <stop offset="0.22" stopColor={back} stopOpacity="0.4" />
          <stop offset="0.48" stopColor={back} stopOpacity="0" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.44" />
        </linearGradient>
        <radialGradient id={`${id}-gloss`} cx="0" cy="0" r="1" gradientTransform="translate(0.57 0.29) scale(0.32 0.13)">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.64" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-iris`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={EYE.iris.top} />
          <stop offset="1" stopColor={EYE.iris.bottom} />
        </linearGradient>
        {look.pattern === "stripes" && (
          <linearGradient id={`${id}-bars`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={look.secondary} stopOpacity="0.92" />
            <stop offset="0.5" stopColor={look.secondary} stopOpacity="0.8" />
            <stop offset="0.9" stopColor={look.secondary} stopOpacity="0" />
          </linearGradient>
        )}
        {look.pattern === "gradient" && (
          <linearGradient id={`${id}-blend`} x1="0" y1="0.3" x2="0.82" y2="0.6">
            <stop offset="0" stopColor={look.secondary} stopOpacity="0.96" />
            <stop offset="0.45" stopColor={look.secondary} stopOpacity="0.62" />
            <stop offset="1" stopColor={look.secondary} stopOpacity="0" />
          </linearGradient>
        )}
        {/* Shimmer: a band of pearl across the flank, aqua on one side and rose on the other, with a thin echo behind it. In user space, so it is the same band on every shape that it fills. */}
        {look.shimmer && (
          <linearGradient id={`${id}-sheen`} x1={f(box.x + box.w * 0.24)} y1={box.y} x2={f(box.x + box.w * 0.76)} y2={box.y + box.h} gradientUnits="userSpaceOnUse">
            <stop offset="0.14" stopColor="#8dfff0" stopOpacity="0" />
            <stop offset="0.3" stopColor="#8dfff0" stopOpacity="0.4" />
            <stop offset="0.4" stopColor="#ffffff" stopOpacity="0.6" />
            <stop offset="0.5" stopColor="#ffc4f0" stopOpacity="0.42" />
            <stop offset="0.62" stopColor="#ffe7a0" stopOpacity="0" />
            <stop offset="0.72" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="0.77" stopColor="#ffffff" stopOpacity="0.38" />
            <stop offset="0.82" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        )}
      </defs>

      <g className={styles.tail} style={{ transformOrigin: `${tx}px ${ty}px` }}>
        <path className={styles.membrane} d={rot ? frayed(tail, [tx, ty]) : tail} fill={url("tail")} {...membrane} />
        <path d={rot ? frayed(innerTail, [tx, ty]) : innerTail} fill={url("core")} />
        {fine && <path d={tailRays(fin, tail)} {...rays} />}
        {disease === "ich" && <path d={dot(tx - 14 * shape.tailScale, ty - 6 * shape.tailScale, 1.6) + dot(tx - 22 * shape.tailScale, ty + 5 * shape.tailScale, 1.9) + dot(tx - 9 * shape.tailScale, ty + 5 * shape.tailScale, 1.3)} fill="#ffffff" fillOpacity="0.95" stroke={root} strokeOpacity="0.45" strokeWidth="0.7" />}
      </g>

      <g className={styles.fins}>
        <path className={styles.membrane} d={rot ? frayed(shape.dorsal, finRoot(shape.dorsal)) : shape.dorsal} fill={url("up")} {...membrane} />
        <path className={styles.membrane} d={rot ? frayed(shape.ventral, finRoot(shape.ventral)) : shape.ventral} fill={url("down")} {...membrane} />
        {fine && <path d={art.finRays} {...rays} />}
        {shape.whiskers?.map((d) => (
          <path key={d} d={d} fill="none" stroke={look.accent} strokeWidth="1.8" strokeLinecap="round" />
        ))}
      </g>

      <g className={styles.body} style={bodyOrigin}>
        <path d={shape.body} fill={look.primary} />

        <g clipPath={url("body")}>
          {look.pattern === "stripes" && <path d={art.stripes} fill={url("bars")} stroke={url("bars")} strokeOpacity="0.34" strokeWidth="2.4" />}
          {look.pattern === "spots" && <path d={art.spots} fill={look.secondary} fillOpacity="0.9" stroke={look.secondary} strokeOpacity="0.32" strokeWidth="2.6" />}
          {look.pattern === "patches" && <path d={PATCHES} transform={art.patches} fill={look.secondary} fillOpacity="0.92" />}
          {look.pattern === "gradient" && <path d={shape.body} fill={url("blend")} />}

          {fine && <path d={art.scales} fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="0.5" />}
          <path d={shape.body} fill={url("form")} />
          <path d={shape.body} fill={url("gloss")} />
          <path d={art.gill} fill="none" stroke={back} strokeOpacity="0.6" strokeWidth="1.3" strokeLinecap="round" />
          <path d={art.mouth} fill="none" stroke={back} strokeOpacity="0.5" strokeWidth="1.2" strokeLinecap="round" />
          {disease === "ich" && <path d={art.ich} fill="#ffffff" fillOpacity="0.95" stroke={back} strokeOpacity="0.45" strokeWidth="0.7" />}
        </g>
      </g>

      {/* The sheen and its glints lie over the body as one group, a direct child of the svg: only there can the browser fade it without painting the whole fish again. It swells with a bloated body. */}
      {look.shimmer && (
        <g className={`${styles.body} ${styles.sheen}`} style={bodyOrigin}>
          <path d={shape.body} fill={url("sheen")} />
          <path d={art.glints} fill="#ffffff" fillOpacity="0.92" />
        </g>
      )}

      <g className={styles.pectoral} style={{ transformOrigin: `${shape.pectoralPivot[0]}px ${shape.pectoralPivot[1]}px` }}>
        <path className={styles.membrane} d={rot ? frayed(shape.pectoral, shape.pectoralPivot) : shape.pectoral} fill={url("down")} {...membrane} />
        {fine && <path d={art.pectoralRays} {...rays} />}
      </g>

      {/* The eye: a dark rim, an iris of pale gold that fills it, a pupil that looks ahead, a catchlight and its small echo. */}
      <circle cx={ex} cy={ey} r={f(er * EYE.rim.r)} fill={EYE.rim.fill} />
      <circle cx={ex} cy={ey} r={f(er * EYE.iris.r)} fill={url("iris")} />
      <circle cx={f(ex + er * EYE.pupil.dx)} cy={ey} r={f(er * EYE.pupil.r)} fill={EYE.pupil.fill} />
      <circle cx={f(ex + er * EYE.catchlight.dx)} cy={f(ey + er * EYE.catchlight.dy)} r={f(er * EYE.catchlight.r)} fill="#ffffff" />
      {fine && <circle cx={f(ex + er * EYE.echo.dx)} cy={f(ey + er * EYE.echo.dy)} r={f(er * EYE.echo.r)} fill="#ffffff" opacity={EYE.echo.opacity} />}
    </svg>
  );
}
