/**
 * The tank: the keeper's home screen. The lit tank is the stage; next to it a
 * care console for the selected fish; below it what needs attention and the
 * jobs done standing at the tank.
 */
import { useMemo, useRef, useState } from "react";
import { Palette, Utensils } from "lucide-react";

import * as api from "../../api/client";
import type { TankDecor } from "../../api/types";
import PageHeader from "../../shell/PageHeader";
import { useAct, useBusy, useCatalog, useSnapshot, useStock } from "../../state/store";
import { Button } from "../../ui";
import AgendaPanel from "./AgendaPanel";
import CareConsole from "./CareConsole";
import DecorateDialog from "./DecorateDialog";
import FishDock from "./FishDock";
import QuarantinePanel from "./QuarantinePanel";
import TankCarePanel from "./TankCarePanel";
import TankStage from "./TankStage";
import TodayPanel from "./TodayPanel";
import { HUNGRY_BELOW, mostStockedFood, tankLede, worstFish } from "./tankLogic";
import { useMediaQuery } from "./useMediaQuery";
import type { StageCue } from "./useSwimmers";
import styles from "./tank.module.css";

export default function TankPage() {
  const { tank, fish, agenda, daily_tasks: dailyTasks } = useSnapshot();
  const { rules } = useCatalog();
  const act = useAct();
  const locked = useBusy();
  const feedingAll = useBusy("feed-all");
  const foods = useStock("food");
  // Two columns from 1100px; below that everything stacks.
  const wide = useMediaQuery("(min-width: 1100px)");

  const tankFish = useMemo(() => fish.filter((entry) => entry.location === "tank"), [fish]);
  const quarantineFish = useMemo(() => fish.filter((entry) => entry.location === "quarantine"), [fish]);
  const fishInView = useMemo(() => [...tankFish, ...quarantineFish], [tankFish, quarantineFish]);

  // The console opens on the fish that needs help most and then stays with
  // that fish until the keeper picks another or it leaves the tank and quarantine.
  const [selectedId, setSelectedId] = useState<number | null>(() => (worstFish(tankFish) ?? worstFish(quarantineFish))?.id ?? null);
  let selected = fishInView.find((entry) => entry.id === selectedId);
  if (!selected) {
    selected = worstFish(tankFish) ?? worstFish(quarantineFish);
    if ((selected?.id ?? null) !== selectedId) setSelectedId(selected?.id ?? null);
  }

  const [cue, setCue] = useState<StageCue | null>(null);
  const [draft, setDraft] = useState<TankDecor | null>(null);
  const consoleRef = useRef<HTMLElement>(null);
  const tankCareRef = useRef<HTMLDivElement>(null);

  // While the keeper is decorating, the tank behind the dialog wears the draft too.
  const shownTank = useMemo(() => (draft ? { ...tank, decor: draft } : tank), [tank, draft]);

  const actOut = (kind: StageCue["kind"], ids: number[]) => {
    if (ids.length > 0) setCue((previous) => ({ seq: (previous?.seq ?? 0) + 1, kind, ids }));
  };

  const reveal = (element: HTMLElement | null) => {
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    element.focus({ preventScroll: true });
  };

  /** Load a fish into the care console and bring the console into view. */
  const careFor = (fishId: number) => {
    setSelectedId(fishId);
    reveal(consoleRef.current);
  };

  const hungry = tankFish.filter((entry) => entry.fullness < HUNGRY_BELOW);
  const bulkFood = mostStockedFood(foods);

  const feedHungry = async () => {
    if (!bulkFood) return;
    const before = new Map(tankFish.map((entry) => [entry.id, entry.fullness]));
    const result = await act("feed-all", () => api.feedAllFish(bulkFood.item.code));
    if (!result) return;
    const fed = result.snapshot.fish.filter((entry) => entry.location === "tank" && entry.fullness > (before.get(entry.id) ?? Infinity)).map((entry) => entry.id);
    actOut("feed", fed);
  };

  const saveDesign = async () => {
    if (!draft) return;
    const result = await act("decorate", () => api.updateTank({ light_theme: draft.light_theme, plant_theme: draft.plant_theme, toy_theme: draft.toy_theme, bubbles_enabled: draft.bubbles_enabled }));
    if (result) setDraft(null);
  };

  const quarantine = <QuarantinePanel fish={quarantineFish} capacity={rules.quarantine_capacity} selectedId={selected?.id ?? null} onSelect={careFor} />;
  const today = <TodayPanel tasks={dailyTasks} />;

  return (
    <>
      <PageHeader
        title={tank.name}
        documentTitle="Tank"
        lede={tankLede(tank, tankFish.length, quarantineFish.length)}
        actions={
          <>
            <Button icon={<Palette size={16} aria-hidden="true" />} onClick={() => setDraft({ ...tank.decor })}>
              Decorate
            </Button>
            {hungry.length > 0 && bulkFood && (
              <Button
                variant="primary"
                icon={<Utensils size={16} aria-hidden="true" />}
                busy={feedingAll}
                disabled={locked}
                title={`Gives each hungry fish one portion of ${bulkFood.item.name}`}
                onClick={() => void feedHungry()}
              >
                Feed hungry fish
              </Button>
            )}
          </>
        }
      />

      <div className={styles.layout}>
        <div className={styles.stageBlock}>
          <TankStage
            tank={shownTank}
            fish={tankFish}
            selectedId={selected?.location === "tank" ? selected.id : null}
            onSelect={setSelectedId}
            cue={cue}
            locked={locked}
            // The switch itself shows the new state, so the toggle needs no toast.
            onToggleLight={() => void act("light", () => api.updateTank({ light_on: !tank.equipment.light_on }), { quiet: true })}
          />
          <FishDock fish={tankFish} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
        </div>

        <div className={styles.side}>
          <CareConsole
            ref={consoleRef}
            fish={selected}
            tankHasRoom={tankFish.length < tank.capacity}
            quarantineHasRoom={quarantineFish.length < rules.quarantine_capacity}
            onFed={(fishId) => actOut("feed", [fishId])}
            onPlayed={(fishId) => actOut("play", [fishId])}
          />
          {wide && quarantine}
          {wide && today}
        </div>

        <AgendaPanel className={styles.agendaBlock} items={agenda} fishInView={fishInView} onSelectFish={careFor} onTankCare={() => reveal(tankCareRef.current)} />
        {!wide && quarantine}
        <TankCarePanel ref={tankCareRef} className={styles.careBlock} tank={tank} />
        {!wide && today}
      </div>

      <DecorateDialog draft={draft} tank={tank} fish={tankFish} onChange={setDraft} onSave={() => void saveDesign()} onClose={() => setDraft(null)} />
    </>
  );
}
