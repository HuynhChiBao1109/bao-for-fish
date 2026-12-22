import type { AgendaItem, Fish } from "../../api/types";
import { Button, Panel } from "../../ui";
import ButtonLink from "./ButtonLink";
import { routeLabel, severityLabel, sortAgenda } from "./tankLogic";
import styles from "./tank.module.css";

type AgendaPanelProps = {
  items: AgendaItem[];
  /** Fish that can be loaded into the care console (display tank and quarantine). */
  fishInView: Fish[];
  onSelectFish: (fishId: number) => void;
  /** Bring the tank care block into view, for jobs that are done on this page. */
  onTankCare: () => void;
  className?: string;
};

/** What needs the keeper right now, most urgent first, each with the one step that solves it. */
export default function AgendaPanel({ items, fishInView, onSelectFish, onTankCare, className }: AgendaPanelProps) {
  const agenda = sortAgenda(items);

  return (
    <Panel title="Needs attention" className={className} flush={agenda.length > 0}>
      {agenda.length === 0 ? (
        <p className={styles.calm}>Nothing needs you right now.</p>
      ) : (
        <ul className={styles.agenda}>
          {agenda.map((item) => {
            const fish = item.fish_id === null ? undefined : fishInView.find((entry) => entry.id === item.fish_id);
            return (
              <li key={item.id} className={styles.agendaItem} data-severity={item.severity}>
                <i className={styles.severity} aria-hidden="true" />
                <div className={styles.agendaText}>
                  <strong>
                    <span className="visually-hidden">{severityLabel[item.severity]}: </span>
                    {item.title}
                  </strong>
                  {item.detail && <span>{item.detail}</span>}
                </div>
                {fish ? (
                  <Button size="sm" onClick={() => onSelectFish(fish.id)}>
                    Care for {fish.name}
                  </Button>
                ) : item.fish_id !== null ? (
                  <ButtonLink size="sm" to={`/fish/${item.fish_id}`}>
                    Open profile
                  </ButtonLink>
                ) : item.route === "tank" ? (
                  <Button size="sm" onClick={onTankCare}>
                    Go to tank care
                  </Button>
                ) : (
                  <ButtonLink size="sm" to={`/${item.route}`}>
                    {routeLabel[item.route]}
                  </ButtonLink>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
