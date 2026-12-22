import { useMemo } from "react";

import { getShop } from "../../api/client";
import PageHeader from "../../shell/PageHeader";
import { useCatalog, useTank } from "../../state/store";
import { useResource } from "../../state/useResource";
import { assessWater, findFocus, waterLede } from "./advice";
import CarePanel from "./CarePanel";
import EquipmentPanel from "./EquipmentPanel";
import HistoryPanel from "./HistoryPanel";
import ReadingsPanel from "./ReadingsPanel";
import StockingPanel from "./StockingPanel";
import styles from "./water.module.css";

/**
 * The water lab: what the water holds, what to do about it, what is fitted to
 * the tank, and how each reading has moved.
 */
export default function WaterPage() {
  const tank = useTank();
  const catalog = useCatalog();
  const ranges = catalog.rules.water_ranges;

  const assessments = useMemo(() => assessWater(tank, ranges), [tank, ranges]);
  const focus = useMemo(() => findFocus(tank, assessments), [tank, assessments]);

  // Part names and upgrade prices. Equipment is only bought on the supplies page, so one load is enough.
  const shop = useResource(getShop, [], { followSnapshot: false });

  return (
    <>
      <PageHeader title="Water lab" lede={waterLede(tank, focus)} />
      <div className={styles.layout}>
        <ReadingsPanel assessments={assessments} />
        <CarePanel tank={tank} focus={focus} />
        <EquipmentPanel tank={tank} shop={shop.data} temperatureRange={ranges.find((range) => range.param === "temperature")} />
        <StockingPanel tank={tank} tiers={catalog.tank_tiers} />
      </div>
      <HistoryPanel ranges={ranges} water={tank.water} initialParam={focus.param ?? ranges[0]?.param ?? "temperature"} />
    </>
  );
}
