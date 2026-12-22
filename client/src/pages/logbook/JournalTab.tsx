import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";

import type { JournalEntry } from "../../api/types";
import { formatNumber, formatTime } from "../../lib/format";
import { useFishList } from "../../state/store";
import { Button, EmptyState, Field, InlineError, Loading, Pearls, Select } from "../../ui";
import { groupByDay, kindIcon, kindLabel, kindTone, THEMES } from "./journalKinds";
import type { JournalTheme } from "./journalKinds";
import { useJournal } from "./useJournal";
import styles from "./logbook.module.css";

export default function JournalTab() {
  const journal = useJournal();
  const fishList = useFishList();
  const [theme, setTheme] = useState<JournalTheme>("all");

  const ownedIds = new Set(fishList.map((fish) => fish.id));
  const active = THEMES.find((option) => option.id === theme) ?? THEMES[0];
  const visible = active.kinds ? journal.entries.filter((entry) => active.kinds?.includes(entry.kind)) : journal.entries;
  const days = groupByDay(visible);

  if (!journal.loaded) return <Loading label="Opening the journal" />;

  if (journal.error && journal.entries.length === 0) return <InlineError message={journal.error} onRetry={journal.reload} />;

  if (journal.entries.length === 0) {
    return (
      <EmptyState align="start" icon={<BookOpen size={20} aria-hidden="true" />} title="The journal is empty" action={<Link to="/tank">Go to the tank</Link>}>
        Every feeding, water change, hatch and trade is written down here. Care for a fish and the first entry appears.
      </EmptyState>
    );
  }

  return (
    <section className={styles.journal} aria-label="Journal">
      <div className={styles.journalBar}>
        <Field label="Show" className={styles.themeField}>
          <Select value={theme} onChange={(event) => setTheme(event.target.value as JournalTheme)}>
            {THEMES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <p className={styles.journalCount}>
          {theme === "all" ? (
            <>
              <span className="num">{formatNumber(journal.entries.length)}</span> {journal.entries.length === 1 ? "entry" : "entries"}
              {journal.exhausted ? "" : " loaded"}
            </>
          ) : (
            <>
              <span className="num">{formatNumber(visible.length)}</span> of <span className="num">{formatNumber(journal.entries.length)}</span> loaded entries
            </>
          )}
        </p>
      </div>

      {journal.error && <InlineError message={journal.error} onRetry={journal.reload} />}

      {days.length === 0 ? (
        <EmptyState align="start" title={`No ${active.label.toLowerCase()} entries here`}>
          {journal.exhausted
            ? "Nothing of this kind has happened in your tank yet."
            : `None of the ${formatNumber(journal.entries.length)} most recent entries are of this kind. Load older entries to look further back.`}
        </EmptyState>
      ) : (
        days.map((group) => (
          <div key={group.day} className={styles.day}>
            <h2 className={styles.dayTitle}>{group.day}</h2>
            <ol className={styles.entries}>
              {group.entries.map((entry) => (
                <EntryRow key={entry.id} entry={entry} linkFish={entry.fish_id !== null && ownedIds.has(entry.fish_id)} />
              ))}
            </ol>
          </div>
        ))
      )}

      <div className={styles.journalEnd}>
        {journal.moreError && <InlineError message={journal.moreError} />}
        {journal.exhausted ? (
          <p>That is the whole journal.</p>
        ) : (
          <Button busy={journal.loadingMore} onClick={journal.loadMore}>
            Load older entries
          </Button>
        )}
      </div>
    </section>
  );
}

function EntryRow({ entry, linkFish }: { entry: JournalEntry; linkFish: boolean }) {
  const Icon = kindIcon[entry.kind] ?? BookOpen;
  const hasDeltas = entry.pearls_delta !== 0 || entry.xp_delta !== 0;

  return (
    <li className={styles.entry}>
      <time className={`${styles.entryTime} num`} dateTime={entry.created_at}>
        {formatTime(entry.created_at)}
      </time>
      <span className={styles.entryIcon} data-tone={kindTone[entry.kind] ?? "neutral"}>
        <Icon size={15} aria-hidden="true" />
        <span className="visually-hidden">{kindLabel[entry.kind] ?? "Entry"}</span>
      </span>
      <p className={styles.entryBody}>
        {entry.summary}
        {linkFish && (
          <>
            {" "}
            <Link to={`/fish/${entry.fish_id}`}>{entry.fish_name ? `View ${entry.fish_name}` : "View fish"}</Link>
          </>
        )}
      </p>
      {hasDeltas && (
        <span className={styles.entryDeltas}>
          {entry.pearls_delta !== 0 && <Pearls amount={entry.pearls_delta} signed />}
          {entry.xp_delta !== 0 && (
            <span className={`${styles.xp} num`}>
              {entry.xp_delta > 0 ? "+" : ""}
              {formatNumber(entry.xp_delta)} XP
            </span>
          )}
        </span>
      )}
    </li>
  );
}
