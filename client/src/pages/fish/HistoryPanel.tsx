import { useState } from "react";
import { Link } from "react-router-dom";

import * as api from "../../api/client";
import type { Fish } from "../../api/types";
import { formatDateTime, timeAgo } from "../../lib/format";
import { useNow, useResource } from "../../state/useResource";
import { Button, InlineError, Panel, Pearls, Skeleton } from "../../ui";
import { journalTone } from "./profile";
import styles from "./profile.module.css";

/** How many entries to ask the logbook for, and how many to show before "Show all". */
const LIMIT = 20;
const PREVIEW = 8;

/** The fish's last entries in the logbook, newest first. */
export default function HistoryPanel({ fish }: { fish: Fish }) {
  const journal = useResource(() => api.getJournal({ fish_id: fish.id, limit: LIMIT }), [fish.id]);
  const now = new Date(useNow(30_000));
  const [expanded, setExpanded] = useState(false);
  const entries = journal.data ?? [];
  const shown = expanded ? entries : entries.slice(0, PREVIEW);

  return (
    <Panel title="History" aside={<Link to="/logbook">Open the logbook</Link>}>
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
            {shown.map((entry) => (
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
          {entries.length > PREVIEW && (
            <div className={styles.historyMore}>
              <Button variant="quiet" size="sm" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
                {expanded ? "Show fewer" : `Show ${entries.length - PREVIEW} more`}
              </Button>
              {expanded && entries.length >= LIMIT && <span>These are the latest {LIMIT}. The logbook has the rest.</span>}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
