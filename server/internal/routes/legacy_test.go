package route

import (
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"server/internal/dto"
	"server/internal/game"

	"gorm.io/gorm"
)

// The tables of the first version of the game, as its GORM models created
// them. Only the columns matter here.

type legacyPlayer struct {
	ID            uint   `gorm:"primaryKey"`
	WalletAddress string `gorm:"size:64;uniqueIndex:idx_players_wallet_address;not null"`
	DisplayName   string `gorm:"size:80;not null"`
	Pearls        int    `gorm:"not null;default:128"`
	Level         int    `gorm:"not null;default:1"`
	XP            int    `gorm:"not null;default:0"`
	CreatedAt     time.Time
	UpdatedAt     time.Time
	DeletedAt     gorm.DeletedAt `gorm:"index:idx_players_deleted_at"`
}

func (legacyPlayer) TableName() string { return "players" }

type legacyAquarium struct {
	ID             uint    `gorm:"primaryKey"`
	PlayerID       uint    `gorm:"uniqueIndex:idx_aquaria_player_id;not null"`
	Name           string  `gorm:"size:100;not null"`
	WaterQuality   int     `gorm:"not null;default:92"`
	Temperature    float64 `gorm:"not null;default:26"`
	LightTheme     string  `gorm:"size:32;not null;default:aqua"`
	PlantTheme     string  `gorm:"size:32;not null;default:kelp"`
	ToyTheme       string  `gorm:"size:32;not null;default:hoop"`
	BubblesEnabled bool    `gorm:"not null;default:true"`
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

func (legacyAquarium) TableName() string { return "aquaria" }

type legacyFishNFT struct {
	ID              uint   `gorm:"primaryKey"`
	AquariumID      uint   `gorm:"index:idx_fish_nfts_aquarium_id;not null"`
	OwnerID         uint   `gorm:"index:idx_fish_nfts_owner_id;not null"`
	TokenID         string `gorm:"size:80;uniqueIndex:idx_fish_nfts_token_id;not null"`
	ContractAddress string `gorm:"size:64"`
	ChainID         int64  `gorm:"not null;default:137"`
	Name            string `gorm:"size:80;not null"`
	Species         string `gorm:"size:100;not null"`
	Rarity          string `gorm:"size:32;not null"`
	Color           string `gorm:"size:16;not null"`
	Accent          string `gorm:"size:16;not null"`
	Level           int    `gorm:"not null;default:1"`
	XP              int    `gorm:"not null;default:0"`
	Hunger          int    `gorm:"not null;default:70"`
	Cleanliness     int    `gorm:"not null;default:90"`
	Happiness       int    `gorm:"not null;default:80"`
	Bond            int    `gorm:"not null;default:50"`
	InTank          bool   `gorm:"not null;default:true"`
	MetadataURI     string `gorm:"size:512"`
	ImageURL        string `gorm:"size:512"`
	LastFedAt       *time.Time
	LastPlayedAt    *time.Time
	LastCleanedAt   *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

func (legacyFishNFT) TableName() string { return "fish_nfts" }

type legacyDecoration struct {
	ID        uint   `gorm:"primaryKey"`
	Code      string `gorm:"size:50;uniqueIndex:idx_decorations_code;not null"`
	Name      string `gorm:"size:100;not null"`
	Category  string `gorm:"size:32;not null"`
	Rarity    string `gorm:"size:32;not null"`
	Icon      string `gorm:"size:16"`
	PearlCost int    `gorm:"not null;default:0"`
	BonusType string `gorm:"size:32"`
	Bonus     int    `gorm:"not null;default:0"`
	CreatedAt time.Time
	UpdatedAt time.Time
}

func (legacyDecoration) TableName() string { return "decorations" }

type legacyPlayerDecoration struct {
	ID           uint `gorm:"primaryKey"`
	PlayerID     uint `gorm:"uniqueIndex:idx_player_decoration;not null"`
	DecorationID uint `gorm:"uniqueIndex:idx_player_decoration;not null"`
	Quantity     int  `gorm:"not null;default:1"`
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

func (legacyPlayerDecoration) TableName() string { return "player_decorations" }

type legacyCareLog struct {
	ID        uint   `gorm:"primaryKey"`
	PlayerID  uint   `gorm:"not null"`
	FishNFTID uint   `gorm:"column:fish_nft_id;not null"`
	Action    string `gorm:"size:24;not null"`
	StatGain  int    `gorm:"not null"`
	XPGain    int    `gorm:"not null"`
	CreatedAt time.Time
}

func (legacyCareLog) TableName() string { return "care_logs" }

type legacyDailyTask struct {
	ID           uint      `gorm:"primaryKey"`
	PlayerID     uint      `gorm:"uniqueIndex:idx_daily_task;not null"`
	TaskDate     time.Time `gorm:"type:date;uniqueIndex:idx_daily_task;not null"`
	Code         string    `gorm:"size:40;uniqueIndex:idx_daily_task;not null"`
	Title        string    `gorm:"size:120;not null"`
	Target       int       `gorm:"not null"`
	Progress     int       `gorm:"not null;default:0"`
	RewardPearls int       `gorm:"not null;default:0"`
	Completed    bool      `gorm:"not null;default:false"`
	Claimed      bool      `gorm:"not null;default:false"`
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

func (legacyDailyTask) TableName() string { return "daily_tasks" }

// buildLegacyDatabase creates a database the way the first version left it:
// two keepers, the second with the demo cast, all nine decorations and tasks
// under the old codes.
func buildLegacyDatabase(t *testing.T, db *gorm.DB, wallet string) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatalf("build legacy database: %v", err)
		}
	}
	must(db.AutoMigrate(&legacyPlayer{}, &legacyAquarium{}, &legacyFishNFT{}, &legacyDecoration{},
		&legacyPlayerDecoration{}, &legacyCareLog{}, &legacyDailyTask{}))

	created := testStart.AddDate(0, 0, -20)
	must(db.Create(&[]legacyPlayer{
		{ID: 1, WalletAddress: "0x00000000000000000000000000000000000ba04", DisplayName: "Alex", Pearls: 128, Level: 1, CreatedAt: created},
		{ID: 2, WalletAddress: wallet, DisplayName: "Legacy Keeper", Pearls: 128, Level: 1, XP: 40, CreatedAt: created},
	}).Error)
	must(db.Create(&[]legacyAquarium{
		{ID: 1, PlayerID: 1, Name: "My Aquarium", Temperature: 26, LightTheme: "aqua", PlantTheme: "kelp", ToyTheme: "hoop", BubblesEnabled: true},
		{ID: 2, PlayerID: 2, Name: "Legacy Tank", Temperature: 26, LightTheme: "sunset", PlantTheme: "coral", ToyTheme: "castle", BubblesEnabled: true},
	}).Error)
	must(db.Create(&[]legacyFishNFT{
		{ID: 1, AquariumID: 1, OwnerID: 1, TokenID: "1-0042", ChainID: 137, Name: "Bao", Species: "Cloudscale Fish", Rarity: "legendary", Color: "#ff8a5b", Accent: "#ffd166", Level: 12, XP: 1120, Hunger: 76, Happiness: 84, Bond: 72, InTank: true, CreatedAt: created},
		{ID: 5, AquariumID: 2, OwnerID: 2, TokenID: "2-0183", ChainID: 137, Name: "Bao", Species: "Cloudscale Fish", Rarity: "legendary", Color: "#ff8a5b", Accent: "#ffd166", Level: 12, XP: 1120, Hunger: 76, Happiness: 84, Bond: 72, InTank: true, CreatedAt: created},
		{ID: 6, AquariumID: 2, OwnerID: 2, TokenID: "2-0184", ChainID: 137, Name: "Cloud", Species: "Azurefin Fish", Rarity: "epic", Color: "#7cc6fe", Accent: "#e0f2fe", Level: 8, XP: 720, Hunger: 81, Happiness: 79, Bond: 64, InTank: true, CreatedAt: created},
		{ID: 7, AquariumID: 2, OwnerID: 2, TokenID: "2-0185", ChainID: 137, Name: "Sunny", Species: "Firetail Fish", Rarity: "rare", Color: "#ffb703", Accent: "#fb8500", Level: 6, XP: 520, Hunger: 32, Happiness: 75, Bond: 57, InTank: true, CreatedAt: created},
		{ID: 8, AquariumID: 2, OwnerID: 2, TokenID: "2-0186", ChainID: 137, Name: "Moss", Species: "Deepwood Fish", Rarity: "common", Color: "#52b788", Accent: "#d8f3dc", Level: 3, XP: 240, Hunger: 72, Happiness: 82, Bond: 49, InTank: true, CreatedAt: created},
	}).Error)

	decorations := []legacyDecoration{}
	for i, code := range []string{"aqua", "sunset", "moon", "kelp", "coral", "lotus", "hoop", "castle", "chest"} {
		decorations = append(decorations, legacyDecoration{
			ID: uint(i + 1), Code: code, Name: code, Category: []string{"light", "plant", "toy"}[i/3], Rarity: "common",
		})
	}
	must(db.Create(&decorations).Error)
	owned := []legacyPlayerDecoration{}
	for decoration := uint(1); decoration <= 9; decoration++ {
		owned = append(owned, legacyPlayerDecoration{PlayerID: 2, DecorationID: decoration, Quantity: 1})
	}
	must(db.Create(&owned).Error)
	must(db.Create(&legacyCareLog{PlayerID: 2, FishNFTID: 5, Action: "feed", StatGain: 18, XPGain: 12, CreatedAt: created}).Error)

	yesterday := time.Date(testStart.Year(), testStart.Month(), testStart.Day()-1, 0, 0, 0, 0, time.UTC)
	must(db.Create(&[]legacyDailyTask{
		{PlayerID: 2, TaskDate: yesterday, Code: "feed_fish", Title: "Feed your fish", Target: 3, Progress: 3, RewardPearls: 20, Completed: true},
		{PlayerID: 2, TaskDate: yesterday, Code: "decorate_tank", Title: "Decorate your tank", Target: 1, Progress: 0, RewardPearls: 15},
	}).Error)
}

func TestLegacyDatabaseIsUpgraded(t *testing.T) {
	w := newWallet(t)
	h := newHarness(t, func(s *setup) {
		s.before = func(db *gorm.DB) { buildLegacyDatabase(t, db, strings.ToLower(w.Address)) }
	})

	// What the server does at startup, twice: the second run finds nothing to do.
	upgraded, err := h.game.UpgradeLegacyWorlds(t.Context())
	if err != nil || upgraded != 2 {
		t.Fatalf("UpgradeLegacyWorlds = %d, %v; want 2 keepers upgraded", upgraded, err)
	}
	if again, err := h.game.UpgradeLegacyWorlds(t.Context()); err != nil || again != 0 {
		t.Fatalf("second UpgradeLegacyWorlds = %d, %v; want nothing left to do", again, err)
	}
	// Nothing of the old data was dropped.
	for _, table := range []string{"care_logs", "decorations", "player_decorations"} {
		if !h.db.Migrator().HasTable(table) {
			t.Fatalf("table %s was dropped", table)
		}
	}
	if !h.db.Migrator().HasColumn(&legacyFishNFT{}, "hunger") {
		t.Fatal("the old hunger column was dropped")
	}

	// The old keeper signs in with their wallet and finds their world.
	keeper, created := h.walletSignIn(w, "")
	if created || keeper.ID != 2 {
		t.Fatalf("sign-in: created %v id %d, want the existing keeper 2", created, keeper.ID)
	}
	snapshot := keeper.Snapshot
	player := snapshot.Player
	if player.DisplayName != "Legacy Keeper" || player.Pearls != 128 || player.XP != 40 || player.IsGuest || player.WalletAddress != strings.ToLower(w.Address) {
		t.Fatalf("player = %+v", player)
	}

	want := map[string]struct {
		species, speciesName, rarity string
		level, fullness, happiness   int
	}{
		"Bao":   {game.SpeciesGuppy, "Cloudscale Guppy", "legendary", 12, 76, 84},
		"Cloud": {game.SpeciesAngelfish, "Azurefin Angelfish", "epic", 8, 81, 79},
		"Sunny": {game.SpeciesBetta, "Firetail Betta", "rare", 6, 32, 75},
		"Moss":  {game.SpeciesTetra, "Deepwood Tetra", "common", 3, 72, 82},
	}
	if len(snapshot.Fish) != len(want) {
		t.Fatalf("fish = %d, want %d", len(snapshot.Fish), len(want))
	}
	genes := regexp.MustCompile(`^0x[0-9a-f]{64}$`)
	for _, fish := range snapshot.Fish {
		expected := want[fish.Name]
		if fish.SpeciesCode != expected.species || fish.SpeciesName != expected.speciesName || fish.Rarity != expected.rarity ||
			fish.Level != expected.level || fish.Fullness != expected.fullness || fish.Happiness != expected.happiness {
			t.Fatalf("%s = %+v, want %+v", fish.Name, fish, expected)
		}
		if !genes.MatchString(fish.Genes) || (fish.Sex != "male" && fish.Sex != "female") || fish.Look.Body == "" {
			t.Fatalf("%s: genes %q sex %q look %+v", fish.Name, fish.Genes, fish.Sex, fish.Look)
		}
		if fish.Stage != "adult" || fish.Growth != 100 || fish.Location != "tank" || fish.Health != 100 || fish.Disease != nil {
			t.Fatalf("%s = %+v, want a healthy adult in the tank", fish.Name, fish)
		}
		// The old "2-0183" style ids were never tokens: every old fish is off-chain.
		if fish.Chain != (dto.FishChain{Status: "offchain", ChainID: 80002}) {
			t.Fatalf("%s: chain = %+v, want off-chain with no token", fish.Name, fish.Chain)
		}
	}
	// The same fish gets the same genes on every run.
	if again := h.bootstrap(keeper.Token); fishNamed(t, again, "Moss").Genes != fishNamed(t, snapshot, "Moss").Genes {
		t.Fatal("genes of an upgraded fish changed between requests")
	}

	tank := snapshot.Tank
	if tank.Name != "Legacy Tank" || tank.Tier != "standard" || tank.Population != 4 {
		t.Fatalf("tank = %+v", tank)
	}
	// The old tank was kept at 26 °C, so it gets the heater that implies.
	if tank.Equipment.HeaterLevel != 1 || tank.Equipment.TargetTemperature != 26 || tank.Water.Temperature != 26 || tank.Equipment.FilterLevel != 1 {
		t.Fatalf("equipment = %+v, water %+v", tank.Equipment, tank.Water)
	}
	if tank.Decor != (dto.TankDecor{LightTheme: "sunset", PlantTheme: "coral", ToyTheme: "castle", BubblesEnabled: true}) {
		t.Fatalf("decor = %+v", tank.Decor)
	}
	if tank.Water.Status != "pristine" {
		t.Fatalf("water = %+v, want a clean start", tank.Water)
	}

	for _, code := range []string{"aqua", "sunset", "moon", "kelp", "coral", "lotus", "hoop", "castle", "chest"} {
		if quantity(snapshot, code) != 1 {
			t.Fatalf("decoration %s was not carried over: %+v", code, snapshot.Inventory)
		}
	}
	if quantity(snapshot, "flakes") != 20 || quantity(snapshot, "pellets") != 6 {
		t.Fatalf("an upgraded keeper needs starter food: %+v", snapshot.Inventory)
	}

	// Today's tasks use the new codes; yesterday's finished old task can still be claimed.
	if len(snapshot.DailyTasks) != 4 || snapshot.DailyTasks[0].Code != "feed_three" {
		t.Fatalf("daily tasks = %+v", snapshot.DailyTasks)
	}
	claimed := h.act(http.MethodPost, "/daily-tasks/claim", keeper.Token, nil)
	if claimed.Outcome.PearlsDelta != 20 || claimed.Snapshot.Player.Pearls != 148 {
		t.Fatalf("claiming the old task: %+v", claimed.Outcome)
	}

	// The old keeper plays on: care, the shop, the hatchery and the market all work on the old tables.
	sunny := fishNamed(t, snapshot, "Sunny")
	fed := h.act(http.MethodPost, "/fish/"+itoa(sunny.ID)+"/feed", keeper.Token, map[string]string{"food_code": "pellets"})
	if fishByID(t, fed.Snapshot, sunny.ID).Fullness != 72 {
		t.Fatalf("Sunny after a meal = %+v", fishByID(t, fed.Snapshot, sunny.ID))
	}
	egg := h.act(http.MethodPost, "/shop/mystery_egg/purchase", keeper.Token, nil)
	h.clock.Advance(30 * time.Minute)
	hatched := h.act(http.MethodPost, "/hatchery/eggs/"+itoa(*egg.Outcome.EggID)+"/hatch", keeper.Token, nil)
	if hatched.Snapshot.Tank.Population != 5 {
		t.Fatalf("population after hatching = %d, want 5", hatched.Snapshot.Tank.Population)
	}
	if stock := h.listings(keeper.Token, ""); len(stock) != 8 {
		t.Fatalf("market has %d listings, want 8", len(stock))
	}
	moss := fishNamed(t, snapshot, "Moss")
	h.act(http.MethodPost, "/market/listings", keeper.Token, map[string]any{"fish_id": moss.ID, "price_pearls": 40})

	// The other old keeper was upgraded too.
	other, _, err := h.tokens.Issue(1, false, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	alex := h.bootstrap(other)
	if alex.Player.DisplayName != "Alex" || len(alex.Fish) != 1 || alex.Fish[0].Chain.Status != "offchain" || quantity(alex, "sunset") != 0 || quantity(alex, "aqua") != 1 {
		t.Fatalf("Alex = %+v, fish %+v", alex.Player, alex.Fish)
	}
}
