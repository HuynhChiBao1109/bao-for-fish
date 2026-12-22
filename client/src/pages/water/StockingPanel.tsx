import { Link } from "react-router-dom";

import type { Tank, TankTierInfo } from "../../api/types";
import { formatNumber } from "../../lib/format";
import type { Tone } from "../../lib/water";
import { Meter, Panel, Tag } from "../../ui";
import { SUPPLIES_EQUIPMENT } from "./equipment";
import styles from "./water.module.css";

type StockingPanelProps = {
  tank: Tank;
  tiers: ReadonlyArray<TankTierInfo>;
};

function bioloadTone(bioload: number): Tone {
  if (bioload > 100) return "bad";
  if (bioload >= 85) return "warn";
  return "good";
}

/** How much life the tank carries against what it can carry. */
export default function StockingPanel({ tank, tiers }: StockingPanelProps) {
  const tier = tiers.find((entry) => entry.tier === tank.tier);
  const next = tiers.filter((entry) => entry.volume_liters > tank.volume_liters).sort((a, b) => a.volume_liters - b.volume_liters)[0];
  const overstocked = tank.bioload > 100;
  const full = tank.population >= tank.capacity;

  return (
    <Panel title="Stocking" className={styles.areaStocking}>
      <div className={styles.stockingBox}>
        <div className={styles.stocking}>
          <dl className={styles.facts}>
            <div>
              <dt>Tank</dt>
              <dd>{tier?.name ?? tank.name}</dd>
            </div>
            <div>
              <dt>Volume</dt>
              <dd className="num">{formatNumber(tank.volume_liters)} litres</dd>
            </div>
            <div>
              <dt>Fish</dt>
              <dd className="num">
                {tank.population} of {tank.capacity}
                {full && <Tag tone="warn">Full</Tag>}
              </dd>
            </div>
          </dl>

          <div className={styles.bioload}>
            <Meter value={Math.min(tank.bioload, 100)} label="Bioload" valueText={`${Math.round(tank.bioload)}%`} tone={bioloadTone(tank.bioload)} />
            <p data-tone={overstocked ? "bad" : undefined}>
              {overstocked
                ? "The tank is overstocked: the fish make waste faster than the water can carry. Move fish to quarantine or sell some, or fit a stronger filter."
                : "Bioload is the size of your fish against what the tank and filter can carry. The higher it is, the faster the water gets dirty; above 100% the tank is overstocked."}
            </p>
            {next && (
              <p>
                Next size up: <Link to={SUPPLIES_EQUIPMENT}>{next.name}</Link>, {formatNumber(next.volume_liters)} litres with room for {next.capacity} fish.
              </p>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}
