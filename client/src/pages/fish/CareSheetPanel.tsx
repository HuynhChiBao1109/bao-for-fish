import { Link } from "react-router-dom";
import { Check, TriangleAlert } from "lucide-react";

import type { Fish } from "../../api/types";
import { capitalize, formatDecimal } from "../../lib/format";
import { useCatalog, useTank } from "../../state/store";
import { Panel, RangeGauge } from "../../ui";
import { phFit, temperatureFit } from "./profile";
import type { WaterFit } from "./profile";
import styles from "./profile.module.css";

/** What this species needs, set against the water it is actually living in. */
export default function CareSheetPanel({ fish }: { fish: Fish }) {
  const { species: allSpecies, rules } = useCatalog();
  const { water } = useTank();
  const species = allSpecies.find((entry) => entry.code === fish.species_code);

  if (!species) {
    return (
      <Panel title="Care sheet">
        <p className={styles.quiet}>There is no care sheet for {fish.species_name} in the catalog.</p>
      </Panel>
    );
  }

  const fits = [
    { label: "Temperature", fit: temperatureFit(species, water, rules.water_ranges) },
    { label: "pH", fit: phFit(species, water, rules.water_ranges) },
  ];
  const mismatch = fits.some((entry) => entry.fit.tone === "warn");

  return (
    <Panel title="Care sheet" lede={species.description}>
      <dl className={styles.sheetFacts}>
        <div>
          <dt>Diet</dt>
          <dd>{capitalize(species.diet)}</dd>
        </div>
        <div>
          <dt>Temperament</dt>
          <dd>{capitalize(species.temperament)}</dd>
        </div>
        <div>
          <dt>Adult size</dt>
          <dd className="num">{formatDecimal(species.adult_size_cm)} cm</dd>
        </div>
      </dl>

      {fits.map(({ label, fit }) => (
        <WaterFitRow key={label} label={label} fit={fit} />
      ))}

      {mismatch && (
        <p className={styles.sheetLink}>
          <Link to="/water">Adjust the water in the water lab</Link>
        </p>
      )}
    </Panel>
  );
}

function WaterFitRow({ label, fit }: { label: string; fit: WaterFit }) {
  const Icon = fit.tone === "good" ? Check : TriangleAlert;
  return (
    <div className={styles.fit}>
      <div className={styles.fitTop}>
        <h3>{label}</h3>
        <span className="num">
          Tank at <b>{fit.reading}</b>
          {!fit.range && `, prefers ${fit.preferred}`}
        </span>
      </div>
      {fit.range && <RangeGauge value={fit.value} range={fit.range} />}
      <p className={styles.fitNote} data-tone={fit.tone}>
        <Icon size={15} aria-hidden="true" />
        {fit.sentence}
      </p>
    </div>
  );
}
