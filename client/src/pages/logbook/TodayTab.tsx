import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Pencil } from "lucide-react";

import * as api from "../../api/client";
import type { AgendaItem, DailyTask } from "../../api/types";
import { formatDate, formatNumber, shortAddress } from "../../lib/format";
import { useAct, useBusy, useSnapshot } from "../../state/store";
import { Button, Dialog, EmptyState, Field, Meter, Panel, Pearls, Stat, Tag, TextInput } from "../../ui";
import styles from "./logbook.module.css";

const routeLabel: Record<AgendaItem["route"], string> = {
  tank: "Tank",
  fish: "Fish",
  water: "Water",
  hatchery: "Hatchery",
  supplies: "Supplies",
  logbook: "Logbook",
};

const severityLabel: Record<AgendaItem["severity"], string> = {
  urgent: "Urgent",
  warn: "Soon",
  info: "When you have time",
};

export default function TodayTab() {
  const { player, daily_tasks: tasks, agenda, fish } = useSnapshot();
  const act = useAct();
  const claiming = useBusy("claim-tasks");
  const locked = useBusy();
  const [renaming, setRenaming] = useState(false);

  const claimable = tasks.filter((task) => task.completed && !task.claimed);
  const claimTotal = claimable.reduce((sum, task) => sum + task.reward_pearls, 0);
  const allClaimed = tasks.length > 0 && tasks.every((task) => task.claimed);

  // Claiming rewards is handled right here, so the agenda lists everything else.
  const elsewhere = agenda.filter((item) => item.route !== "logbook");
  const ownedIds = new Set(fish.map((item) => item.id));

  const xpSpan = player.xp_for_next_level;
  const xpPercent = xpSpan > 0 ? (player.xp_into_level / xpSpan) * 100 : 100;

  return (
    <div className={styles.today}>
      <Panel as="aside" className={styles.keeper}>
        <div className={styles.keeperHead}>
          <h2>{player.display_name}</h2>
          <Button size="sm" variant="quiet" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => setRenaming(true)}>
            Rename
          </Button>
        </div>
        <p className={styles.keeperNote}>
          {player.is_guest ? "Guest keeper" : <span className="num">{shortAddress(player.wallet_address)}</span>}, keeping since {formatDate(player.created_at)}
        </p>

        <div className={styles.keeperFigures}>
          <Stat label="Keeper level" value={player.level} />
          <Stat label="Streak" value={formatNumber(player.streak_days)} unit={player.streak_days === 1 ? "day" : "days"} />
        </div>

        <Meter
          value={xpPercent}
          tone="info"
          label={`Progress to level ${player.level + 1}`}
          valueText={`${formatNumber(player.xp_into_level)} / ${formatNumber(xpSpan)} XP`}
        />

        <p className={styles.keeperHint}>
          {player.streak_days > 0
            ? "Care for a fish every day to keep the streak going."
            : "No streak yet. Feed or play with a fish today to start one."}
        </p>
      </Panel>

      <div className={styles.todayMain}>
        <Panel title="Daily tasks" lede="Small jobs for today. Each one pays pearls once it is done." flush>
          {tasks.length === 0 ? (
            <EmptyState align="start" title="No tasks right now">
              Daily tasks and their rewards are listed here. Check back later today.
            </EmptyState>
          ) : (
            <>
              <ul className={styles.tasks}>
                {tasks.map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </ul>
              <div className={styles.claimRow}>
                <p>
                  {claimTotal > 0 ? (
                    <>
                      Ready to claim <Pearls amount={claimTotal} signed />
                    </>
                  ) : allClaimed ? (
                    "All of today's rewards are claimed."
                  ) : (
                    "Finish a task to claim its reward."
                  )}
                </p>
                <Button variant="primary" busy={claiming} disabled={claimTotal === 0 || locked} onClick={() => void act("claim-tasks", () => api.claimDailyTasks())}>
                  Claim rewards
                </Button>
              </div>
            </>
          )}
        </Panel>

        <Panel title="Needs attention" lede="What the tank still asks of you today, most urgent first." flush>
          {elsewhere.length === 0 ? (
            <EmptyState align="start" title="Nothing else needs you right now">
              The tank has no open jobs. Come back later, or spend some time with a fish.
            </EmptyState>
          ) : (
            <ul className={styles.agenda}>
              {elsewhere.map((item) => {
                const toFish = item.route === "fish" && item.fish_id !== null && ownedIds.has(item.fish_id);
                return (
                  <li key={item.id}>
                    <Link to={toFish ? `/fish/${item.fish_id}` : `/${item.route}`} className={styles.agendaLink}>
                      <span className={styles.agendaDot} data-severity={item.severity} aria-hidden="true" />
                      <span className={styles.agendaText}>
                        <span className={styles.agendaTitle}>
                          {item.title}
                          {item.severity === "urgent" ? <Tag tone="bad">Urgent</Tag> : <span className="visually-hidden"> ({severityLabel[item.severity]})</span>}
                        </span>
                        {item.detail && <span className={styles.agendaDetail}>{item.detail}</span>}
                      </span>
                      <span className={styles.agendaGo}>
                        {routeLabel[item.route]}
                        <ChevronRight size={14} aria-hidden="true" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {renaming && <RenameDialog current={player.display_name} onClose={() => setRenaming(false)} />}
    </div>
  );
}

function TaskRow({ task }: { task: DailyTask }) {
  const percent = task.target > 0 ? (Math.min(task.progress, task.target) / task.target) * 100 : 100;
  return (
    <li className={styles.task} data-claimed={task.claimed}>
      <div className={styles.taskMain}>
        <div className={styles.taskTitle}>{task.title}</div>
        <div className={styles.taskProgress}>
          <Meter value={percent} tone={task.completed ? "good" : "info"} valueText={null} />
          <span className="num">
            {formatNumber(Math.min(task.progress, task.target))} / {formatNumber(task.target)}
          </span>
        </div>
      </div>
      <div className={styles.taskReward}>
        <Pearls amount={task.reward_pearls} signed tone={task.claimed ? "muted" : "default"} />
      </div>
      <div className={styles.taskState}>
        {task.claimed ? (
          <Tag icon={<Check size={12} aria-hidden="true" />}>Claimed</Tag>
        ) : task.completed ? (
          <Tag tone="good">Done</Tag>
        ) : (
          <span className="visually-hidden">In progress</span>
        )}
      </div>
    </li>
  );
}

function RenameDialog({ current, onClose }: { current: string; onClose: () => void }) {
  const act = useAct();
  const saving = useBusy("rename-keeper");
  const locked = useBusy();
  const formId = useId();
  const [name, setName] = useState(current);

  const trimmed = name.trim();
  const valid = trimmed.length >= 2 && trimmed.length <= 40;
  const changed = trimmed !== current;

  const save = async () => {
    if (!valid || !changed) return;
    const result = await act("rename-keeper", () => api.renamePlayer(trimmed));
    if (result) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width={440}
      title="Rename keeper"
      lede="Other keepers see this name on your market listings."
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={saving} disabled={!valid || !changed || locked}>
            Save name
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label="Keeper name" hint="2 to 40 characters." error={trimmed.length > 0 && !valid ? "Use 2 to 40 characters." : undefined}>
          <TextInput value={name} maxLength={40} onChange={(event) => setName(event.target.value)} autoFocusInDialog autoComplete="off" />
        </Field>
      </form>
    </Dialog>
  );
}
