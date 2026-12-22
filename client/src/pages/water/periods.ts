/** The time ranges the water history can show. */
export type PeriodId = "24" | "72" | "168" | "720";

export type Period = {
  id: PeriodId;
  hours: number;
  /** Label of the range control. */
  label: string;
  /** Shorter label for narrow screens. */
  short: string;
  /** How the period reads inside a sentence. */
  phrase: string;
};

export const PERIODS: ReadonlyArray<Period> = [
  { id: "24", hours: 24, label: "24 hours", short: "24 h", phrase: "the last 24 hours" },
  { id: "72", hours: 72, label: "3 days", short: "3 d", phrase: "the last 3 days" },
  { id: "168", hours: 168, label: "7 days", short: "7 d", phrase: "the last 7 days" },
  { id: "720", hours: 720, label: "30 days", short: "30 d", phrase: "the last 30 days" },
];

export const DEFAULT_PERIOD: PeriodId = "168";

export function periodById(id: PeriodId): Period {
  return PERIODS.find((period) => period.id === id) ?? PERIODS[2];
}
