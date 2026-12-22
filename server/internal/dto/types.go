// Package dto defines the JSON the API answers with. The shapes mirror
// client/src/api/types.ts field for field: snake_case keys, RFC 3339 UTC
// timestamps, [] for empty lists and null only where the contract says so.
package dto

type Player struct {
	ID             uint   `json:"id"`
	WalletAddress  string `json:"wallet_address"`
	IsGuest        bool   `json:"is_guest"`
	DisplayName    string `json:"display_name"`
	Pearls         int    `json:"pearls"`
	Level          int    `json:"level"`
	XP             int    `json:"xp"`
	XPIntoLevel    int    `json:"xp_into_level"`
	XPForNextLevel int    `json:"xp_for_next_level"`
	StreakDays     int    `json:"streak_days"`
	CreatedAt      string `json:"created_at"`
}

type FishLook struct {
	Body      string `json:"body"`
	Pattern   string `json:"pattern"`
	Fin       string `json:"fin"`
	Primary   string `json:"primary"`
	Secondary string `json:"secondary"`
	Accent    string `json:"accent"`
	Shimmer   bool   `json:"shimmer"`
}

type FishChain struct {
	Status          string  `json:"status"`
	TokenID         string  `json:"token_id"`
	ContractAddress string  `json:"contract_address"`
	ChainID         int64   `json:"chain_id"`
	MintTxHash      string  `json:"mint_tx_hash"`
	MintedAt        *string `json:"minted_at"`
	// MintDeadline is when the latest mint voucher of a pending fish
	// expires; null for every other fish.
	MintDeadline *string `json:"mint_deadline"`
}

type Fish struct {
	ID          uint     `json:"id"`
	Name        string   `json:"name"`
	SpeciesCode string   `json:"species_code"`
	SpeciesName string   `json:"species_name"`
	Rarity      string   `json:"rarity"`
	Sex         string   `json:"sex"`
	Genes       string   `json:"genes"`
	Look        FishLook `json:"look"`

	Stage      string  `json:"stage"`
	BornAt     string  `json:"born_at"`
	AgeDays    int     `json:"age_days"`
	SizeCM     float64 `json:"size_cm"`
	Growth     int     `json:"growth"`
	Generation int     `json:"generation"`
	MotherID   *uint   `json:"mother_id"`
	FatherID   *uint   `json:"father_id"`

	Level int `json:"level"`
	XP    int `json:"xp"`

	Fullness  int `json:"fullness"`
	Happiness int `json:"happiness"`
	Health    int `json:"health"`
	Bond      int `json:"bond"`

	Condition    string  `json:"condition"`
	Disease      *string `json:"disease"`
	DiseaseSince *string `json:"disease_since"`

	Location     string  `json:"location"`
	BreedReadyAt *string `json:"breed_ready_at"`
	ListingID    *uint   `json:"listing_id"`

	Chain FishChain `json:"chain"`

	LastFedAt    *string `json:"last_fed_at"`
	LastPlayedAt *string `json:"last_played_at"`
	CreatedAt    string  `json:"created_at"`
}

type TankWater struct {
	Temperature  float64 `json:"temperature"`
	PH           float64 `json:"ph"`
	Ammonia      float64 `json:"ammonia"`
	Nitrite      float64 `json:"nitrite"`
	Nitrate      float64 `json:"nitrate"`
	Oxygen       float64 `json:"oxygen"`
	Clarity      float64 `json:"clarity"`
	Score        int     `json:"score"`
	Status       string  `json:"status"`
	LastChangeAt *string `json:"last_change_at"`
	LastTestAt   *string `json:"last_test_at"`
}

type TankEquipment struct {
	FilterLevel       int     `json:"filter_level"`
	FilterCondition   int     `json:"filter_condition"`
	HeaterLevel       int     `json:"heater_level"`
	TargetTemperature float64 `json:"target_temperature"`
	// MaxTargetTemperature is the warmest target the fitted heater can hold,
	// in °C; null when the tank has no heater.
	MaxTargetTemperature *float64 `json:"max_target_temperature"`
	AirPumpLevel         int      `json:"air_pump_level"`
	LightOn              bool     `json:"light_on"`
}

type TankDecor struct {
	LightTheme     string `json:"light_theme"`
	PlantTheme     string `json:"plant_theme"`
	ToyTheme       string `json:"toy_theme"`
	BubblesEnabled bool   `json:"bubbles_enabled"`
}

type Tank struct {
	ID           uint          `json:"id"`
	Name         string        `json:"name"`
	Tier         string        `json:"tier"`
	VolumeLiters int           `json:"volume_liters"`
	Capacity     int           `json:"capacity"`
	Population   int           `json:"population"`
	Bioload      int           `json:"bioload"`
	Water        TankWater     `json:"water"`
	Equipment    TankEquipment `json:"equipment"`
	Decor        TankDecor     `json:"decor"`
}

type WaterReading struct {
	ID          uint    `json:"id"`
	Temperature float64 `json:"temperature"`
	PH          float64 `json:"ph"`
	Ammonia     float64 `json:"ammonia"`
	Nitrite     float64 `json:"nitrite"`
	Nitrate     float64 `json:"nitrate"`
	Oxygen      float64 `json:"oxygen"`
	Clarity     float64 `json:"clarity"`
	Score       int     `json:"score"`
	Source      string  `json:"source"`
	RecordedAt  string  `json:"recorded_at"`
}

type Item struct {
	Code              string `json:"code"`
	Name              string `json:"name"`
	Category          string `json:"category"`
	Rarity            string `json:"rarity"`
	Description       string `json:"description"`
	PearlCost         int    `json:"pearl_cost"`
	PackSize          int    `json:"pack_size"`
	Consumable        bool   `json:"consumable"`
	Nutrition         int    `json:"nutrition"`
	HappinessBonus    int    `json:"happiness_bonus"`
	HealthBonus       int    `json:"health_bonus"`
	Cures             string `json:"cures"`
	EquipmentKind     string `json:"equipment_kind"`
	EquipmentLevel    int    `json:"equipment_level"`
	TankTier          string `json:"tank_tier"`
	IncubationMinutes int    `json:"incubation_minutes"`
}

type InventoryEntry struct {
	Item     Item `json:"item"`
	Quantity int  `json:"quantity"`
}

type ShopItem struct {
	Item          Item   `json:"item"`
	OwnedQuantity int    `json:"owned_quantity"`
	Available     bool   `json:"available"`
	LockedReason  string `json:"locked_reason"`
}

type Egg struct {
	ID               uint    `json:"id"`
	SpeciesCode      string  `json:"species_code"`
	SpeciesName      string  `json:"species_name"`
	Rarity           *string `json:"rarity"`
	Source           string  `json:"source"`
	MotherID         *uint   `json:"mother_id"`
	FatherID         *uint   `json:"father_id"`
	LaidAt           string  `json:"laid_at"`
	HatchAt          string  `json:"hatch_at"`
	Ready            bool    `json:"ready"`
	SecondsRemaining int     `json:"seconds_remaining"`
	Progress         int     `json:"progress"`
}

type SpeciesOdds struct {
	SpeciesCode string  `json:"species_code"`
	SpeciesName string  `json:"species_name"`
	Chance      float64 `json:"chance"`
}

type RarityOdds struct {
	Rarity string  `json:"rarity"`
	Chance float64 `json:"chance"`
}

type BreedPreview struct {
	CanBreed          bool          `json:"can_breed"`
	Reasons           []string      `json:"reasons"`
	FeePearls         int           `json:"fee_pearls"`
	IncubationMinutes int           `json:"incubation_minutes"`
	SpeciesOdds       []SpeciesOdds `json:"species_odds"`
	RarityOdds        []RarityOdds  `json:"rarity_odds"`
}

type Listing struct {
	ID            uint   `json:"id"`
	Fish          Fish   `json:"fish"`
	PricePearls   int    `json:"price_pearls"`
	SellerID      uint   `json:"seller_id"`
	SellerName    string `json:"seller_name"`
	SellerIsHouse bool   `json:"seller_is_house"`
	Mine          bool   `json:"mine"`
	CreatedAt     string `json:"created_at"`
}

type JournalEntry struct {
	ID          uint   `json:"id"`
	Kind        string `json:"kind"`
	Summary     string `json:"summary"`
	FishID      *uint  `json:"fish_id"`
	FishName    string `json:"fish_name"`
	PearlsDelta int    `json:"pearls_delta"`
	XPDelta     int    `json:"xp_delta"`
	CreatedAt   string `json:"created_at"`
}

type DailyTask struct {
	ID           uint   `json:"id"`
	Code         string `json:"code"`
	Title        string `json:"title"`
	Target       int    `json:"target"`
	Progress     int    `json:"progress"`
	RewardPearls int    `json:"reward_pearls"`
	Completed    bool   `json:"completed"`
	Claimed      bool   `json:"claimed"`
}

type Achievement struct {
	Code         string  `json:"code"`
	Title        string  `json:"title"`
	Description  string  `json:"description"`
	RewardPearls int     `json:"reward_pearls"`
	Target       int     `json:"target"`
	Progress     int     `json:"progress"`
	Unlocked     bool    `json:"unlocked"`
	UnlockedAt   *string `json:"unlocked_at"`
}

type KeeperStats struct {
	DaysKeeping      int `json:"days_keeping"`
	StreakDays       int `json:"streak_days"`
	BestStreakDays   int `json:"best_streak_days"`
	FishOwned        int `json:"fish_owned"`
	SpeciesCollected int `json:"species_collected"`
	SpeciesTotal     int `json:"species_total"`
	Feedings         int `json:"feedings"`
	WaterChanges     int `json:"water_changes"`
	WaterTests       int `json:"water_tests"`
	Treatments       int `json:"treatments"`
	EggsHatched      int `json:"eggs_hatched"`
	FishSold         int `json:"fish_sold"`
	FishBought       int `json:"fish_bought"`
	FishMinted       int `json:"fish_minted"`
	PearlsEarned     int `json:"pearls_earned"`
	PearlsSpent      int `json:"pearls_spent"`
}

type AgendaItem struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	FishID   *uint  `json:"fish_id"`
	EggID    *uint  `json:"egg_id"`
	Route    string `json:"route"`
}

type Species struct {
	Code        string  `json:"code"`
	Name        string  `json:"name"`
	Body        string  `json:"body"`
	Rarity      string  `json:"rarity"`
	AdultSizeCM float64 `json:"adult_size_cm"`
	TempMin     float64 `json:"temp_min"`
	TempMax     float64 `json:"temp_max"`
	PHMin       float64 `json:"ph_min"`
	PHMax       float64 `json:"ph_max"`
	Diet        string  `json:"diet"`
	Temperament string  `json:"temperament"`
	Description string  `json:"description"`
}

type Disease struct {
	Code         string `json:"code"`
	Name         string `json:"name"`
	Symptoms     string `json:"symptoms"`
	Cause        string `json:"cause"`
	Treatment    string `json:"treatment"`
	Contagious   bool   `json:"contagious"`
	MedicineCode string `json:"medicine_code"`
}

type TankTierInfo struct {
	Tier         string `json:"tier"`
	Name         string `json:"name"`
	VolumeLiters int    `json:"volume_liters"`
	Capacity     int    `json:"capacity"`
	ItemCode     string `json:"item_code"`
}

type WaterRange struct {
	Param    string  `json:"param"`
	Label    string  `json:"label"`
	Unit     string  `json:"unit"`
	IdealMin float64 `json:"ideal_min"`
	IdealMax float64 `json:"ideal_max"`
	WarnMin  float64 `json:"warn_min"`
	WarnMax  float64 `json:"warn_max"`
	ScaleMin float64 `json:"scale_min"`
	ScaleMax float64 `json:"scale_max"`
}

type GameRules struct {
	WaterRanges           []WaterRange `json:"water_ranges"`
	BreedingFeePearls     int          `json:"breeding_fee_pearls"`
	BreedingCooldownHours int          `json:"breeding_cooldown_hours"`
	MarketFeePercent      int          `json:"market_fee_percent"`
	MarketMinPrice        int          `json:"market_min_price"`
	MarketMaxPrice        int          `json:"market_max_price"`
	QuarantineCapacity    int          `json:"quarantine_capacity"`
	HatcheryCapacity      int          `json:"hatchery_capacity"`
}

type Catalog struct {
	Species   []Species      `json:"species"`
	Diseases  []Disease      `json:"diseases"`
	TankTiers []TankTierInfo `json:"tank_tiers"`
	Rules     GameRules      `json:"rules"`
}

type GameSnapshot struct {
	Player     Player           `json:"player"`
	Tank       Tank             `json:"tank"`
	Fish       []Fish           `json:"fish"`
	Eggs       []Egg            `json:"eggs"`
	Inventory  []InventoryEntry `json:"inventory"`
	DailyTasks []DailyTask      `json:"daily_tasks"`
	Agenda     []AgendaItem     `json:"agenda"`
	ServerTime string           `json:"server_time"`
}

type ActionOutcome struct {
	Message              string   `json:"message"`
	Warnings             []string `json:"warnings"`
	XPGain               int      `json:"xp_gain"`
	PearlsDelta          int      `json:"pearls_delta"`
	LevelUp              bool     `json:"level_up"`
	UnlockedAchievements []string `json:"unlocked_achievements"`
	FishID               *uint    `json:"fish_id"`
	EggID                *uint    `json:"egg_id"`
}

type Mutation struct {
	Snapshot GameSnapshot  `json:"snapshot"`
	Outcome  ActionOutcome `json:"outcome"`
}

type AuthResult struct {
	Token     string       `json:"token"`
	ExpiresAt string       `json:"expires_at"`
	Created   bool         `json:"created"`
	Snapshot  GameSnapshot `json:"snapshot"`
}

type WalletChallenge struct {
	Message   string `json:"message"`
	Nonce     string `json:"nonce"`
	ExpiresAt string `json:"expires_at"`
}

type ChainConfig struct {
	Enabled         bool   `json:"enabled"`
	ChainID         int64  `json:"chain_id"`
	ChainName       string `json:"chain_name"`
	CurrencySymbol  string `json:"currency_symbol"`
	RPCURL          string `json:"rpc_url"`
	ExplorerURL     string `json:"explorer_url"`
	ContractAddress string `json:"contract_address"`
}

// MintVoucher is the EIP-712 MintVoucher the minter key signed. The uint256
// values are decimal strings: a JSON number cannot hold 256 bits.
type MintVoucher struct {
	// To is the keeper's wallet, lower case.
	To      string `json:"to"`
	TokenID string `json:"token_id"`
	Genes   string `json:"genes"`
	// Deadline is in Unix seconds.
	Deadline string `json:"deadline"`
}

// MintVoucherResult is everything a wallet needs to call mintWithVoucher.
type MintVoucherResult struct {
	Voucher MintVoucher `json:"voucher"`
	// Signature is 0x + 130 hex characters: r, s, v.
	Signature       string `json:"signature"`
	ContractAddress string `json:"contract_address"`
	ChainID         int64  `json:"chain_id"`
}
