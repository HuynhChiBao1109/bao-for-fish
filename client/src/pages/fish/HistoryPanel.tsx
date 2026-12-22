import { Link } from "react-router-dom";

import * as api from "../../api/client";
import type { Fish } from "../../api/types";
import { formatDateTime, timeAgo } from "../../lib/format";
import { useNow, useResource } from "../../state/useResource";
import { InlineError, Panel, Pearls, Skeleton } from "../../ui";
import { journalTone } from "./profile";
import styles from "./profile.module.css";

const LIMIT = 20;

/** The fish's last entries in the logbook, newest first. */
export default function HistoryPanel({ fish, className }: { fish: Fish; className?: string }) {
  const journal = useResource(() => api.getJournal({ fish_id: fish.id, limit: LIMIT }), [fish.id]);
  const now = new Date(useNow(30_000));
  const entries = journal.data ?? [];

  return (
    <Panel title="History" className={className} aside={<Link to="/logbook">Open the logbook</Link>}>
      {journal.loading ? (
        <div className={styles.historyLoading} role="status" aria-label="Loading history">
          <Skeleton height={18} width="72%" />
          <Skeleton height={18} width="58%" />
          <Skeleton height={18} width="66%" />
        </div>
      ) : journal.error && !journal.data ? (
        <InlineError message={`Could not load ${fish.name}'s history. ${journal.error}`} onRetry={journal.reload} />
      ) : entries.length === 0 ? (
        <p className={styles.quiet}>Nothing has been logged for {fish.name} yet. Feeding, play, growth and treatments will show up here.</p>
      ) : (
        <>
          <ol className={styles.timeline}>
            {entries.map((entry) => (
              <li key={entry.id} className={styles.entry} data-tone={journalTone(entry.kind)}>
                <time dateTime={entry.created_at} title={formatDateTime(entry.created_at)}>
                  {timeAgo(entry.created_at, now)}
                </time>
                <p>{entry.summary}</p>
                {(entry.xp_delta !== 0 || entry.pearls_delta !== 0) && (
                  <span className={styles.deltas}>
                    {entry.xp_delta !== 0 && (
                      <span className={`${styles.xp} num`}>
                        {entry.xp_delta > 0 ? "+" : ""}
                        {entry.xp_delta} XP
                      </span>
                    )}
                    {entry.pearls_delta !== 0 && <Pearls amount={entry.pearls_delta} signed />}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {entries.length >= LIMIT && <p className={styles.historyMore}>Showing the latest {LIMIT} entries.</p>}
        </>
      )}
    </Panel>
  );
}
