/**
 * Bao for Fish — API contract (v1).
 *
 * This file is the single source of truth for the JSON exchanged between the
 * React client and the Go API. Every field is snake_case on the wire.
 * Timestamps are RFC 3339 strings in UTC. IDs are positive integers.
 *
 * All endpoints except the two raw NFT metadata endpoints answer with
 * `Envelope<T>`.
 */

export type Envelope<T> = {
  success: boolean;
  data: T;
  error?: { code: string; message: string; details?: unknown };
};

// ---------------------------------------------------------------------------
// Shared vocabularies
// ---------------------------------------------------------------------------

export type Rarity = "common" | "rare" | "epic" | "legendary";
export type Sex = "male" | "female";
export type LifeStage = "fry" | "juvenile" | "adult";

/** Worst-first summary of how a fish is doing, derived by the server. */
export type FishCondition = "critical" | "sick" | "stressed" | "hungry" | "healthy" | "thriving";

export type DiseaseCode = "ich" | "fin_rot" | "bloat";

/**
 * Where a fish currently lives.
 * - tank: swimming in the display tank (counts against tank capacity)
 * - quarantine: isolated hospital tank (max 2 fish, never spreads disease)
 * - market: listed for sale, cannot be cared for or bred
 */
export type FishLocation = "tank" | "quarantine" | "market";

/**
 * - offchain: the fish only exists in the game database
 * - pending: a mint voucher was issued, waiting for the transaction
 * - minted: an ERC-721 token exists; the blockchain decides who owns it
 */
export type ChainStatus = "offchain" | "pending" | "minted";

export type BodyShape = "guppy" | "tetra" | "betta" | "angel" | "goldfish" | "koi" | "discus" | "arowana";
export type PatternKind = "plain" | "stripes" | "spots" | "patches" | "gradient";
export type FinKind = "round" | "fork" | "veil" | "spike";

export type WaterStatus = "pristine" | "good" | "fair" | "poor" | "toxic";
export type TankTier = "nano" | "standard" | "large" | "reef";

export type ItemCategory = "food" | "medicine" | "equipment" | "light" | "plant" | "toy" | "egg";

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

export type Player = {
  id: number;
  /** Lower-case 0x address, or "" for a guest keeper. */
  wallet_address: string;
  is_guest: boolean;
  display_name: string;
  pearls: number;
  level: number;
  xp: number;
  /** XP needed to reach the next level, and progress inside the current one. */
  xp_into_level: number;
  xp_for_next_level: number;
  /** Consecutive days with at least one care action. */
  streak_days: number;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Fish
// ---------------------------------------------------------------------------

/** How a fish is drawn. Derived from `genes` on the server; never stored by the client. */
export type FishLook = {
  body: BodyShape;
  pattern: PatternKind;
  fin: FinKind;
  /** #rrggbb */
  primary: string;
  secondary: string;
  accent: string;
  shimmer: boolean;
};

export type FishChain = {
  status: ChainStatus;
  /** Decimal string of the ERC-721 token id ("" while offchain). Equals the fish id once minted. */
  token_id: string;
  contract_address: string;
  chain_id: number;
  /** "" also for a minted fish the server found by reading the chain, without being told the transaction. */
  mint_tx_hash: string;
  minted_at: string | null;
  /** While pending: when the latest mint voucher stops working. Null otherwise. */
  mint_deadline: string | null;
};

export type Fish = {
  id: number;
  name: string;
  species_code: string;
  species_name: string;
  rarity: Rarity;
  sex: Sex;
  /** 0x-prefixed 64 hex chars. The fish's DNA; becomes the on-chain `genes` value when minted. */
  genes: string;
  look: FishLook;

  stage: LifeStage;
  born_at: string;
  age_days: number;
  size_cm: number;
  /** 0–100 progress toward the next life stage (100 once adult). */
  growth: number;
  generation: number;
  mother_id: number | null;
  father_id: number | null;

  level: number;
  xp: number;

  /** All four are 0–100, higher is better. */
  fullness: number;
  happiness: number;
  health: number;
  bond: number;

  condition: FishCondition;
  disease: DiseaseCode | null;
  disease_since: string | null;

  location: FishLocation;
  /** When this fish may breed again (null = never bred / ready now). */
  breed_ready_at: string | null;
  /** Active market listing, if location is "market". */
  listing_id: number | null;

  chain: FishChain;

  last_fed_at: string | null;
  last_played_at: string | null;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Tank
// ---------------------------------------------------------------------------

export type WaterParams = {
  /** °C */
  temperature: number;
  ph: number;
  /** ppm */
  ammonia: number;
  /** ppm */
  nitrite: number;
  /** ppm */
  nitrate: number;
  /** % saturation */
  oxygen: number;
  /** 0–100, how clear the water looks */
  clarity: number;
};

export type TankWater = WaterParams & {
  /** 0–100 overall score computed from every parameter. */
  score: number;
  status: WaterStatus;
  last_change_at: string | null;
  last_test_at: string | null;
};

export type TankEquipment = {
  /** 1–3 */
  filter_level: number;
  /** 0–100; a clogged filter stops converting waste. */
  filter_condition: number;
  /** 0 = no heater, 1–2 */
  heater_level: number;
  /** °C the heater aims for (only meaningful when heater_level > 0). */
  target_temperature: number;
  /** Highest target the fitted heater can hold, in °C; null when there is no heater. */
  max_target_temperature: number | null;
  /** 0 = none, 1–2 */
  air_pump_level: number;
  light_on: boolean;
};

export type TankDecor = {
  light_theme: string;
  plant_theme: string;
  toy_theme: string;
  bubbles_enabled: boolean;
};

export type Tank = {
  id: number;
  name: string;
  tier: TankTier;
  volume_liters: number;
  /** Max fish allowed with location "tank". */
  capacity: number;
  /** Fish currently in the display tank. */
  population: number;
  /** 0–100+; total fish size versus what the tank and filter can carry. Above 100 means overstocked. */
  bioload: number;
  water: TankWater;
  equipment: TankEquipment;
  decor: TankDecor;
};

export type WaterReading = WaterParams & {
  id: number;
  score: number;
  /** "auto" readings are recorded by the simulation, the others by keeper actions. */
  source: "auto" | "test" | "water_change";
  recorded_at: string;
};

// ---------------------------------------------------------------------------
// Supplies
// ---------------------------------------------------------------------------

export type Item = {
  code: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  description: string;
  pearl_cost: number;
  /** How many units one purchase adds (10 for a tin of flakes, 1 for a heater). */
  pack_size: number;
  /** Consumables stack in the inventory; everything else is owned once. */
  consumable: boolean;
  /** Food: fullness restored per portion. */
  nutrition: number;
  /** Food: extra happiness / health per portion. Toys: passive happiness bonus. */
  happiness_bonus: number;
  health_bonus: number;
  /** Medicine: which disease it cures ("" = none). */
  cures: DiseaseCode | "";
  /** Equipment: which part it upgrades and to which level; tank tiers use kind "tank". */
  equipment_kind: "filter" | "heater" | "air_pump" | "tank" | "";
  equipment_level: number;
  tank_tier: TankTier | "";
  /** Egg: the rarity pool it hatches from is described in `description`; minutes to incubate. */
  incubation_minutes: number;
};

export type InventoryEntry = {
  item: Item;
  quantity: number;
};

export type ShopItem = {
  item: Item;
  owned_quantity: number;
  /** False when the keeper cannot buy it right now (already owned, wrong upgrade order, ...). */
  available: boolean;
  /** Human-readable reason when `available` is false, otherwise "". */
  locked_reason: string;
};

// ---------------------------------------------------------------------------
// Hatchery
// ---------------------------------------------------------------------------

export type Egg = {
  id: number;
  species_code: string;
  species_name: string;
  /** Hidden until hatched when the egg came from a mystery box: then this is null. */
  rarity: Rarity | null;
  source: "breeding" | "shop" | "gift";
  mother_id: number | null;
  father_id: number | null;
  laid_at: string;
  hatch_at: string;
  /** Server-computed so the client does not depend on its own clock. */
  ready: boolean;
  seconds_remaining: number;
  /** 0–100 */
  progress: number;
};

export type BreedPreview = {
  can_breed: boolean;
  /** Empty when can_breed is true; otherwise one plain sentence per blocker. */
  reasons: string[];
  fee_pearls: number;
  incubation_minutes: number;
  /** Which species the egg can be, with a 0–1 chance each. */
  species_odds: Array<{ species_code: string; species_name: string; chance: number }>;
  rarity_odds: Array<{ rarity: Rarity; chance: number }>;
};

// ---------------------------------------------------------------------------
// Market (in-game, priced in pearls)
// ---------------------------------------------------------------------------

export type Listing = {
  id: number;
  fish: Fish;
  price_pearls: number;
  seller_id: number;
  seller_name: string;
  /** True for listings stocked by the game itself. */
  seller_is_house: boolean;
  mine: boolean;
  created_at: string;
};

export type ListingSort = "newest" | "price_asc" | "price_desc" | "rarity";

// ---------------------------------------------------------------------------
// Logbook
// ---------------------------------------------------------------------------

export type JournalKind =
  | "feed"
  | "play"
  | "treat"
  | "move"
  | "water_change"
  | "filter_clean"
  | "water_test"
  | "disease"
  | "recovery"
  | "growth"
  | "level_up"
  | "breed"
  | "hatch"
  | "purchase"
  | "listing"
  | "sale"
  | "adoption"
  | "mint"
  | "transfer"
  | "reward"
  | "achievement";

export type JournalEntry = {
  id: number;
  kind: JournalKind;
  /** One finished sentence, ready to show. */
  summary: string;
  fish_id: number | null;
  fish_name: string;
  pearls_delta: number;
  xp_delta: number;
  created_at: string;
};

export type DailyTask = {
  id: number;
  code: string;
  title: string;
  target: number;
  progress: number;
  reward_pearls: number;
  completed: boolean;
  claimed: boolean;
};

export type Achievement = {
  code: string;
  title: string;
  description: string;
  reward_pearls: number;
  target: number;
  progress: number;
  unlocked: boolean;
  unlocked_at: string | null;
};

export type KeeperStats = {
  days_keeping: number;
  streak_days: number;
  best_streak_days: number;
  fish_owned: number;
  species_collected: number;
  species_total: number;
  feedings: number;
  water_changes: number;
  water_tests: number;
  treatments: number;
  eggs_hatched: number;
  fish_sold: number;
  fish_bought: number;
  fish_minted: number;
  pearls_earned: number;
  pearls_spent: number;
};

/** Things that need the keeper's attention right now, most urgent first. */
export type AgendaItem = {
  id: string;
  kind:
    | "feed"
    | "treat"
    | "quarantine"
    | "water_change"
    | "filter"
    | "water_test"
    | "temperature"
    | "oxygen"
    | "overstocked"
    | "hatch"
    | "claim"
    | "restock";
  severity: "info" | "warn" | "urgent";
  title: string;
  detail: string;
  fish_id: number | null;
  egg_id: number | null;
  /** Which page solves it. */
  route: "tank" | "fish" | "water" | "hatchery" | "supplies" | "logbook";
};

// ---------------------------------------------------------------------------
// Reference data (public, cacheable)
// ---------------------------------------------------------------------------

export type Species = {
  code: string;
  name: string;
  body: BodyShape;
  rarity: Rarity;
  adult_size_cm: number;
  temp_min: number;
  temp_max: number;
  ph_min: number;
  ph_max: number;
  diet: "omnivore" | "carnivore" | "herbivore";
  temperament: "peaceful" | "semi-aggressive" | "shy";
  description: string;
};

export type Disease = {
  code: DiseaseCode;
  name: string;
  symptoms: string;
  cause: string;
  treatment: string;
  contagious: boolean;
  /** Item code of the medicine that cures it. */
  medicine_code: string;
};

export type TankTierInfo = {
  tier: TankTier;
  name: string;
  volume_liters: number;
  capacity: number;
  /** Shop item that upgrades to this tier ("" for the starting tier). */
  item_code: string;
};

/** A safe band for one water parameter. Outside warn_* is dangerous. */
export type WaterRange = {
  param: keyof WaterParams;
  label: string;
  unit: string;
  ideal_min: number;
  ideal_max: number;
  warn_min: number;
  warn_max: number;
  /** Scale ends for gauges. */
  scale_min: number;
  scale_max: number;
};

export type GameRules = {
  water_ranges: WaterRange[];
  breeding_fee_pearls: number;
  breeding_cooldown_hours: number;
  market_fee_percent: number;
  market_min_price: number;
  market_max_price: number;
  quarantine_capacity: number;
  /** Max eggs incubating at once. */
  hatchery_capacity: number;
};

export type Catalog = {
  species: Species[];
  diseases: Disease[];
  tank_tiers: TankTierInfo[];
  rules: GameRules;
};

// ---------------------------------------------------------------------------
// Snapshot and mutations
// ---------------------------------------------------------------------------

/** Everything the app shell needs. Returned by bootstrap and by every mutation. */
export type GameSnapshot = {
  player: Player;
  tank: Tank;
  /** Every fish the keeper owns, in every location. */
  fish: Fish[];
  eggs: Egg[];
  inventory: InventoryEntry[];
  daily_tasks: DailyTask[];
  agenda: AgendaItem[];
  server_time: string;
};

/** What a single keeper action did, phrased for a toast. */
export type ActionOutcome = {
  /** One finished sentence, e.g. "Bao ate the bloodworms." */
  message: string;
  /** Extra plain-sentence cautions, e.g. "Bao was already full; the leftovers fouled the water." */
  warnings: string[];
  xp_gain: number;
  pearls_delta: number;
  /** A fish or the keeper gained a level. */
  level_up: boolean;
  /** Titles of achievements unlocked by this action. */
  unlocked_achievements: string[];
  fish_id: number | null;
  egg_id: number | null;
};

export type Mutation = {
  snapshot: GameSnapshot;
  outcome: ActionOutcome;
};

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export type AuthResult = {
  /** JWT. Send as `Authorization: Bearer <token>`. */
  token: string;
  expires_at: string;
  /** True when this call created the player. */
  created: boolean;
  snapshot: GameSnapshot;
};

export type WalletChallenge = {
  /** The exact text the wallet must sign with personal_sign. */
  message: string;
  nonce: string;
  expires_at: string;
};

// ---------------------------------------------------------------------------
// Blockchain
// ---------------------------------------------------------------------------

export type ChainConfig = {
  /** False when the server has no RPC, contract address or minter key configured. */
  enabled: boolean;
  chain_id: number;
  chain_name: string;
  currency_symbol: string;
  /** Public RPC the wallet can use when adding the network ("" if unknown). */
  rpc_url: string;
  explorer_url: string;
  contract_address: string;
};

/**
 * EIP-712 typed data `MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)`.
 * uint256 values travel as decimal strings.
 */
export type MintVoucher = {
  to: string;
  token_id: string;
  genes: string;
  /** Unix seconds. */
  deadline: string;
};

export type MintVoucherResult = {
  voucher: MintVoucher;
  /** 65-byte 0x signature made by the server's minter key. */
  signature: string;
  contract_address: string;
  chain_id: number;
};
