package game

// Item categories.
const (
	CategoryFood      = "food"
	CategoryMedicine  = "medicine"
	CategoryEquipment = "equipment"
	CategoryLight     = "light"
	CategoryPlant     = "plant"
	CategoryToy       = "toy"
	CategoryEgg       = "egg"
)

// Equipment kinds.
const (
	EquipFilter  = "filter"
	EquipHeater  = "heater"
	EquipAirPump = "air_pump"
	EquipTank    = "tank"
)

// Item is one entry of the supplies catalog.
type Item struct {
	Code        string
	Name        string
	Category    string
	Rarity      string
	Description string
	PearlCost   int
	// PackSize is how many units one purchase adds.
	PackSize   int
	Consumable bool
	// Food: fullness per portion and extra happiness / health.
	// Toys: HappinessBonus softens boredom while the toy is in the tank.
	Nutrition      int
	HappinessBonus int
	HealthBonus    int
	// Medicine: the disease it cures.
	Cures string
	// Equipment: the part and the level it upgrades to. Tank tiers use kind
	// "tank" and the tier's position in the upgrade order as level.
	EquipmentKind  string
	EquipmentLevel int
	TankTier       string
	// Egg: minutes to incubate.
	IncubationMinutes int
}

// Starter and default decor codes.
const (
	ItemFlakes     = "flakes"
	ItemPellets    = "pellets"
	ItemBloodworms = "bloodworms"
	ItemSpirulina  = "spirulina_wafers"
	ItemMysteryEgg = "mystery_egg"
	ItemRareEgg    = "rare_egg"
	ItemRoyalEgg   = "royal_egg"

	DefaultLight = "aqua"
	DefaultPlant = "kelp"
	DefaultToy   = "hoop"
)

// Items is the whole catalog in shop order.
var Items = []Item{
	// Food
	{Code: ItemFlakes, Name: "Daily Flakes", Category: CategoryFood, Rarity: RarityCommon, PearlCost: 6, PackSize: 20, Consumable: true, Nutrition: 25,
		Description: "Everyday flakes that every fish accepts. One portion restores 25 fullness; a tin holds 20 portions."},
	{Code: ItemPellets, Name: "Sinking Pellets", Category: CategoryFood, Rarity: RarityCommon, PearlCost: 12, PackSize: 20, Consumable: true, Nutrition: 40,
		Description: "Dense pellets for big appetites. One portion restores 40 fullness; a bag holds 20 portions."},
	{Code: ItemBloodworms, Name: "Frozen Bloodworms", Category: CategoryFood, Rarity: RarityRare, PearlCost: 14, PackSize: 10, Consumable: true, Nutrition: 30, HappinessBonus: 10,
		Description: "A treat fish get excited about. One portion restores 30 fullness and adds 10 happiness; a pack holds 10 portions."},
	{Code: ItemSpirulina, Name: "Spirulina Wafers", Category: CategoryFood, Rarity: RarityRare, PearlCost: 14, PackSize: 10, Consumable: true, Nutrition: 30, HealthBonus: 6,
		Description: "Algae wafers that strengthen a recovering fish. One portion restores 30 fullness and adds 6 health; a pack holds 10 portions."},

	// Medicine
	{Code: "ich_remedy", Name: "Ich Remedy", Category: CategoryMedicine, Rarity: RarityCommon, PearlCost: 16, PackSize: 2, Consumable: true, Cures: "ich",
		Description: "Cures ich (white spot). One dose treats one fish; a bottle holds 2 doses."},
	{Code: "fin_tonic", Name: "Fin Tonic", Category: CategoryMedicine, Rarity: RarityCommon, PearlCost: 16, PackSize: 2, Consumable: true, Cures: "fin_rot",
		Description: "Cures fin rot. One dose treats one fish; a bottle holds 2 doses."},
	{Code: "epsom_salt", Name: "Epsom Salt Bath", Category: CategoryMedicine, Rarity: RarityCommon, PearlCost: 12, PackSize: 2, Consumable: true, Cures: "bloat",
		Description: "Cures bloat. One bath treats one fish; a box holds 2 baths."},

	// Equipment
	{Code: "filter_2", Name: "Canister Filter", Category: CategoryEquipment, Rarity: RarityRare, PearlCost: 80, PackSize: 1, EquipmentKind: EquipFilter, EquipmentLevel: 2,
		Description: "Filter level 2. Converts almost twice as much waste and lets the tank carry 25% more fish."},
	{Code: "filter_3", Name: "Sump Filter", Category: CategoryEquipment, Rarity: RarityEpic, PearlCost: 180, PackSize: 1, EquipmentKind: EquipFilter, EquipmentLevel: 3,
		Description: "Filter level 3. Converts three times the waste of the starter filter and lets the tank carry 50% more fish."},
	{Code: "heater_1", Name: "Preset Heater", Category: CategoryEquipment, Rarity: RarityCommon, PearlCost: 45, PackSize: 1, EquipmentKind: EquipHeater, EquipmentLevel: 1,
		Description: "Heater level 1. Holds the water at a target of up to 26 °C."},
	{Code: "heater_2", Name: "Titanium Heater", Category: CategoryEquipment, Rarity: RarityRare, PearlCost: 110, PackSize: 1, EquipmentKind: EquipHeater, EquipmentLevel: 2,
		Description: "Heater level 2. Holds the water at a target of up to 30 °C."},
	{Code: "air_pump_1", Name: "Air Stone", Category: CategoryEquipment, Rarity: RarityCommon, PearlCost: 35, PackSize: 1, EquipmentKind: EquipAirPump, EquipmentLevel: 1,
		Description: "Air pump level 1. Raises oxygen by 7 points."},
	{Code: "air_pump_2", Name: "Twin Air Pump", Category: CategoryEquipment, Rarity: RarityRare, PearlCost: 90, PackSize: 1, EquipmentKind: EquipAirPump, EquipmentLevel: 2,
		Description: "Air pump level 2. Raises oxygen by 14 points, enough for a crowded tank."},
	{Code: "tank_large", Name: "Large Tank", Category: CategoryEquipment, Rarity: RarityEpic, PearlCost: 260, PackSize: 1, EquipmentKind: EquipTank, EquipmentLevel: 2, TankTier: TierLarge,
		Description: "A 120-litre tank with room for 14 fish. Your fish, water and equipment move over."},
	{Code: "tank_reef", Name: "Reef Tank", Category: CategoryEquipment, Rarity: RarityLegendary, PearlCost: 620, PackSize: 1, EquipmentKind: EquipTank, EquipmentLevel: 3, TankTier: TierReef,
		Description: "A 240-litre tank with room for 24 fish. Your fish, water and equipment move over."},

	// Lights
	{Code: DefaultLight, Name: "Aqua Glow", Category: CategoryLight, Rarity: RarityCommon, PearlCost: 0, PackSize: 1,
		Description: "Clear turquoise daylight. Every keeper starts with it."},
	{Code: "sunset", Name: "Coral Sunset", Category: CategoryLight, Rarity: RarityRare, PearlCost: 24, PackSize: 1,
		Description: "Warm peach and gold light, like the last hour of the day."},
	{Code: "moon", Name: "Moonlit Tide", Category: CategoryLight, Rarity: RarityEpic, PearlCost: 36, PackSize: 1,
		Description: "Cool silver-blue light for a quiet night tank."},

	// Plants
	{Code: DefaultPlant, Name: "Kelp Forest", Category: CategoryPlant, Rarity: RarityCommon, PearlCost: 0, PackSize: 1,
		Description: "Tall kelp that takes up a little nitrate and adds 2 points of oxygen while the light is on. Every keeper starts with it."},
	{Code: "coral", Name: "Peach Coral", Category: CategoryPlant, Rarity: RarityRare, PearlCost: 28, PackSize: 1,
		Description: "Soft coral that takes up more nitrate than kelp and adds 3 points of oxygen while the light is on."},
	{Code: "lotus", Name: "Sea Lotus", Category: CategoryPlant, Rarity: RarityEpic, PearlCost: 42, PackSize: 1,
		Description: "A flowering plant that takes up the most nitrate and adds 4 points of oxygen while the light is on."},

	// Toys
	{Code: DefaultToy, Name: "Coral Hoop", Category: CategoryToy, Rarity: RarityCommon, PearlCost: 0, PackSize: 1, HappinessBonus: 2,
		Description: "A hoop to swim through. Fish in the tank lose happiness 10% slower. Every keeper starts with it."},
	{Code: "castle", Name: "Sand Castle", Category: CategoryToy, Rarity: RarityRare, PearlCost: 32, PackSize: 1, HappinessBonus: 3,
		Description: "A castle with hiding places. Fish in the tank lose happiness 15% slower."},
	{Code: "chest", Name: "Pearl Chest", Category: CategoryToy, Rarity: RarityEpic, PearlCost: 48, PackSize: 1, HappinessBonus: 4,
		Description: "A chest that opens and closes. Fish in the tank lose happiness 20% slower."},

	// Eggs
	{Code: ItemMysteryEgg, Name: "Mystery Egg", Category: CategoryEgg, Rarity: RarityCommon, PearlCost: 40, PackSize: 1, IncubationMinutes: 30,
		Description: "Hatches in 30 minutes. Rarity odds: 70% common, 22% rare, 7% epic, 1% legendary. Mostly common and rare species."},
	{Code: ItemRareEgg, Name: "Rare Egg", Category: CategoryEgg, Rarity: RarityRare, PearlCost: 120, PackSize: 1, IncubationMinutes: 60,
		Description: "Hatches in 60 minutes. Rarity odds: 65% rare, 28% epic, 7% legendary. Never a common fish."},
	{Code: ItemRoyalEgg, Name: "Royal Egg", Category: CategoryEgg, Rarity: RarityEpic, PearlCost: 320, PackSize: 1, IncubationMinutes: 120,
		Description: "Hatches in 120 minutes. Rarity odds: 70% epic, 30% legendary. Mostly epic and legendary species."},
}

var itemsByCode = func() map[string]Item {
	index := make(map[string]Item, len(Items))
	for _, item := range Items {
		index[item.Code] = item
	}
	return index
}()

// ItemByCode looks an item up.
func ItemByCode(code string) (Item, bool) {
	item, ok := itemsByCode[code]
	return item, ok
}

// ItemOrder is the position of an item in the shop (-1 if unknown).
func ItemOrder(code string) int {
	for i, item := range Items {
		if item.Code == code {
			return i
		}
	}
	return -1
}

// MedicineFor returns the medicine that cures a disease.
func MedicineFor(disease string) (Item, bool) {
	for _, item := range Items {
		if item.Category == CategoryMedicine && item.Cures == disease {
			return item, true
		}
	}
	return Item{}, false
}

// EquipmentItem returns the shop item that installs a level of a kind.
func EquipmentItem(kind string, level int) (Item, bool) {
	for _, item := range Items {
		if item.Category == CategoryEquipment && item.EquipmentKind == kind && item.EquipmentLevel == level {
			return item, true
		}
	}
	return Item{}, false
}

// PlantLevel is the strength (1–3) of a plant theme, 0 for an unknown code.
func PlantLevel(code string) int {
	item, ok := itemsByCode[code]
	if !ok || item.Category != CategoryPlant {
		return 0
	}
	return RarityRank(item.Rarity) + 1
}

// ToyBonus is the passive happiness bonus of a toy theme.
func ToyBonus(code string) int {
	item, ok := itemsByCode[code]
	if !ok || item.Category != CategoryToy {
		return 0
	}
	return item.HappinessBonus
}

// DefaultDecor is the decor every keeper owns from the start.
var DefaultDecor = []string{DefaultLight, DefaultPlant, DefaultToy}

// StarterFood is the food supply of a new keeper.
var StarterFood = map[string]int{ItemFlakes: 20, ItemPellets: 6}
