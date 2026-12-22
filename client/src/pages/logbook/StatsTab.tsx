import type { ReactNode } from "react";

import * as api from "../../api/client";
import type { KeeperStats } from "../../api/types";
import { formatNumber } from "../../lib/format";
import { useResource } from "../../state/useResource";
import { InlineError, Loading, Panel, Pearls } from "../../ui";
import styles from "./logbook.module.css";

type Line = [label: string, value: ReactNode];

function days(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? "day" : "days"}`;
}

function groups(stats: KeeperStats): Array<{ title: string; lines: Line[] }> {
  return [
    {
      title: "Keeping",
      lines: [
        ["Days keeping", days(stats.days_keeping)],
        ["Current streak", days(stats.streak_days)],
        ["Best streak", days(stats.best_streak_days)],
        ["Fish in your care", formatNumber(stats.fish_owned)],
        ["Species collected", `${formatNumber(stats.species_collected)} of ${formatNumber(stats.species_total)}`],
      ],
    },
    {
      title: "Care",
      lines: [
        ["Feedings", formatNumber(stats.feedings)],
        ["Water changes", formatNumber(stats.water_changes)],
        ["Water tests", formatNumber(stats.water_tests)],
        ["Treatments", formatNumber(stats.treatments)],
        ["Eggs hatched", formatNumber(stats.eggs_hatched)],
      ],
    },
    {
      title: "Trade and chain",
      lines: [
        ["Fish sold", formatNumber(stats.fish_sold)],
        ["Fish adopted", formatNumber(stats.fish_bought)],
        ["Fish minted on-chain", formatNumber(stats.fish_minted)],
        ["Pearls earned", <Pearls amount={stats.pearls_earned} />],
        ["Pearls spent", <Pearls amount={stats.pearls_spent} />],
      ],
    },
  ];
}

export default function StatsTab() {
  const stats = useResource(() => api.getStats());

  if (stats.loading) return <Loading label="Adding up your figures" />;

  if (!stats.data) return <InlineError message={stats.error || "Could not load your figures."} onRetry={stats.reload} />;

  return (
    <section aria-label="Lifetime figures">
      {stats.error && <InlineError message={stats.error} onRetry={stats.reload} />}
      <Panel title="Lifetime figures" lede="Everything since you started keeping.">
        <div className={styles.statGroups}>
          {groups(stats.data).map((group) => (
            <div key={group.title}>
              <h3 className={styles.statTitle}>{group.title}</h3>
              <dl className={styles.statList}>
                {group.lines.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="num">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Panel>
    </section>
  );
}
