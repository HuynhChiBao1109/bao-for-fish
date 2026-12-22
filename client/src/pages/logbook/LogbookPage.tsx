import { useSearchParams } from "react-router-dom";

import PageHeader from "../../shell/PageHeader";
import { usePlayer } from "../../state/store";
import { Tabs } from "../../ui";
import type { TabOption } from "../../ui";
import AchievementsTab from "./AchievementsTab";
import JournalTab from "./JournalTab";
import StatsTab from "./StatsTab";
import TodayTab from "./TodayTab";
import styles from "./logbook.module.css";

type LogbookTab = "today" | "journal" | "achievements" | "stats";

const TABS: ReadonlyArray<TabOption<LogbookTab>> = [
  { id: "today", label: "Today" },
  { id: "journal", label: "Journal" },
  { id: "achievements", label: "Achievements" },
  { id: "stats", label: "Stats" },
];

export default function LogbookPage() {
  const player = usePlayer();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab: LogbookTab = TABS.find((option) => option.id === requested)?.id ?? "today";

  const setTab = (next: LogbookTab) => {
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === "today") params.delete("tab");
        else params.set("tab", next);
        return params;
      },
      { replace: true },
    );
  };

  return (
    <>
      <PageHeader title="Logbook" lede="Today's tasks, a journal of everything that happened in your tank, and what you have achieved as a keeper." />

      <div className={styles.tabsRow}>
        <Tabs label="Logbook sections" options={TABS} value={tab} onChange={setTab} />
      </div>

      {tab === "today" && <TodayTab />}
      {/* Keyed by keeper: signing in or out starts the journal from scratch. */}
      {tab === "journal" && <JournalTab key={player.id} />}
      {tab === "achievements" && <AchievementsTab />}
      {tab === "stats" && <StatsTab />}
    </>
  );
}
