import { Link } from "react-router-dom";
import { Circle, CircleCheck } from "lucide-react";

import * as api from "../../api/client";
import type { DailyTask } from "../../api/types";
import { useAct, useBusy } from "../../state/store";
import { Button, Panel, Pearls } from "../../ui";
import styles from "./tank.module.css";

type TodayPanelProps = {
  tasks: DailyTask[];
};

/** Today's tasks and the pearls they pay. */
export default function TodayPanel({ tasks }: TodayPanelProps) {
  const act = useAct();
  const locked = useBusy();
  const claiming = useBusy("claim-tasks");
  const ready = tasks.filter((task) => task.completed && !task.claimed);
  const reward = ready.reduce((sum, task) => sum + task.reward_pearls, 0);

  return (
    <Panel title="Today" aside={<Link to="/logbook">Open logbook</Link>}>
      {tasks.length === 0 ? (
        <p className={styles.calm}>No tasks today. New ones arrive tomorrow.</p>
      ) : (
        <>
          <ul className={styles.tasks}>
            {tasks.map((task) => (
              <li key={task.id} className={styles.task} data-state={task.claimed ? "claimed" : task.completed ? "done" : "open"}>
                {task.completed ? <CircleCheck size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
                <span className={styles.taskTitle}>{task.title}</span>
                <span className={`${styles.taskProgress} num`}>
                  {task.claimed ? (
                    "Claimed"
                  ) : (
                    <>
                      {Math.min(task.progress, task.target)} / {task.target}
                      <span className="visually-hidden">{task.completed ? ", done" : " done so far"}</span>
                    </>
                  )}
                </span>
                <Pearls amount={task.reward_pearls} tone={task.claimed ? "muted" : "default"} signed />
              </li>
            ))}
          </ul>
          <div className={styles.claim}>
            <Button busy={claiming} disabled={locked || ready.length === 0} onClick={() => void act("claim-tasks", () => api.claimDailyTasks())}>
              Claim rewards
            </Button>
            <span className={styles.note}>
              {ready.length > 0 ? (
                <>
                  <Pearls amount={reward} signed /> waiting
                </>
              ) : (
                "Finish a task to earn pearls."
              )}
            </span>
          </div>
        </>
      )}
    </Panel>
  );
}
