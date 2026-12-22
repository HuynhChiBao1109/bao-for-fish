import { Award } from "lucide-react";

import * as api from "../../api/client";
import type { Achievement } from "../../api/types";
import { formatDate, formatNumber } from "../../lib/format";
import { useResource } from "../../state/useResource";
import { EmptyState, InlineError, Loading, Meter, Panel, Pearls } from "../../ui";
import styles from "./logbook.module.css";

function ratio(achievement: Achievement): number {
  return achievement.target > 0 ? Math.min(achievement.progress, achievement.target) / achievement.target : 0;
}

/** Unlocked first (newest on top), then the ones closest to unlocking. */
function byProgress(a: Achievement, b: Achievement): number {
  if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
  if (a.unlocked) return (b.unlocked_at ?? "").localeCompare(a.unlocked_at ?? "");
  return ratio(b) - ratio(a);
}

export default function AchievementsTab() {
  const achievements = useResource(() => api.getAchievements());

  if (achievements.loading) return <Loading label="Loading achievements" />;

  if (achievements.error && !achievements.data) return <InlineError message={achievements.error} onRetry={achievements.reload} />;

  const items = [...(achievements.data ?? [])].sort(byProgress);

  if (items.length === 0) {
    return (
      <EmptyState align="start" icon={<Award size={20} aria-hidden="true" />} title="No achievements to show">
        Milestones in keeping, breeding and trading are listed here with their rewards.
      </EmptyState>
    );
  }

  const unlocked = items.filter((item) => item.unlocked).length;

  return (
    <section className={styles.achievements} aria-label="Achievements">
      {achievements.error && <InlineError message={achievements.error} onRetry={achievements.reload} />}
      <p className={styles.summaryLine}>
        <span className="num">{unlocked}</span> of <span className="num">{items.length}</span> unlocked
      </p>
      <Panel flush>
        <ul>
          {items.map((item) => (
            <li key={item.code} className={styles.achievement} data-unlocked={item.unlocked}>
              <span className={styles.achievementIcon} aria-hidden="true">
                <Award size={18} />
              </span>
              <div className={styles.achievementText}>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
              <div className={styles.achievementProgress}>
                <Meter value={item.unlocked ? 100 : ratio(item) * 100} tone={item.unlocked ? "good" : "info"} valueText={null} />
                <span className="num">
                  {formatNumber(Math.min(item.progress, item.target))} / {formatNumber(item.target)}
                </span>
              </div>
              <div className={styles.achievementReward}>
                <Pearls amount={item.reward_pearls} signed tone={item.unlocked ? "muted" : "default"} />
              </div>
              <div className={styles.achievementWhen}>{item.unlocked ? (item.unlocked_at ? `Unlocked ${formatDate(item.unlocked_at)}` : "Unlocked") : <span className="visually-hidden">Not unlocked yet</span>}</div>
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}
