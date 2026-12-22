import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { updateTank } from "../../api/client";
import type { Item, ShopItem, Tank, WaterRange } from "../../api/types";
import ItemIcon from "../../fish/ItemIcon";
import { useAct, useBusy, usePlayer } from "../../state/store";
import { Panel, Pearls } from "../../ui";
import { levelTone } from "../../ui/helpers";
import { ROOM_TEMPERATURE } from "./advice";
import { findPart, MAX_LEVEL, SUPPLIES_EQUIPMENT } from "./equipment";
import type { PartKind } from "./equipment";
import HeaterControl from "./HeaterControl";
import Switch from "./Switch";
import styles from "./water.module.css";

type EquipmentPanelProps = {
  tank: Tank;
  /** Shop entries, used for part names and upgrade prices. Undefined until loaded. */
  shop: ReadonlyArray<ShopItem> | undefined;
  temperatureRange: WaterRange | undefined;
};

type PartProps = {
  icon: Pick<Item, "category" | "equipment_kind">;
  name: string;
  /** Right of the name: the level in words, or a control. */
  aside: ReactNode;
  children: ReactNode;
};

function Part({ icon, name, aside, children }: PartProps) {
  return (
    <li className={styles.part}>
      <ItemIcon item={icon} size="sm" />
      <div className={styles.partBody}>
        <div className={styles.partHead}>
          <h3>{name}</h3>
          <span className={styles.partLevel}>{aside}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

/** "Upgrade to Canister Filter" with its price, linking to the equipment shelf. */
function UpgradeLink({ shop, kind, level, verb }: { shop: ReadonlyArray<ShopItem> | undefined; kind: PartKind; level: number; verb: "Fit the" | "Upgrade to" }) {
  const { pearls } = usePlayer();
  if (level >= MAX_LEVEL[kind]) return null;
  const next = findPart(shop, kind, level + 1);
  if (!next) {
    return (
      <p className={styles.partLink}>
        <Link to={SUPPLIES_EQUIPMENT}>{verb === "Fit the" ? "Find one in supplies" : "See the upgrade in supplies"}</Link>
      </p>
    );
  }
  return (
    <p className={styles.partLink}>
      <Link to={SUPPLIES_EQUIPMENT}>
        {verb} {next.item.name}
      </Link>
      <Pearls amount={next.item.pearl_cost} tone={next.item.pearl_cost > pearls ? "short" : "muted"} />
    </p>
  );
}

function levelWords(level: number, kind: PartKind): string {
  return level >= MAX_LEVEL[kind] ? `Level ${level}, the strongest` : `Level ${level} of ${MAX_LEVEL[kind]}`;
}

/** What is fitted to the tank, the two settings a keeper controls, and the next upgrade of each part. */
export default function EquipmentPanel({ tank, shop, temperatureRange }: EquipmentPanelProps) {
  const act = useAct();
  const anyBusy = useBusy();
  const { equipment } = tank;

  const filter = findPart(shop, "filter", equipment.filter_level);
  const heater = findPart(shop, "heater", equipment.heater_level);
  const airPump = findPart(shop, "air_pump", equipment.air_pump_level);
  const conditionTone = levelTone(equipment.filter_condition);

  return (
    <Panel title="Equipment" className={styles.areaEquipment}>
      <ul className={styles.parts}>
        <Part icon={{ category: "equipment", equipment_kind: "filter" }} name="Filter" aside={levelWords(equipment.filter_level, "filter")}>
          <p>
            {filter?.item.name ?? (equipment.filter_level <= 1 ? "Starter filter" : "Upgraded filter")}, condition{" "}
            <span className={`${styles.partFigure} num`} data-tone={conditionTone}>
              {Math.round(equipment.filter_condition)} of 100
            </span>
            .
          </p>
          <UpgradeLink shop={shop} kind="filter" level={equipment.filter_level} verb="Upgrade to" />
        </Part>

        <Part
          icon={{ category: "equipment", equipment_kind: "heater" }}
          name="Heater"
          aside={equipment.heater_level > 0 ? levelWords(equipment.heater_level, "heater") : "Not fitted"}
        >
          {equipment.heater_level > 0 ? (
            <>
              {heater && <p>{heater.item.description}</p>}
              <HeaterControl target={equipment.target_temperature} limit={equipment.max_target_temperature} range={temperatureRange} />
              <UpgradeLink shop={shop} kind="heater" level={equipment.heater_level} verb="Upgrade to" />
            </>
          ) : (
            <>
              <p>Without a heater the water follows room temperature, {ROOM_TEMPERATURE} °C.</p>
              <UpgradeLink shop={shop} kind="heater" level={0} verb="Fit the" />
            </>
          )}
        </Part>

        <Part
          icon={{ category: "equipment", equipment_kind: "air_pump" }}
          name="Air pump"
          aside={equipment.air_pump_level > 0 ? levelWords(equipment.air_pump_level, "air_pump") : "Not fitted"}
        >
          {equipment.air_pump_level > 0 ? (
            <>
              <p>{airPump?.item.name ?? "Air pump"}, bubbling oxygen into the water.</p>
              <UpgradeLink shop={shop} kind="air_pump" level={equipment.air_pump_level} verb="Upgrade to" />
            </>
          ) : (
            <>
              <p>Without a pump, oxygen depends on how crowded the tank is.</p>
              <UpgradeLink shop={shop} kind="air_pump" level={0} verb="Fit the" />
            </>
          )}
        </Part>

        <Part
          icon={{ category: "light", equipment_kind: "" }}
          name="Light"
          aside={
            <span className={styles.lightSwitch}>
              {equipment.light_on ? "On" : "Off"}
              <Switch
                checked={equipment.light_on}
                label="Tank light"
                disabled={anyBusy}
                onChange={(next) => void act("tank:light", () => updateTank({ light_on: next }), { quiet: true })}
              />
            </span>
          }
        >
          <p>While the light is on, plants take up nitrate and add oxygen, and algae clouds the water a little faster.</p>
        </Part>
      </ul>
    </Panel>
  );
}
