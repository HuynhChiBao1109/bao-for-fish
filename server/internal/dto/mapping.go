package dto

import (
	"math"
	"time"

	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/sim"
)

// Stamp formats a time the way the contract wants it: RFC 3339, UTC.
func Stamp(t time.Time) string {
	return t.UTC().Format(time.RFC3339)
}

// StampPtr is Stamp for optional times; nil and zero times become null.
func StampPtr(t *time.Time) *string {
	if t == nil || t.IsZero() {
		return nil
	}
	stamp := Stamp(*t)
	return &stamp
}

// Shown rounds a 0–100 stat to the whole number clients display. Conditions
// and agenda thresholds are judged on the same number, so what the keeper
// reads always agrees with what the game says about it.
func Shown(value float64) int {
	return int(math.Round(value))
}

func round(value float64, decimals int) float64 {
	factor := math.Pow(10, float64(decimals))
	return math.Round(value*factor) / factor
}

func NewPlayer(player *model.Player) Player {
	level, into, forNext := game.KeeperLevel(player.XP)
	return Player{
		ID:             player.ID,
		WalletAddress:  player.PublicWallet(),
		IsGuest:        player.IsGuest,
		DisplayName:    player.DisplayName,
		Pearls:         player.Pearls,
		Level:          level,
		XP:             player.XP,
		XPIntoLevel:    into,
		XPForNextLevel: forNext,
		StreakDays:     player.StreakDays,
		CreatedAt:      Stamp(player.CreatedAt),
	}
}

// FishOptions is what mapping a fish needs besides the row.
type FishOptions struct {
	Now time.Time
	// TankWaterScore is the score of the owner's display tank; it only
	// matters for fish swimming in it.
	TankWaterScore float64
	// DefaultChainID is reported for fish that are not on a chain yet.
	DefaultChainID int64
}

// ShownFish is the fish as clients see it: stats rounded to whole numbers.
func ShownFish(fish *model.Fish) sim.Fish {
	state := gamestate.FishState(fish)
	state.Fullness = float64(Shown(fish.Fullness))
	state.Happiness = float64(Shown(fish.Happiness))
	state.Health = float64(Shown(fish.Health))
	return state
}

// ConditionOf is the worst-first condition of a fish.
func ConditionOf(fish *model.Fish, tankWaterScore float64) string {
	score := 100.0
	if fish.Location == sim.LocationTank {
		score = float64(Shown(tankWaterScore))
	}
	return sim.Condition(ShownFish(fish), score)
}

func NewFish(fish *model.Fish, opts FishOptions) Fish {
	species := game.MustSpecies(fish.SpeciesCode)
	genes := gamestate.GenesOf(fish)
	look := game.LookOf(genes, species.Body)

	bornAt := fish.BornAt
	if bornAt.IsZero() {
		bornAt = fish.CreatedAt
	}
	ageDays := int(opts.Now.Sub(bornAt).Hours() / 24)
	if ageDays < 0 {
		ageDays = 0
	}

	var disease *string
	if fish.Disease != "" {
		code := fish.Disease
		disease = &code
	}
	var breedReadyAt *string
	if fish.BreedReadyAt != nil && fish.BreedReadyAt.After(opts.Now) {
		breedReadyAt = StampPtr(fish.BreedReadyAt)
	}
	sex := fish.Sex
	if sex == "" {
		sex = genes.Sex()
	}
	growth := Shown(fish.Growth)
	if fish.Stage == sim.StageAdult {
		growth = 100
	}

	return Fish{
		ID:          fish.ID,
		Name:        fish.Name,
		SpeciesCode: species.Code,
		SpeciesName: species.Name,
		Rarity:      fish.Rarity,
		Sex:         sex,
		Genes:       genes.Hex(),
		Look: FishLook{
			Body: look.Body, Pattern: look.Pattern, Fin: look.Fin,
			Primary: look.Primary, Secondary: look.Secondary, Accent: look.Accent,
			Shimmer: look.Shimmer,
		},
		Stage:        fish.Stage,
		BornAt:       Stamp(bornAt),
		AgeDays:      ageDays,
		SizeCM:       round(gamestate.SizeCM(fish), 1),
		Growth:       growth,
		Generation:   fish.Generation,
		MotherID:     fish.MotherID,
		FatherID:     fish.FatherID,
		Level:        fish.Level,
		XP:           fish.XP,
		Fullness:     Shown(fish.Fullness),
		Happiness:    Shown(fish.Happiness),
		Health:       Shown(fish.Health),
		Bond:         fish.Bond,
		Condition:    ConditionOf(fish, opts.TankWaterScore),
		Disease:      disease,
		DiseaseSince: diseaseSince(fish),
		Location:     fish.Location,
		BreedReadyAt: breedReadyAt,
		ListingID:    listingID(fish),
		Chain:        newChain(fish, opts.DefaultChainID),
		LastFedAt:    StampPtr(fish.LastFedAt),
		LastPlayedAt: StampPtr(fish.LastPlayedAt),
		CreatedAt:    Stamp(fish.CreatedAt),
	}
}

func diseaseSince(fish *model.Fish) *string {
	if fish.Disease == "" {
		return nil
	}
	return StampPtr(fish.DiseaseSince)
}

func listingID(fish *model.Fish) *uint {
	if fish.Location != sim.LocationMarket {
		return nil
	}
	return fish.ListingID
}

// newChain reports the blockchain state. A fish is "offchain" until a mint
// voucher is issued; until then it has no token id and no contract.
func newChain(fish *model.Fish, defaultChainID int64) FishChain {
	status := fish.ChainStatus
	if status == "" {
		status = game.ChainOffchain
	}
	if status == game.ChainOffchain {
		return FishChain{Status: status, ChainID: defaultChainID}
	}
	chainID := fish.ChainID
	if chainID == 0 {
		chainID = defaultChainID
	}
	chain := FishChain{
		Status:          status,
		TokenID:         fish.ChainTokenID,
		ContractAddress: fish.ContractAddress,
		ChainID:         chainID,
		MintTxHash:      fish.MintTxHash,
		MintedAt:        StampPtr(fish.MintedAt),
	}
	if status == game.ChainPending {
		chain.MintDeadline = StampPtr(fish.MintDeadline)
	}
	return chain
}

// NewFishList maps fish in the given order. The result is never nil.
func NewFishList(fish []*model.Fish, opts FishOptions) []Fish {
	result := make([]Fish, 0, len(fish))
	for _, f := range fish {
		result = append(result, NewFish(f, opts))
	}
	return result
}

func NewTank(tank *model.Tank, fish []*model.Fish) Tank {
	tier := game.TierByCode(tank.Tier)
	water := gamestate.Water(tank)
	shown := water.Shown()
	return Tank{
		ID:           tank.ID,
		Name:         tank.Name,
		Tier:         tier.Tier,
		VolumeLiters: tier.VolumeLitres,
		Capacity:     tier.Capacity,
		Population:   gamestate.Population(fish),
		Bioload:      Shown(gamestate.Bioload(tank, fish)),
		Water: TankWater{
			Temperature:  shown.Temperature,
			PH:           shown.PH,
			Ammonia:      shown.Ammonia,
			Nitrite:      shown.Nitrite,
			Nitrate:      shown.Nitrate,
			Oxygen:       shown.Oxygen,
			Clarity:      shown.Clarity,
			Score:        Shown(sim.Score(water)),
			Status:       sim.Status(water),
			LastChangeAt: StampPtr(tank.LastChangeAt),
			LastTestAt:   StampPtr(tank.LastTestAt),
		},
		Equipment: newEquipment(tank),
		Decor: TankDecor{
			LightTheme:     tank.LightTheme,
			PlantTheme:     tank.PlantTheme,
			ToyTheme:       tank.ToyTheme,
			BubblesEnabled: tank.BubblesEnabled,
		},
	}
}

// newEquipment maps the fitted equipment. A fitted heater reports the warmest
// target it can hold, and a stored target above that is shown as the limit:
// that is where the heater actually stops.
func newEquipment(tank *model.Tank) TankEquipment {
	equipment := TankEquipment{
		FilterLevel:       tank.FilterLevel,
		FilterCondition:   Shown(tank.FilterCondition),
		HeaterLevel:       tank.HeaterLevel,
		TargetTemperature: round(tank.TargetTemperature, 1),
		AirPumpLevel:      tank.AirPumpLevel,
		LightOn:           tank.LightOn,
	}
	if tank.HeaterLevel > 0 {
		limit := sim.HeaterMaxTemperature(tank.HeaterLevel)
		equipment.MaxTargetTemperature = &limit
		equipment.TargetTemperature = math.Min(equipment.TargetTemperature, limit)
	}
	return equipment
}

func NewReading(reading *model.WaterReading) WaterReading {
	shown := sim.Water{
		Temperature: reading.Temperature, PH: reading.PH, Ammonia: reading.Ammonia, Nitrite: reading.Nitrite,
		Nitrate: reading.Nitrate, Oxygen: reading.Oxygen, Clarity: reading.Clarity,
	}.Shown()
	return WaterReading{
		ID:          reading.ID,
		Temperature: shown.Temperature,
		PH:          shown.PH,
		Ammonia:     shown.Ammonia,
		Nitrite:     shown.Nitrite,
		Nitrate:     shown.Nitrate,
		Oxygen:      shown.Oxygen,
		Clarity:     shown.Clarity,
		Score:       Shown(reading.Score),
		Source:      reading.Source,
		RecordedAt:  Stamp(reading.RecordedAt),
	}
}

func NewItem(item game.Item) Item {
	return Item{
		Code:              item.Code,
		Name:              item.Name,
		Category:          item.Category,
		Rarity:            item.Rarity,
		Description:       item.Description,
		PearlCost:         item.PearlCost,
		PackSize:          item.PackSize,
		Consumable:        item.Consumable,
		Nutrition:         item.Nutrition,
		HappinessBonus:    item.HappinessBonus,
		HealthBonus:       item.HealthBonus,
		Cures:             item.Cures,
		EquipmentKind:     item.EquipmentKind,
		EquipmentLevel:    item.EquipmentLevel,
		TankTier:          item.TankTier,
		IncubationMinutes: item.IncubationMinutes,
	}
}

func NewEgg(egg *model.Egg, now time.Time) Egg {
	species := game.MustSpecies(egg.SpeciesCode)
	var rarity *string
	if !egg.RarityHidden {
		value := egg.Rarity
		rarity = &value
	}

	ready := !now.Before(egg.HatchAt)
	remaining, progress := 0, 100
	if !ready {
		remaining = int(math.Ceil(egg.HatchAt.Sub(now).Seconds()))
		total := egg.HatchAt.Sub(egg.LaidAt).Seconds()
		progress = 0
		if total > 0 {
			progress = int(math.Floor(now.Sub(egg.LaidAt).Seconds() / total * 100))
		}
		progress = max(0, min(99, progress))
	}

	return Egg{
		ID:               egg.ID,
		SpeciesCode:      species.Code,
		SpeciesName:      species.Name,
		Rarity:           rarity,
		Source:           egg.Source,
		MotherID:         egg.MotherID,
		FatherID:         egg.FatherID,
		LaidAt:           Stamp(egg.LaidAt),
		HatchAt:          Stamp(egg.HatchAt),
		Ready:            ready,
		SecondsRemaining: remaining,
		Progress:         progress,
	}
}

func NewJournalEntry(entry *model.JournalEntry) JournalEntry {
	return JournalEntry{
		ID:          entry.ID,
		Kind:        entry.Kind,
		Summary:     entry.Summary,
		FishID:      entry.FishID,
		FishName:    entry.FishName,
		PearlsDelta: entry.PearlsDelta,
		XPDelta:     entry.XPDelta,
		CreatedAt:   Stamp(entry.CreatedAt),
	}
}

func NewDailyTask(task *model.DailyTask) DailyTask {
	return DailyTask{
		ID:           task.ID,
		Code:         task.Code,
		Title:        task.Title,
		Target:       task.Target,
		Progress:     task.Progress,
		RewardPearls: task.RewardPearls,
		Completed:    task.Completed,
		Claimed:      task.Claimed,
	}
}

// NewCatalog builds the public reference data. It never changes at runtime.
func NewCatalog() Catalog {
	catalog := Catalog{
		Species:   make([]Species, 0, len(game.SpeciesList)),
		Diseases:  make([]Disease, 0, len(game.Diseases)),
		TankTiers: make([]TankTierInfo, 0, len(game.TankTiers)),
		Rules: GameRules{
			WaterRanges:           make([]WaterRange, 0, len(sim.Ranges)),
			BreedingFeePearls:     game.BreedingFeePearls,
			BreedingCooldownHours: game.BreedingCooldownHours,
			MarketFeePercent:      game.MarketFeePercent,
			MarketMinPrice:        game.MarketMinPrice,
			MarketMaxPrice:        game.MarketMaxPrice,
			QuarantineCapacity:    game.QuarantineCapacity,
			HatcheryCapacity:      game.HatcheryCapacity,
		},
	}
	for _, s := range game.SpeciesList {
		catalog.Species = append(catalog.Species, Species{
			Code: s.Code, Name: s.Name, Body: s.Body, Rarity: s.Rarity,
			AdultSizeCM: s.AdultSizeCM, TempMin: s.TempMin, TempMax: s.TempMax,
			PHMin: s.PHMin, PHMax: s.PHMax, Diet: s.Diet, Temperament: s.Temperament,
			Description: s.Description,
		})
	}
	for _, d := range game.Diseases {
		catalog.Diseases = append(catalog.Diseases, Disease{
			Code: d.Code, Name: d.Name, Symptoms: d.Symptoms, Cause: d.Cause,
			Treatment: d.Treatment, Contagious: d.Contagious, MedicineCode: d.MedicineCode,
		})
	}
	for _, t := range game.TankTiers {
		catalog.TankTiers = append(catalog.TankTiers, TankTierInfo{
			Tier: t.Tier, Name: t.Name, VolumeLiters: t.VolumeLitres, Capacity: t.Capacity, ItemCode: t.ItemCode,
		})
	}
	for _, r := range sim.Ranges {
		catalog.Rules.WaterRanges = append(catalog.Rules.WaterRanges, WaterRange{
			Param: r.Param, Label: r.Label, Unit: r.Unit,
			IdealMin: r.IdealMin, IdealMax: r.IdealMax, WarnMin: r.WarnMin, WarnMax: r.WarnMax,
			ScaleMin: r.ScaleMin, ScaleMax: r.ScaleMax,
		})
	}
	return catalog
}
