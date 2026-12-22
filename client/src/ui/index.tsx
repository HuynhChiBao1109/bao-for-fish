/**
 * Shared UI primitives. Pages compose these instead of styling their own
 * buttons, tags, meters and dialogs, so the product reads as one system.
 */
import { useEffect, useId, useRef } from "react";
import type { ButtonHTMLAttributes, ComponentProps, CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, X } from "lucide-react";

import type { WaterRange } from "../api/types";
import { clamp, formatNumber } from "../lib/format";
import { cx, gaugePosition, levelTone } from "./helpers";
import { rangeTone } from "../lib/water";
import type { Tone } from "../lib/water";
import styles from "./ui.module.css";

export type { Tone };

const toneClass: Record<Tone, string> = {
  good: styles.toneGood,
  warn: styles.toneWarn,
  bad: styles.toneBad,
  info: styles.toneInfo,
  neutral: styles.toneNeutral,
};

// ------------------------------------------------------------------ Button

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary = the one main action in view; secondary = everything else. */
  variant?: "primary" | "secondary" | "quiet" | "danger";
  size?: "sm" | "md" | "lg";
  /** Icon element shown before the label. */
  icon?: ReactNode;
  /** Shows a spinner and blocks clicks. */
  busy?: boolean;
  block?: boolean;
};

export function Button({ variant = "secondary", size = "md", icon, busy = false, block = false, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cx(styles.button, className)}
      data-variant={variant}
      data-size={size}
      data-block={block}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? <span className={styles.spinner} aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

type ButtonLinkProps = {
  /** A page of the app. Give either `to` or `href`. */
  to?: string;
  /** Another site. Opens in a new tab and shows an arrow after the label. */
  href?: string;
  variant?: "primary" | "secondary" | "quiet";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  block?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * A link that looks like a Button. Use it whenever the action is "go
 * somewhere", so the keeper can still open it in a new tab or copy its address.
 */
export function ButtonLink({ to, href, variant = "secondary", size = "md", icon, block = false, className, children }: ButtonLinkProps) {
  const shared = { className: cx(styles.button, className), "data-variant": variant, "data-size": size, "data-block": block };
  if (href !== undefined) {
    return (
      <a {...shared} href={href} target="_blank" rel="noreferrer">
        {icon}
        {children}
        <ArrowUpRight size={15} aria-hidden="true" />
        <span className="visually-hidden"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link {...shared} to={to ?? "/"}>
      {icon}
      {children}
    </Link>
  );
}

type IconButtonProps = Omit<ButtonProps, "children" | "icon" | "block"> & {
  /** Required: what the button does, for screen readers and the tooltip. */
  label: string;
  children: ReactNode;
};

export function IconButton({ label, variant = "quiet", size = "md", busy = false, disabled, className, children, type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cx(styles.button, styles.iconButton, className)}
      data-variant={variant}
      data-size={size}
      disabled={disabled || busy}
      aria-label={label}
      title={label}
    >
      {busy ? <span className={styles.spinner} aria-hidden="true" /> : children}
    </button>
  );
}

export function Spinner() {
  return <span className={styles.spinner} role="status" aria-label="Loading" />;
}

// ------------------------------------------------------------------- Panel

type PanelProps = {
  title?: ReactNode;
  /** One sentence under the title. */
  lede?: ReactNode;
  /** Controls on the right of the header. */
  aside?: ReactNode;
  tone?: "default" | "sunken" | "plain";
  /** Remove body padding (for tables and lists that run edge to edge). */
  flush?: boolean;
  className?: string;
  children?: ReactNode;
  as?: "section" | "div" | "article" | "aside";
};

export function Panel({ title, lede, aside, tone = "default", flush = false, className, children, as: Element = "section" }: PanelProps) {
  return (
    <Element className={cx(styles.panel, className)} data-tone={tone}>
      {(title || aside) && (
        <header className={styles.panelHead}>
          <div>
            {title && <h2>{title}</h2>}
            {lede && <p>{lede}</p>}
          </div>
          {aside && <div className={styles.panelAside}>{aside}</div>}
        </header>
      )}
      <div className={styles.panelBody} data-flush={flush}>
        {children}
      </div>
    </Element>
  );
}

// ------------------------------------------------------------------- Meter

type MeterProps = {
  /** 0–100 */
  value: number;
  label?: ReactNode;
  /** Text on the right; defaults to the rounded value. Pass null to hide. */
  valueText?: ReactNode | null;
  /** Defaults to levelTone(value). */
  tone?: Tone;
  className?: string;
};

export function Meter({ value, label, valueText, tone, className }: MeterProps) {
  const safe = clamp(value, 0, 100);
  const shown = valueText === undefined ? Math.round(safe) : valueText;
  return (
    <div className={cx(styles.meter, toneClass[tone ?? levelTone(safe)], className)}>
      {(label || shown !== null) && (
        <div className={styles.meterTop}>
          <span>{label}</span>
          {shown !== null && <b className="num">{shown}</b>}
        </div>
      )}
      <div className={styles.meterTrack} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(safe)} aria-label={typeof label === "string" ? label : undefined}>
        <span className={styles.meterFill} style={{ width: `${safe}%` }} />
      </div>
    </div>
  );
}

// -------------------------------------------------------------- RangeGauge

type RangeGaugeProps = {
  value: number;
  range: WaterRange;
  /** compact = a 4px strip without scale labels. */
  size?: "default" | "compact";
  className?: string;
};

/**
 * A water-test colour strip: danger, caution and ideal bands along the scale,
 * with a pin at the current reading.
 */
export function RangeGauge({ value, range, size = "default", className }: RangeGaugeProps) {
  const stops = [
    { at: range.scale_min, zone: "bad" },
    { at: range.warn_min, zone: "warn" },
    { at: range.ideal_min, zone: "good" },
    { at: range.ideal_max, zone: "warn" },
    { at: range.warn_max, zone: "bad" },
    { at: range.scale_max, zone: "" },
  ];
  const zones: Array<{ zone: string; width: number }> = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const from = gaugePosition(Math.max(stops[index].at, range.scale_min), range);
    const to = gaugePosition(Math.min(stops[index + 1].at, range.scale_max), range);
    if (to - from > 0.001) zones.push({ zone: stops[index].zone, width: (to - from) * 100 });
  }

  return (
    <div className={cx(styles.gauge, className)} data-size={size} data-tone={rangeTone(value, range)}>
      <div className={styles.gaugeTrack} role="img" aria-label={`${range.label} ${value} ${range.unit}, ideal ${range.ideal_min} to ${range.ideal_max}`}>
        <div className={styles.gaugeZones}>
          {zones.map((zone, index) => (
            <span key={index} className={styles.gaugeZone} data-zone={zone.zone} style={{ width: `${zone.width}%` }} />
          ))}
        </div>
        <span className={styles.gaugePin} style={{ left: `${gaugePosition(value, range) * 100}%` }} />
      </div>
      {size === "default" && (
        <div className={cx(styles.gaugeScale, "num")}>
          <span>{range.scale_min}</span>
          <span>
            ideal {range.ideal_min}–{range.ideal_max}
            {range.unit ? ` ${range.unit}` : ""}
          </span>
          <span>{range.scale_max}</span>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------- Tag

type TagProps = {
  tone?: Tone;
  /** Any CSS colour; overrides `tone` (used for rarity). */
  color?: string;
  outline?: boolean;
  dot?: boolean;
  icon?: ReactNode;
  className?: string;
  title?: string;
  children: ReactNode;
};

export function Tag({ tone = "neutral", color, outline = false, dot = false, icon, className, title, children }: TagProps) {
  const style = color ? ({ "--tone-color": color, "--tone-wash": `color-mix(in srgb, ${color} 14%, transparent)` } as CSSProperties) : undefined;
  return (
    <span className={cx(styles.tag, toneClass[tone], className)} data-outline={outline} style={style} title={title}>
      {dot && <span className={styles.tagDot} aria-hidden="true" />}
      {icon}
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ Pearls

type PearlsProps = {
  amount: number;
  /** short = the keeper cannot afford this; inherit = take the colour of the surrounding text (inside a button). */
  tone?: "default" | "muted" | "short" | "inherit";
  /** Prefix a plus sign on positive amounts (for rewards and deltas). */
  signed?: boolean;
  className?: string;
};

/** The in-game currency. Always rendered through this component. */
export function Pearls({ amount, tone = "default", signed = false, className }: PearlsProps) {
  const text = `${signed && amount > 0 ? "+" : ""}${formatNumber(amount)}`;
  return (
    <span className={cx(styles.pearls, "num", className)} data-tone={tone}>
      <span className={styles.pearl} aria-hidden="true" />
      {text}
      <span className="visually-hidden"> pearls</span>
    </span>
  );
}

// -------------------------------------------------------------------- Tabs

export type TabOption<T extends string> = {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
};

type TabsProps<T extends string> = {
  options: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
};

export function Tabs<T extends string>({ options, value, onChange, label, className }: TabsProps<T>) {
  return (
    <div className={cx(styles.tabs, className)} role="tablist" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="tab" className={styles.tab} aria-selected={option.id === value} onClick={() => onChange(option.id)}>
          {option.icon}
          {option.label}
          {option.count !== undefined && <span className={cx(styles.tabCount, "num")}>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Dialog

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  lede?: ReactNode;
  /** Buttons, right-aligned. Put the primary action last. */
  footer?: ReactNode;
  /** Max width in px. */
  width?: number;
  children?: ReactNode;
};

/** Modal built on the native <dialog>: focus trap, Escape and backdrop come for free. */
export function Dialog({ open, onClose, title, lede, footer, width = 520, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      // showModal() focuses the first focusable element, which is the Close
      // button. A form dialog marks its first field with data-autofocus instead.
      element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      style={{ "--dialog-width": `${width}px` } as CSSProperties}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className={styles.dialogHead}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {lede && <p>{lede}</p>}
        </div>
        <IconButton label="Close" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      <div className={styles.dialogBody}>{children}</div>
      {footer && <footer className={styles.dialogFoot}>{footer}</footer>}
    </dialog>
  );
}

// ------------------------------------------------------------------- Field

type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
};

/** Wraps one control with its label. The control should be the direct child. */
export function Field({ label, hint, error, children, className }: FieldProps) {
  return (
    <label className={cx(styles.field, className)}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {(error || hint) && (
        <span className={styles.fieldHint} data-error={Boolean(error)}>
          {error || hint}
        </span>
      )}
    </label>
  );
}

type TextInputProps = ComponentProps<"input"> & {
  /** Focus this field when the Dialog it sits in opens. */
  autoFocusInDialog?: boolean;
};

export function TextInput({ className, autoFocusInDialog = false, ...rest }: TextInputProps) {
  return <input {...rest} className={cx(styles.input, className)} data-autofocus={autoFocusInDialog || undefined} />;
}

export function Select({ className, children, ...rest }: ComponentProps<"select">) {
  return (
    <select {...rest} className={cx(styles.input, className)}>
      {children}
    </select>
  );
}

// ---------------------------------------------------------------- Feedback

type EmptyStateProps = {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  align?: "start" | "center";
};

/** An empty screen is an invitation to act: say what belongs here and offer the next step. */
export function EmptyState({ icon, title, children, action, align = "center" }: EmptyStateProps) {
  return (
    <div className={styles.empty} data-align={align}>
      {icon && <span className={styles.emptyIcon}>{icon}</span>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className={styles.emptyAction}>{action}</div>}
    </div>
  );
}

export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className={styles.inlineError} role="alert">
      <span>{message}</span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className={styles.loading} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      {label}
    </div>
  );
}

export function Skeleton({ width = "100%", height = 16 }: { width?: number | string; height?: number | string }) {
  return <span className={styles.skeleton} style={{ display: "block", width, height }} aria-hidden="true" />;
}

// -------------------------------------------------------------------- Stat

type StatProps = {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  size?: "md" | "sm";
  className?: string;
};

/** A labelled figure. Use for a handful of key numbers, not as decoration. */
export function Stat({ label, value, unit, size = "md", className }: StatProps) {
  return (
    <div className={cx(styles.stat, className)} data-size={size}>
      <span className={styles.statLabel}>{label}</span>
      <span className={cx(styles.statValue, "num")}>
        {value}
        {unit && <span className={styles.statUnit}>{unit}</span>}
      </span>
    </div>
  );
}
