/**
 * Design kit: every shared primitive on one page, with no server needed.
 * Open /kit while building a page to see what already exists.
 */
import { useState } from "react";
import { Droplets, Utensils } from "lucide-react";

import type { BodyShape, DiseaseCode, FinKind, Fish, FishLook, PatternKind, Rarity, WaterRange } from "../../api/types";
import EggSprite from "../../fish/EggSprite";
import FishPlate from "../../fish/FishPlate";
import FishSprite from "../../fish/FishSprite";
import { FishRow, FishTile } from "../../fish/FishTile";
import { ChainTag, ConditionTag, DiseaseTag, RarityTag, StageTag } from "../../fish/tags";
import { Button, ButtonLink, Dialog, EmptyState, Field, Meter, Panel, Pearls, RangeGauge, Select, Stat, Tabs, Tag, TextInput } from "../../ui";
import styles from "./kit.module.css";

const bodies: BodyShape[] = ["guppy", "tetra", "betta", "angel", "goldfish", "koi", "discus", "arowana"];
const fins: FinKind[] = ["round", "fork", "veil", "spike"];
const patterns: PatternKind[] = ["plain", "stripes", "spots", "patches", "gradient"];
const palettes: Array<[string, string, string]> = [
  ["#ffb347", "#fff3d6", "#ff7d4d"],
  ["#5fd3c4", "#e9fff9", "#2f9fb8"],
  ["#ff8fa3", "#ffe3ea", "#e2557b"],
  ["#8fb8ff", "#eef4ff", "#5a7fe0"],
  ["#ffd966", "#fffbe0", "#f2a93b"],
  ["#f4f1ea", "#ff6b4a", "#ffb199"],
  ["#c9a8ff", "#f5edff", "#9b6dff"],
  ["#e8c35a", "#fff4c2", "#b8862b"],
];

function look(index: number, overrides: Partial<FishLook> = {}): FishLook {
  const [primary, secondary, accent] = palettes[index % palettes.length];
  return { body: bodies[index % bodies.length], fin: fins[index % fins.length], pattern: patterns[index % patterns.length], primary, secondary, accent, shimmer: index % 3 === 0, ...overrides };
}

function demoFish(index: number, overrides: Partial<Fish> = {}): Fish {
  const rarities: Rarity[] = ["common", "rare", "epic", "legendary"];
  return {
    id: index + 1,
    name: ["Bao", "Cloud", "Sunny", "Moss"][index % 4],
    species_code: "demo",
    species_name: ["Cloudscale Guppy", "Azurefin Angelfish", "Firetail Betta", "Deepwood Tetra"][index % 4],
    rarity: rarities[index % 4],
    sex: index % 2 ? "female" : "male",
    genes: "0x00",
    look: look(index),
    stage: "adult",
    born_at: new Date().toISOString(),
    age_days: 40,
    size_cm: 6,
    growth: 100,
    generation: 0,
    mother_id: null,
    father_id: null,
    level: 3 + index,
    xp: 320,
    fullness: 72,
    happiness: 80,
    health: 90,
    bond: 55,
    condition: (["thriving", "hungry", "sick", "healthy"] as const)[index % 4],
    disease: index % 4 === 2 ? "ich" : null,
    disease_since: null,
    location: "tank",
    breed_ready_at: null,
    listing_id: null,
    chain: { status: index === 0 ? "minted" : "offchain", token_id: "", contract_address: "", chain_id: 80002, mint_tx_hash: "", minted_at: null, mint_deadline: null },
    last_fed_at: null,
    last_played_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

const ranges: WaterRange[] = [
  { param: "temperature", label: "Temperature", unit: "°C", ideal_min: 24, ideal_max: 27, warn_min: 22, warn_max: 29, scale_min: 16, scale_max: 34 },
  { param: "ph", label: "pH", unit: "", ideal_min: 6.8, ideal_max: 7.6, warn_min: 6.4, warn_max: 8, scale_min: 5.5, scale_max: 9 },
  { param: "ammonia", label: "Ammonia", unit: "ppm", ideal_min: 0, ideal_max: 0.25, warn_min: 0, warn_max: 0.5, scale_min: 0, scale_max: 4 },
  { param: "oxygen", label: "Oxygen", unit: "%", ideal_min: 80, ideal_max: 100, warn_min: 70, warn_max: 100, scale_min: 30, scale_max: 100 },
];
const sample = [26.4, 6.5, 0.9, 88];

export default function KitPage() {
  const [tab, setTab] = useState<"care" | "decor" | "log">("care");
  const [open, setOpen] = useState(false);
  const diseases: Array<DiseaseCode | null> = [null, "ich", "fin_rot", "bloat"];

  return (
    <div className={styles.page}>
      <header>
        <h1>Design kit</h1>
        <p className={styles.lede}>A dim room with one lit tank. Chrome is matte; only water glows. Colour carries meaning, never decoration.</p>
      </header>

      <Panel title="Fish" lede="Eight body shapes, four tails, five patterns. Drawn from genes by FishSprite.">
        <div className={styles.grid}>
          {bodies.map((body, index) => (
            <figure key={body} className={styles.cell}>
              <FishPlate fish={{ look: look(index, { body }), disease: null, stage: "adult", name: body }} animated />
              <figcaption>
                {body}, {look(index).fin} tail, {look(index).pattern}
              </figcaption>
            </figure>
          ))}
        </div>
        <div className={styles.rowWrap}>
          {fins.map((fin, index) => (
            <FishSprite key={fin} look={look(1, { fin, body: "guppy", pattern: patterns[index] })} size={110} title={`${fin} tail`} />
          ))}
          {diseases.map((disease) => (
            <FishSprite key={disease ?? "ok"} look={look(4, { body: "goldfish", pattern: "plain" })} size={110} disease={disease} title={disease ?? "healthy"} />
          ))}
        </div>
        <div className={styles.rowWrap}>
          <EggSprite rarity={null} progress={10} />
          <EggSprite rarity="rare" progress={55} />
          <EggSprite rarity="epic" progress={80} />
          <EggSprite rarity="legendary" progress={100} ready />
        </div>
      </Panel>

      <div className={styles.two}>
        <Panel title="Tiles and rows">
          <div className={styles.tiles}>
            <FishTile fish={demoFish(0)} onClick={() => undefined} animated />
            <FishTile fish={demoFish(2)} onClick={() => undefined} selected />
            <FishTile fish={demoFish(1)} footer={<Pearls amount={120} />} hideCondition />
          </div>
          <div className={styles.stack}>
            <FishRow fish={demoFish(3)} onClick={() => undefined} aside={<ConditionTag condition="healthy" />} />
            <FishRow fish={demoFish(1, { stage: "fry" })} onClick={() => undefined} disabled reason="Still a fry" />
          </div>
        </Panel>

        <Panel title="Controls" aside={<Tabs label="Example tabs" value={tab} onChange={setTab} options={[{ id: "care", label: "Care" }, { id: "decor", label: "Decor", count: 9 }, { id: "log", label: "Log" }]} />}>
          <div className={styles.rowWrap}>
            <Button variant="primary" icon={<Utensils size={16} />}>
              Feed Bao
            </Button>
            <Button icon={<Droplets size={16} />}>Change water</Button>
            <Button variant="quiet">Cancel</Button>
            <Button variant="danger">Remove listing</Button>
            <Button busy>Saving</Button>
            <Button size="sm">Small</Button>
            <Button onClick={() => setOpen(true)}>Open dialog</Button>
            <ButtonLink to="/tank">Open the tank</ButtonLink>
            <ButtonLink href="https://metamask.io" variant="quiet">
              Get a wallet
            </ButtonLink>
          </div>
          <div className={styles.rowWrap}>
            <RarityTag rarity="common" />
            <RarityTag rarity="rare" />
            <RarityTag rarity="epic" />
            <RarityTag rarity="legendary" />
            <ConditionTag condition="thriving" />
            <ConditionTag condition="hungry" />
            <ConditionTag condition="critical" />
            <DiseaseTag disease="fin_rot" />
            <StageTag stage="juvenile" />
            <ChainTag status="minted" />
            <Tag tone="info">Info</Tag>
          </div>
          <div className={styles.rowWrap}>
            <Pearls amount={1280} />
            <Pearls amount={12} signed />
            <Pearls amount={300} tone="short" />
            <Stat label="Water score" value={82} unit="/ 100" />
            <Stat label="Streak" value="5 days" size="sm" />
          </div>
          <div className={styles.fields}>
            <Field label="Fish name" hint="1 to 24 characters">
              <TextInput defaultValue="Bao" />
            </Field>
            <Field label="Sort by">
              <Select defaultValue="newest">
                <option value="newest">Newest</option>
                <option value="price">Price</option>
              </Select>
            </Field>
          </div>
        </Panel>
      </div>

      <div className={styles.two}>
        <Panel title="Meters" lede="For 0 to 100 values where higher is better.">
          <div className={styles.stack}>
            <Meter value={86} label="Fullness" />
            <Meter value={48} label="Happiness" />
            <Meter value={18} label="Health" />
            <Meter value={64} label="Bond" tone="info" valueText="64%" />
          </div>
        </Panel>
        <Panel title="Range gauges" lede="Water readings on a test-strip scale: coral is dangerous, gold is caution, green is ideal.">
          <div className={styles.stack}>
            {ranges.map((range, index) => (
              <div key={range.param}>
                <div className={styles.gaugeTop}>
                  <span>{range.label}</span>
                  <b className="num">
                    {sample[index]} {range.unit}
                  </b>
                </div>
                <RangeGauge value={sample[index]} range={range} />
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="Empty state" tone="sunken">
        <EmptyState title="No eggs are incubating" action={<Button variant="primary">Pair two fish</Button>}>
          Pair two adult fish in the hatchery, or buy an egg from supplies.
        </EmptyState>
      </Panel>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Change 25% of the water?"
        lede="This lowers ammonia, nitrite and nitrate by a quarter."
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Change water
            </Button>
          </>
        }
      >
        <p>Fish stay calm during a 25% change. A 50% change is stronger but stresses them a little.</p>
      </Dialog>
    </div>
  );
}
