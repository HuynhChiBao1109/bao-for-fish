package service

import (
	"context"
	"fmt"
	"sort"
	"time"

	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"
)

const (
	guestName  = "Guest Keeper"
	walletName = "Ocean Keeper"
	houseName  = "Bao's Hatchery"
)

// fishSpec describes a fish to create.
type fishSpec struct {
	Name        string
	SpeciesCode string
	Rarity      string
	Genes       game.Genes
	Stage       string
	Growth      float64
	Level       int
	XP          int
	Fullness    float64
	Happiness   float64
	Health      float64
	Bond        int
	BornAt      time.Time
	Generation  int
	MotherID    *uint
	FatherID    *uint
	Location    string
}

// newFish builds a fish row. The look colours and the sex are derived from
// the genes; the serial only has to be unique.
func (s *Service) newFish(ownerID, tankID uint, spec fishSpec) *model.Fish {
	species := game.MustSpecies(spec.SpeciesCode)
	look := game.LookOf(spec.Genes, species.Body)
	if spec.Level < 1 {
		spec.Level = sim.LevelForXP(spec.XP)
	}
	if spec.Location == "" {
		spec.Location = sim.LocationTank
	}
	if spec.Stage == sim.StageAdult {
		spec.Growth = 100
	}
	return &model.Fish{
		AquariumID:  tankID,
		OwnerID:     ownerID,
		Serial:      fmt.Sprintf("f-%016x%016x", s.rng.Uint64(), s.rng.Uint64()),
		Name:        spec.Name,
		SpeciesName: species.Name,
		SpeciesCode: species.Code,
		Rarity:      spec.Rarity,
		Sex:         spec.Genes.Sex(),
		Genes:       spec.Genes.Hex(),
		Color:       look.Primary,
		Accent:      look.Accent,
		Stage:       spec.Stage,
		Growth:      spec.Growth,
		BornAt:      spec.BornAt,
		Generation:  spec.Generation,
		MotherID:    spec.MotherID,
		FatherID:    spec.FatherID,
		Level:       spec.Level,
		XP:          spec.XP,
		Fullness:    spec.Fullness,
		Happiness:   spec.Happiness,
		Health:      spec.Health,
		Bond:        spec.Bond,
		Location:    spec.Location,
		ChainStatus: game.ChainOffchain,
	}
}

// newTank builds the standard starter tank with clean tap water: a level-1
// filter, no heater, no air pump, the default decor.
func (s *Service) newTank(player *model.Player, now time.Time) *model.Tank {
	return &model.Tank{
		PlayerID:          player.ID,
		Name:              "My Aquarium",
		Tier:              game.TierStandard,
		Temperature:       sim.TapTemperature,
		PH:                sim.TapPH,
		Nitrate:           5,
		Oxygen:            84,
		Clarity:           100,
		FilterLevel:       1,
		FilterCondition:   100,
		TargetTemperature: 25,
		LightOn:           true,
		LightTheme:        game.DefaultLight,
		PlantTheme:        game.DefaultPlant,
		ToyTheme:          game.DefaultToy,
		BubblesEnabled:    true,
		SimulatedAt:       &now,
	}
}

// createKeeper creates a keeper and its starter world. storedWallet is the
// value for the unique wallet column: a lower-case address, or a guest
// placeholder.
func (s *Service) createKeeper(ctx context.Context, tx *repository.Repository, storedWallet string, guest bool) (*model.Player, error) {
	now := s.Now()
	player := &model.Player{
		WalletAddress: storedWallet,
		DisplayName:   walletName,
		Pearls:        game.StartingPearls,
		Level:         1,
		IsGuest:       guest,
		WorldVersion:  model.CurrentWorldVersion,
	}
	if guest {
		player.DisplayName = guestName
	}
	if err := tx.CreatePlayer(ctx, player); err != nil {
		return nil, err
	}
	if err := s.createStarterWorld(ctx, tx, player, now); err != nil {
		return nil, err
	}
	return player, nil
}

// createStarterWorld gives a new keeper a tank, supplies and fish.
func (s *Service) createStarterWorld(ctx context.Context, tx *repository.Repository, player *model.Player, now time.Time) error {
	tank := s.newTank(player, now)
	if s.settings.SeedDemoData {
		// The demo cast includes tropical fish, so the demo tank comes heated.
		tank.HeaterLevel = 1
		tank.Temperature = tank.TargetTemperature
	}
	if err := tx.CreateTank(ctx, tank); err != nil {
		return err
	}
	if _, err := tx.Stats(ctx, player.ID); err != nil {
		return err
	}
	for _, code := range game.DefaultDecor {
		if err := tx.SaveInventoryItem(ctx, &model.InventoryItem{PlayerID: player.ID, ItemCode: code, Quantity: 1}); err != nil {
			return err
		}
	}
	for _, code := range sortedKeys(game.StarterFood) {
		if err := tx.SaveInventoryItem(ctx, &model.InventoryItem{PlayerID: player.ID, ItemCode: code, Quantity: game.StarterFood[code]}); err != nil {
			return err
		}
	}
	if s.settings.SeedDemoData {
		return s.seedDemoWorld(ctx, tx, player, tank, now)
	}
	return s.seedPlainWorld(ctx, tx, player, tank, now)
}

// seedPlainWorld is the start without demo data: two common juveniles and a
// mystery egg.
func (s *Service) seedPlainWorld(ctx context.Context, tx *repository.Repository, player *model.Player, tank *model.Tank, now time.Time) error {
	starters := []fishSpec{
		{Name: "Pip", SpeciesCode: game.SpeciesGuppy, Rarity: game.RarityCommon, Genes: game.RandomGenes(s.rng).WithSex(game.SexMale),
			Stage: sim.StageJuvenile, Growth: 20, Fullness: 72, Happiness: 80, Health: 100, Bond: 10, BornAt: now.Add(-36 * time.Hour)},
		{Name: "Fern", SpeciesCode: game.SpeciesTetra, Rarity: game.RarityCommon, Genes: game.RandomGenes(s.rng).WithSex(game.SexFemale),
			Stage: sim.StageJuvenile, Growth: 35, Fullness: 68, Happiness: 78, Health: 100, Bond: 10, BornAt: now.Add(-48 * time.Hour)},
	}
	var entries []*model.JournalEntry
	for _, spec := range starters {
		fish := s.newFish(player.ID, tank.ID, spec)
		if err := tx.CreateFish(ctx, fish); err != nil {
			return err
		}
		entries = append(entries, journalEntry(player.ID, now, "adoption",
			fmt.Sprintf("%s the %s moved into your tank.", fish.Name, fish.SpeciesName), fish, 0, 0))
	}

	gift, _ := game.ItemByCode(game.ItemMysteryEgg)
	pool, _ := game.EggPoolFor(gift.Code)
	speciesCode, rarity := pool.Roll(s.rng)
	egg := &model.Egg{
		PlayerID: player.ID, SpeciesCode: speciesCode, Rarity: rarity, RarityHidden: true,
		Source: model.EggFromGift, Genes: game.RandomGenes(s.rng).Hex(),
		LaidAt: now, HatchAt: now.Add(time.Duration(gift.IncubationMinutes) * time.Minute),
	}
	if err := tx.CreateEgg(ctx, egg); err != nil {
		return err
	}
	entries = append(entries, journalEntry(player.ID, now, "reward",
		"A welcome gift arrived: a Mystery Egg is incubating in your hatchery.", nil, 0, 0))

	if err := tx.AddReadings(ctx, []*model.WaterReading{gamestate.Reading(tank.ID, gamestate.Water(tank), model.ReadingAuto, now)}); err != nil {
		return err
	}
	tank.LastAutoReadingAt = &now
	if err := tx.SaveTank(ctx, tank); err != nil {
		return err
	}
	return tx.AddJournal(ctx, entries)
}

// demoFish is one member of the brand's demo cast.
type demoFish struct {
	name      string
	species   string
	rarity    string
	stage     string
	growth    float64
	xp        int
	fullness  float64
	happiness float64
	health    float64
	bond      int
	ageDays   int
}

// The cast keeps the names, rarities and levels of the original demo. Sunny
// arrives hungry so a new keeper has something to do straight away.
var demoCast = []demoFish{
	{name: "Bao", species: game.SpeciesGuppy, rarity: game.RarityLegendary, stage: sim.StageAdult, xp: 1120, fullness: 76, happiness: 84, health: 96, bond: 72, ageDays: 64},
	{name: "Cloud", species: game.SpeciesAngelfish, rarity: game.RarityEpic, stage: sim.StageAdult, xp: 720, fullness: 81, happiness: 79, health: 94, bond: 64, ageDays: 51},
	{name: "Sunny", species: game.SpeciesBetta, rarity: game.RarityRare, stage: sim.StageAdult, xp: 520, fullness: 32, happiness: 75, health: 90, bond: 57, ageDays: 38},
	{name: "Moss", species: game.SpeciesTetra, rarity: game.RarityCommon, stage: sim.StageJuvenile, growth: 40, xp: 240, fullness: 72, happiness: 82, health: 98, bond: 49, ageDays: 6},
}

// seedDemoWorld creates the demo cast and a week of back-dated history. The
// water log is produced by running the real simulation over that week with a
// believable care routine, so the charts follow the same rules the keeper
// will play by. The history is sample data: it does not count toward
// lifetime stats or achievements.
func (s *Service) seedDemoWorld(ctx context.Context, tx *repository.Repository, player *model.Player, tank *model.Tank, now time.Time) error {
	cast := make([]*model.Fish, 0, len(demoCast))
	for _, member := range demoCast {
		genes, _ := game.BrandGenes(member.name, member.species, game.RandomGenes(s.rng))
		fish := s.newFish(player.ID, tank.ID, fishSpec{
			Name: member.name, SpeciesCode: member.species, Rarity: member.rarity, Genes: genes,
			Stage: member.stage, Growth: member.growth, XP: member.xp,
			Fullness: member.fullness, Happiness: member.happiness, Health: member.health, Bond: member.bond,
			BornAt: now.AddDate(0, 0, -member.ageDays),
		})
		if err := tx.CreateFish(ctx, fish); err != nil {
			return err
		}
		cast = append(cast, fish)
	}

	const week = 7 * 24 * time.Hour
	start := now.Add(-week)
	at := func(hours float64) time.Time { return start.Add(time.Duration(hours * float64(time.Hour))) }

	// Water: simulate the week with the cast in the tank and this routine.
	type chore struct {
		hours float64
		kind  string // "test", "change", "filter"
	}
	routine := []chore{
		{26, "test"}, {30, "change"}, {74, "test"}, {78, "change"},
		{96, "filter"}, {122, "test"}, {126, "change"},
	}
	state := sim.State{Tank: gamestate.TankState(tank)}
	state.Tank.Water = sim.Water{Temperature: tank.TargetTemperature, PH: 7.25, Ammonia: 0.02, Nitrite: 0.02, Nitrate: 6, Oxygen: 82, Clarity: 98}
	state.Tank.LastAutoReadingAt = start
	for _, fish := range cast {
		state.Fish = append(state.Fish, gamestate.FishState(fish))
	}
	steadyFish := append([]sim.Fish{}, state.Fish...)

	var readings []*model.WaterReading
	advance := func(from, to time.Time) {
		result := sim.Advance(state, from, to, sim.FixedSource(1))
		for _, reading := range result.Readings {
			readings = append(readings, gamestate.Reading(tank.ID, reading.Water, model.ReadingAuto, reading.At))
		}
		state.Tank = result.State.Tank
		state.Fish = append([]sim.Fish{}, steadyFish...) // the cast was looked after all week
	}

	var entries []*model.JournalEntry
	note := func(when time.Time, kind, summary string, fish *model.Fish, xp int) {
		entries = append(entries, journalEntry(player.ID, when, kind, summary, fish, 0, xp))
	}

	cursor := start
	for _, step := range routine {
		when := at(step.hours)
		advance(cursor, when)
		cursor = when
		switch step.kind {
		case "test":
			readings = append(readings, gamestate.Reading(tank.ID, state.Tank.Water, model.ReadingTest, when))
			note(when, "water_test", fmt.Sprintf("You tested the water: %s, score %.0f.", sim.Status(sim.Score(state.Tank.Water)), sim.Score(state.Tank.Water)), nil, game.WaterTestKeeperXP)
			tank.LastTestAt, tank.LastTestRewardAt = &when, &when
		case "change":
			state.Tank.Water = sim.ChangeWater(state.Tank.Water, 0.25)
			readings = append(readings, gamestate.Reading(tank.ID, state.Tank.Water, model.ReadingWaterChange, when))
			note(when, "water_change", "You changed 25% of the water.", nil, game.WaterChangeKeeperXP)
			tank.LastChangeAt = &when
		case "filter":
			state.Tank.FilterCondition = 100
			note(when, "filter_clean", "You rinsed the filter.", nil, game.FilterCleanKeeperXP)
		}
	}
	advance(cursor, now)
	gamestate.ApplyTank(tank, state.Tank)
	tank.SimulatedAt = &now

	// Logbook: arrivals, meals twice a day, a few play sessions and milestones.
	bao, cloud, sunny, moss := cast[0], cast[1], cast[2], cast[3]
	for i, fish := range cast {
		note(start.Add(time.Duration(i)*time.Minute), "adoption", fmt.Sprintf("%s the %s moved into your tank.", fish.Name, fish.SpeciesName), fish, 0)
	}
	flakes, _ := game.ItemByCode(game.ItemFlakes)
	meal := 0
	for day := 0; day < 7; day++ {
		for _, hour := range []float64{8, 19} {
			when := at(float64(day*24) + hour)
			if !when.Before(now.Add(-6 * time.Hour)) {
				continue
			}
			fish := cast[meal%len(cast)]
			meal++
			note(when, "feed", fmt.Sprintf("%s ate a portion of %s.", fish.Name, flakes.Name), fish, game.FeedFishXP)
		}
	}
	note(at(20), "play", fmt.Sprintf("You played with %s.", bao.Name), bao, game.PlayFishXP)
	note(at(50), "play", fmt.Sprintf("You played with %s.", sunny.Name), sunny, game.PlayFishXP)
	note(at(60), "growth", fmt.Sprintf("%s grew into a juvenile.", moss.Name), moss, sim.GrowthStageXP)
	note(at(100), "play", fmt.Sprintf("You played with %s.", cloud.Name), cloud, game.PlayFishXP)
	note(at(110), "level_up", fmt.Sprintf("%s reached level %d.", bao.Name, bao.Level), bao, 0)
	note(at(140), "play", fmt.Sprintf("You played with %s.", moss.Name), moss, game.PlayFishXP)
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].CreatedAt.Before(entries[j].CreatedAt) })

	// Sunny was fed last in the morning; the others in the evening.
	for _, fish := range cast {
		fed := now.Add(-5 * time.Hour)
		if fish == sunny {
			fed = now.Add(-19 * time.Hour)
		}
		played := now.Add(-28 * time.Hour)
		fish.LastFedAt, fish.LastPlayedAt = &fed, &played
		if err := tx.SaveFish(ctx, fish); err != nil {
			return err
		}
	}

	if err := tx.SaveTank(ctx, tank); err != nil {
		return err
	}
	if err := tx.AddReadings(ctx, readings); err != nil {
		return err
	}
	return tx.AddJournal(ctx, entries)
}

func sortedKeys(values map[string]int) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
