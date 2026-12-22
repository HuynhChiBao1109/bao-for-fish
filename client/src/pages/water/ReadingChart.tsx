/**
 * One water parameter over time, hand-drawn in SVG.
 *
 * Form: a single 2px line (one series, so no legend box). Context comes from
 * the parameter's own safe band: the ideal range is a green wash, the danger
 * limits are thin coral rules, and the value axis is the test strip of the
 * gauges turned upright. Keeper actions are marked on the line: a dot for a
 * test, a diamond with a vertical rule for a water change.
 */
import { useMemo, useState } from "react";
import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";

import type { WaterRange, WaterReading } from "../../api/types";
import { formatDateTime } from "../../lib/format";
import { formatParam, rangeTone } from "../../lib/water";
import { sourceLabel, unitSuffix, verdictWords } from "./advice";
import { lineCrossesBox, longGapThreshold, nearestIndex, timeTicks, valueDomain, valueTicks } from "./chartScale";
import SourceMark from "./SourceMark";
import { useElementWidth } from "./useElementWidth";
import styles from "./chart.module.css";

type ReadingChartProps = {
  /** Oldest first, as the API returns them. */
  readings: ReadonlyArray<WaterReading>;
  range: WaterRange;
  /** "the last 7 days" */
  periodLabel: string;
  /** True while a different period is loading: the old drawing stays, dimmed. */
  stale?: boolean;
};

const WIDE = { top: 18, right: 52, bottom: 30, left: 46 } as const;
const NARROW = { top: 16, right: 42, bottom: 30, left: 40 } as const;

type Zone = { zone: "good" | "warn" | "bad"; from: number; to: number };

function zonesOf(range: WaterRange, low: number, high: number): Zone[] {
  const stops: Array<[number, number, Zone["zone"]]> = [
    [-Infinity, range.warn_min, "bad"],
    [range.warn_min, range.ideal_min, "warn"],
    [range.ideal_min, range.ideal_max, "good"],
    [range.ideal_max, range.warn_max, "warn"],
    [range.warn_max, Infinity, "bad"],
  ];
  const zones: Zone[] = [];
  for (const [from, to, zone] of stops) {
    const clippedFrom = Math.max(from, low);
    const clippedTo = Math.min(to, high);
    if (clippedTo - clippedFrom > 1e-9) zones.push({ zone, from: clippedFrom, to: clippedTo });
  }
  return zones;
}

function trim(value: number): string {
  return String(Number(value.toFixed(2)));
}

export default function ReadingChart({ readings, range, periodLabel, stale = false }: ReadingChartProps) {
  const [measure, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const points = useMemo(
    () =>
      readings
        .map((reading) => ({ reading, time: new Date(reading.recorded_at).getTime(), value: reading[range.param] }))
        .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
        .sort((a, b) => a.time - b.time),
    [readings, range.param],
  );

  const narrow = width < 520;
  const margin = narrow ? NARROW : WIDE;
  const height = narrow ? 232 : 300;
  const plotWidth = Math.max(40, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const plotBottom = margin.top + plotHeight;
  const plotRight = margin.left + plotWidth;
  const unit = unitSuffix(range);

  const scale = useMemo(() => {
    const times = points.map((point) => point.time);
    const values = points.map((point) => point.value);
    const [low, high] = valueDomain(values, range);
    const start = times[0] ?? 0;
    const end = times[times.length - 1] ?? 0;
    return { times, values, low, high, start, end, span: end - start };
  }, [points, range]);

  if (points.length === 0) return null;

  const { times, values, low, high, start, end, span } = scale;
  const x = (time: number) => (span > 0 ? margin.left + ((time - start) / span) * plotWidth : margin.left + plotWidth / 2);
  const y = (value: number) => margin.top + (1 - (value - low) / (high - low)) * plotHeight;

  const { ticks: yTicks, decimals } = valueTicks([low, high], height < 260 ? 3 : 4);
  const xTicks = span > 0 ? timeTicks(start, end, plotWidth / (narrow ? 58 : 92)) : [{ at: start, label: formatDateTime(points[0].reading.recorded_at), day: false }];
  const zones = zonesOf(range, low, high);
  const ideal = zones.find((zone) => zone.zone === "good");

  const limitSides: Array<{ value: number; side: "above" | "below" }> = [];
  if (range.warn_max > range.ideal_max && range.warn_max < high) limitSides.push({ value: range.warn_max, side: "above" });
  if (range.warn_min < range.ideal_min && range.warn_min > low) limitSides.push({ value: range.warn_min, side: "below" });

  // Each limit is named on its line, at whichever end the series leaves clear.
  const pixels = points.map((point) => [x(point.time), y(point.value)] as const);
  const limits = limitSides.map((limit) => {
    const text = `Danger ${limit.side} ${trim(limit.value)}${unit}`;
    const labelWidth = text.length * 6.6 + 10;
    const baseline = y(limit.value) + (limit.side === "above" ? -6 : 15);
    const band = { top: baseline - 13, bottom: baseline + 4 };
    const atEnd = lineCrossesBox(pixels, { left: plotRight - 6 - labelWidth, right: plotRight, ...band });
    const atStart = lineCrossesBox(pixels, { left: margin.left, right: margin.left + 12 + labelWidth, ...band });
    return { ...limit, text, baseline, anchor: atEnd && !atStart ? ("start" as const) : ("end" as const) };
  });

  // The line: solid through regular readings, faint across long gaps.
  const gapLimit = longGapThreshold(times);
  let solid = "";
  let faint = "";
  points.forEach((point, index) => {
    const px = x(point.time).toFixed(1);
    const py = y(point.value).toFixed(1);
    if (index === 0) {
      solid += `M${px} ${py}h0`;
      return;
    }
    const previous = points[index - 1];
    if (point.time - previous.time > gapLimit) {
      faint += `M${x(previous.time).toFixed(1)} ${y(previous.value).toFixed(1)}L${px} ${py}`;
      solid += `M${px} ${py}h0`;
    } else {
      solid += `L${px} ${py}`;
    }
  });

  const last = points[points.length - 1];
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const activeIndex = active !== null && active < points.length ? active : null;
  const activePoint = activeIndex === null ? null : points[activeIndex];

  const limitWords = limits
    .map((limit) => `${limit.side} ${trim(limit.value)}`)
    .reverse()
    .join(" or ");

  function handlePointer(event: PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box) return;
    const time = span > 0 ? start + ((event.clientX - box.left - margin.left) / plotWidth) * span : start;
    setActive(nearestIndex(times, time));
  }

  function handlePointerLeave(event: PointerEvent<SVGRectElement>) {
    // A finger lifts as soon as it taps: keep the readout for touch.
    if (event.pointerType === "mouse") setActive(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const lastIndex = points.length - 1;
    let next: number;
    if (event.key === "ArrowLeft") next = Math.max(0, (activeIndex ?? points.length) - 1);
    else if (event.key === "ArrowRight") next = Math.min(lastIndex, (activeIndex ?? -1) + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = lastIndex;
    else if (event.key === "Escape") {
      setActive(null);
      return;
    } else return;
    event.preventDefault();
    setActive(next);
  }

  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.matches(":focus-visible")) setActive((current) => current ?? points.length - 1);
  }

  const summary =
    points.length === 1
      ? `One reading, taken ${formatDateTime(last.reading.recorded_at)}. A trend needs at least two: test the water again later.`
      : `${points.length} readings from ${formatDateTime(points[0].reading.recorded_at)} to ${formatDateTime(last.reading.recorded_at)}. Lowest ${formatParam(range.param, lowest)}, highest ${formatParam(range.param, highest)}${unit}.`;

  const activeText = activePoint
    ? `${range.label} ${formatParam(range.param, activePoint.value)}${unit}, ${verdictWords(activePoint.value, range).toLowerCase()}, ${formatDateTime(activePoint.reading.recorded_at)}, ${sourceLabel(activePoint.reading.source).toLowerCase()}.`
    : "";

  const activeX = activePoint ? x(activePoint.time) : 0;
  const activeY = activePoint ? y(activePoint.value) : 0;

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        <h3>
          {range.label}
          {range.unit ? `, ${range.unit}` : ""}
        </h3>
        <p>{summary}</p>
      </figcaption>

      <div
        ref={measure}
        className={styles.plot}
        style={{ height }}
        data-stale={stale}
        tabIndex={0}
        role="group"
        aria-label={`${range.label} over ${periodLabel}, ${points.length} ${points.length === 1 ? "reading" : "readings"}. Use the left and right arrow keys to read each one. The water log below lists the same values.`}
        onKeyDown={handleKeyDown}
        onFocus={handleFocus}
        onBlur={() => setActive(null)}
      >
        {width > 0 && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            {ideal && <rect className={styles.idealBand} x={margin.left} y={y(ideal.to)} width={plotWidth} height={Math.max(0, y(ideal.from) - y(ideal.to))} />}

            {yTicks.map((tick) => (
              <g key={tick}>
                <line className={styles.grid} x1={margin.left} x2={plotRight} y1={y(tick)} y2={y(tick)} />
                <text className={`${styles.tick} num`} x={margin.left - 12} y={y(tick)} dy="0.35em" textAnchor="end">
                  {tick.toFixed(decimals)}
                </text>
              </g>
            ))}

            {/* The value axis is the test strip of the gauges, turned upright. */}
            {zones.map((zone) => (
              <rect key={`${zone.zone}-${zone.from}`} className={styles.strip} data-zone={zone.zone} x={margin.left - 6} y={y(zone.to)} width={4} height={Math.max(0, y(zone.from) - y(zone.to))} />
            ))}

            <line className={styles.axis} x1={margin.left} x2={plotRight} y1={plotBottom} y2={plotBottom} />
            {xTicks.map((tick) => {
              const px = x(tick.at);
              // Labels stay centred on their tick unless that would push them off the drawing.
              const anchor = px < 26 ? "start" : width - px < 26 ? "end" : "middle";
              return (
                <g key={tick.at}>
                  <line className={styles.axis} x1={px} x2={px} y1={plotBottom} y2={plotBottom + 4} />
                  <text className={`${styles.tick} num`} data-day={tick.day} x={px} y={plotBottom + 19} textAnchor={anchor}>
                    {tick.label}
                  </text>
                </g>
              );
            })}

            {limits.map((limit) => (
              <g key={limit.side}>
                <line className={styles.limit} x1={margin.left} x2={plotRight} y1={y(limit.value)} y2={y(limit.value)} />
                {/* On a narrow plot the label would sit on the line; the key carries the number instead. */}
                {!narrow && (
                  <text
                    className={`${styles.limitLabel} num`}
                    x={limit.anchor === "end" ? plotRight - 6 : margin.left + 12}
                    y={limit.baseline}
                    textAnchor={limit.anchor}
                  >
                    {limit.text}
                  </text>
                )}
              </g>
            ))}

            {points.map(
              (point) =>
                point.reading.source === "water_change" && (
                  <line key={`rule-${point.reading.id}`} className={styles.eventRule} x1={x(point.time)} x2={x(point.time)} y1={margin.top} y2={plotBottom} />
                ),
            )}

            {faint && <path className={styles.gapLine} d={faint} />}
            <path className={styles.line} d={solid} />

            {points.map((point) => {
              const px = x(point.time);
              const py = y(point.value);
              if (point.reading.source === "test") return <circle key={point.reading.id} className={styles.testMark} cx={px} cy={py} r={4} />;
              if (point.reading.source === "water_change") {
                return <rect key={point.reading.id} className={styles.changeMark} x={-4} y={-4} width={8} height={8} transform={`translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(45)`} />;
              }
              return null;
            })}

            {last.reading.source === "auto" && <circle className={styles.endDot} cx={x(last.time)} cy={y(last.value)} r={points.length === 1 ? 4.5 : 3.5} />}
            {/* The latest value is the one direct label; a lone reading wears it beside its dot. */}
            <text className={`${styles.endLabel} num`} x={points.length === 1 ? x(last.time) + 11 : plotRight + 9} y={Math.min(plotBottom - 2, Math.max(margin.top + 4, y(last.value)))} dy="0.35em">
              {formatParam(range.param, last.value)}
            </text>

            {activePoint && (
              <g>
                <line className={styles.crosshair} x1={activeX} x2={activeX} y1={margin.top} y2={plotBottom} />
                <circle className={styles.activeMark} cx={activeX} cy={activeY} r={5} />
              </g>
            )}

            <rect
              className={styles.hit}
              x={margin.left - 10}
              y={0}
              width={plotWidth + 20}
              height={height}
              onPointerDown={handlePointer}
              onPointerMove={handlePointer}
              onPointerLeave={handlePointerLeave}
            />
          </svg>
        )}

        {activePoint && (
          <div
            className={styles.tooltip}
            data-side={activeX > margin.left + plotWidth / 2 ? "left" : "right"}
            data-place={activeY < 118 ? "below" : "above"}
            style={{ left: activeX, top: activeY }}
          >
            <strong className="num">
              {formatParam(range.param, activePoint.value)}
              {unit}
            </strong>
            <span className={styles.tooltipVerdict} data-tone={rangeTone(activePoint.value, range)}>
              <i aria-hidden="true" />
              {verdictWords(activePoint.value, range)}
            </span>
            <span className="num">{formatDateTime(activePoint.reading.recorded_at)}</span>
            <span className={styles.tooltipSource}>
              <SourceMark source={activePoint.reading.source} />
              {sourceLabel(activePoint.reading.source)}
            </span>
          </div>
        )}

        <p className="visually-hidden" aria-live="polite">
          {activeText}
        </p>
      </div>

      <ul className={styles.key}>
        <li>
          <span className={styles.keyBand} data-zone="good" aria-hidden="true" />
          Ideal {trim(range.ideal_min)}–{trim(range.ideal_max)}
          {unit}
        </li>
        {zones.some((zone) => zone.zone === "warn") && (
          <li>
            <span className={styles.keyBand} data-zone="warn" aria-hidden="true" />
            Caution
          </li>
        )}
        {limits.length > 0 && (
          <li>
            <span className={styles.keyLimit} aria-hidden="true" />
            Danger {limitWords}
            {unit}
          </li>
        )}
        <li>
          <SourceMark source="test" />
          Your test
        </li>
        <li>
          <SourceMark source="water_change" />
          Water change
        </li>
      </ul>
    </figure>
  );
}
