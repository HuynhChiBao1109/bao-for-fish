/* TEMPORARY dev harness: renders the tank page or the bare stage from mock data. Deleted before hand-off. */
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

import type { BodyShape, Catalog, Fish, FishCondition, FinKind, GameSnapshot, InventoryEntry, Item, LifeStage, PatternKind } from "../../api/types";
import "../../design/base.css";
import { useGame } from "../../state/store";
import shell from "../../shell/shell.module.css";
import TankPage from "./TankPage";
import TankStage from "./TankStage";

const params = new URLSearchParams(window.location.search);
const num = (key: string, fallback: number) => (params.has(key) ? Number(params.get(key)) : fallback);
const str = (key: string, fallback: string) => params.get(key) ?? fallback;

const species: Array<[string, string, BodyShape, number]> = [
  ["cloudscale_guppy", "Cloudscale Guppy", "guppy", 5],
  ["deepwood_tetra", "Deepwood Tetra", "tetra", 4],
  ["firetail_betta", "Firetail Betta", "betta", 7],
  ["azurefin_angelfish", "Azurefin Angelfish", "angel", 15],
  ["moonlit_goldfish", "Moonlit Goldfish", "goldfish", 18],
  ["coral_koi", "Coral Koi", "koi", 30],
  ["pearl_discus", "Pearl Discus", "discus", 16],
  ["bao_dragonfish", "Bao Dragonfish", "arowana", 45],
];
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
const fins: FinKind[] = ["round", "fork", "veil", "spike"];
const patterns: PatternKind[] = ["plain", "stripes", "spots", "patches", "gradient"];
const names = ["Bao", "Cloud", "Sunny", "Moss", "Pebble", "Mochi", "Tofu", "Nori", "Miso", "Yuzu", "Soba", "Plum", "Kiwi", "Fig"];
const conditions: FishCondition[] = ["thriving", "hungry", "sick", "healthy", "stressed", "healthy", "thriving", "critical"];
const stages: LifeStage[] = ["adult", "adult", "adult", "juvenile", "adult", "fry", "adult", "adult"];

function fish(index: number): Fish {
  const [code, name, body, adult] = species[index % species.length];
  const [primary, secondary, accent] = palettes[index % palettes.length];
  const condition = conditions[index % conditions.length];
  const stage = stages[index % stages.length];
  const now = new Date().toISOString();
  return {
    id: index + 1,
    name: names[index % names.length],
    species_code: code,
    species_name: name,
    rarity: (["common", "common", "rare", "rare", "epic", "epic", "legendary", "legendary"] as const)[index % 8],
    sex: index % 2 ? "female" : "male",
    genes: "0x00",
    look: { body, pattern: patterns[index % patterns.length], fin: fins[index % fins.length], primary, secondary, accent, shimmer: index % 3 === 0 },
    stage,
    born_at: now,
    age_days: 40,
    size_cm: adult * (stage === "fry" ? 0.2 : stage === "juvenile" ? 0.6 : 1),
    growth: 100,
    generation: 0,
    mother_id: null,
    father_id: null,
    level: 3 + index,
    xp: 320,
    fullness: condition === "hungry" ? 28 : condition === "thriving" ? 96 : 64,
    happiness: condition === "stressed" ? 31 : 80,
    health: condition === "critical" ? 14 : condition === "sick" ? 46 : 90,
    bond: 40 + index * 6,
    condition,
    disease: condition === "sick" ? "ich" : condition === "critical" ? "fin_rot" : null,
    disease_since: null,
    location: "tank",
    breed_ready_at: null,
    listing_id: null,
    chain: { status: "offchain", token_id: "", contract_address: "", chain_id: 80002, mint_tx_hash: "", minted_at: null },
    last_fed_at: null,
    last_played_at: null,
    created_at: now,
  };
}

function item(code: string, name: string, category: Item["category"], extra: Partial<Item> = {}): Item {
  return { code, name, category, rarity: "common", description: `${name}.`, pearl_cost: 10, pack_size: 1, consumable: category === "food" || category === "medicine", nutrition: 0, happiness_bonus: 0, health_bonus: 0, cures: "", equipment_kind: "", equipment_level: 0, tank_tier: "", incubation_minutes: 0, ...extra };
}

const inventory: InventoryEntry[] = [
  { item: item("flakes", "Daily Flakes", "food", { nutrition: 25 }), quantity: 20 },
  { item: item("pellets", "Sinking Pellets", "food", { nutrition: 40 }), quantity: 6 },
  { item: item("bloodworms", "Frozen Bloodworms", "food", { nutrition: 30, happiness_bonus: 10, rarity: "rare" }), quantity: 3 },
  { item: item("ich_remedy", "Ich Remedy", "medicine", { cures: "ich" }), quantity: 2 },
  { item: item("aqua", "Aqua Glow", "light", { description: "Clear turquoise daylight. Every keeper starts with it." }), quantity: 1 },
  { item: item("sunset", "Coral Sunset", "light", { description: "Warm peach and gold light, like the last hour of the day." }), quantity: 1 },
  { item: item("moon", "Moonlit Tide", "light", { description: "Cool silver-blue light for a quiet night tank." }), quantity: 1 },
  { item: item("kelp", "Kelp Forest", "plant", { description: "Tall kelp that takes up a little nitrate and adds 2 points of oxygen while the light is on." }), quantity: 1 },
  { item: item("coral", "Peach Coral", "plant", { description: "Soft coral that takes up more nitrate than kelp and adds 3 points of oxygen while the light is on." }), quantity: 1 },
  { item: item("lotus", "Sea Lotus", "plant", { description: "A flowering plant that takes up the most nitrate and adds 4 points of oxygen while the light is on." }), quantity: 1 },
  { item: item("hoop", "Coral Hoop", "toy", { description: "A hoop to swim through. Fish in the tank lose happiness 10% slower." }), quantity: 1 },
  { item: item("castle", "Sand Castle", "toy", { description: "A castle with hiding places. Fish in the tank lose happiness 15% slower." }), quantity: 1 },
  { item: item("chest", "Pearl Chest", "toy", { description: "A chest that opens and closes. Fish in the tank lose happiness 20% slower." }), quantity: 1 },
];

const count = num("fish", 7);
const quarantined = num("quarantine", 1);
const allFish = Array.from({ length: count + quarantined }, (_, index) => fish(index)).map((entry, index) => (index >= count ? { ...entry, location: "quarantine" as const, condition: "sick" as const, disease: "ich" as const } : entry));
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const snapshot: GameSnapshot = {
  player: { id: 1, wallet_address: "", is_guest: true, display_name: "Keeper", pearls: 240, level: 3, xp: 320, xp_into_level: 20, xp_for_next_level: 100, streak_days: 4, created_at: minutesAgo(9000) },
  tank: {
    id: 1,
    name: str("name", "Bao's reef"),
    tier: "standard",
    volume_liters: 60,
    capacity: 8,
    population: count,
    bioload: 62,
    water: { temperature: 24.6, ph: 7.2, ammonia: 0.1, nitrite: 0.05, nitrate: 18, oxygen: 88, clarity: num("clarity", 92), score: 84, status: "good", last_change_at: minutesAgo(60 * 50), last_test_at: minutesAgo(190) },
    equipment: { filter_level: 1, filter_condition: num("filter", 58), heater_level: num("heater", 1), target_temperature: 26, air_pump_level: num("pump", 1), light_on: str("lit", "1") !== "0" },
    decor: { light_theme: str("light", "aqua"), plant_theme: str("plants", "kelp"), toy_theme: str("toy", "hoop"), bubbles_enabled: str("bubbles", "1") !== "0" },
  },
  fish: allFish,
  eggs: [],
  inventory,
  daily_tasks: [
    { id: 1, code: "feed", title: "Feed your fish 3 times", target: 3, progress: 3, reward_pearls: 6, completed: true, claimed: false },
    { id: 2, code: "test", title: "Test the water", target: 1, progress: 0, reward_pearls: 4, completed: false, claimed: false },
    { id: 3, code: "play", title: "Play with 2 fish", target: 2, progress: 1, reward_pearls: 5, completed: false, claimed: false },
    { id: 4, code: "change", title: "Change the water", target: 1, progress: 1, reward_pearls: 8, completed: true, claimed: true },
  ],
  agenda:
    str("agenda", "1") === "0"
      ? []
      : [
          { id: "a1", kind: "treat", severity: "urgent", title: "Sunny has ich", detail: "White spots on the body. Treat with Ich Remedy before it spreads.", fish_id: 3, egg_id: null, route: "tank" },
          { id: "a2", kind: "feed", severity: "warn", title: "Cloud is hungry", detail: "Fullness is down to 28.", fish_id: 2, egg_id: null, route: "tank" },
          { id: "a3", kind: "filter", severity: "warn", title: "The filter is getting clogged", detail: "Filter condition is 58. Rinse it before waste builds up.", fish_id: null, egg_id: null, route: "water" },
          { id: "a4", kind: "claim", severity: "info", title: "A daily reward is ready", detail: "You finished 1 task today.", fish_id: null, egg_id: null, route: "logbook" },
        ],
  server_time: new Date().toISOString(),
};

const catalog: Catalog = {
  species: species.map(([code, name, body, adult]) => ({ code, name, body, rarity: "common", adult_size_cm: adult, temp_min: 22, temp_max: 28, ph_min: 6.5, ph_max: 7.5, diet: "omnivore", temperament: "peaceful", description: "" })),
  diseases: [
    { code: "ich", name: "Ich", symptoms: "Small white spots on the body and fins; the fish rubs against plants.", cause: "A parasite that takes hold when the water is cold or the fish is stressed.", treatment: "One dose of Ich Remedy. Keep the water warm and clean while it heals.", contagious: true, medicine_code: "ich_remedy" },
    { code: "fin_rot", name: "Fin rot", symptoms: "Frayed, pale fin edges.", cause: "Bacteria that thrive in dirty water.", treatment: "One dose of Fin Tonic and a water change.", contagious: false, medicine_code: "fin_tonic" },
    { code: "bloat", name: "Bloat", symptoms: "A swollen belly; the fish stops eating.", cause: "Overfeeding.", treatment: "One Epsom Salt Bath, then feed lightly.", contagious: false, medicine_code: "epsom_salt" },
  ],
  tank_tiers: [],
  rules: { water_ranges: [], breeding_fee_pearls: 20, breeding_cooldown_hours: 12, market_fee_percent: 5, market_min_price: 5, market_max_price: 5000, quarantine_capacity: 2, hatchery_capacity: 3 },
};

useGame.setState({ status: "ready", snapshot, catalog });

const view = str("view", "page");
const tankFish = snapshot.fish.filter((entry) => entry.location === "tank");

createRoot(document.getElementById("root")!).render(
  <MemoryRouter>
    {view === "stage" ? (
      <div style={{ maxWidth: num("w", 900), margin: "24px auto", padding: 16 }}>
        <TankStage tank={snapshot.tank} fish={tankFish} selectedId={num("selected", 1)} />
      </div>
    ) : (
      <main className={shell.content}>
        <TankPage />
      </main>
    )}
  </MemoryRouter>,
);
