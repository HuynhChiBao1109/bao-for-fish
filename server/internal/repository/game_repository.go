package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type GameRepository struct {
	db              *gorm.DB
	contractAddress string
	seedDemoData    bool
}

type AquariumSettings struct {
	Name           *string
	LightTheme     *string
	PlantTheme     *string
	ToyTheme       *string
	BubblesEnabled *bool
}

func New(db *gorm.DB, contractAddress string, seedDemoData bool) *GameRepository {
	return &GameRepository{db: db, contractAddress: contractAddress, seedDemoData: seedDemoData}
}

func (r *GameRepository) SeedCatalog(ctx context.Context) error {
	items := []model.Decoration{
		{Code: "aqua", Name: "Aqua Glow", Category: "light", Rarity: "common", Icon: "☀", PearlCost: 0},
		{Code: "sunset", Name: "Coral Sunset", Category: "light", Rarity: "rare", Icon: "◒", PearlCost: 24},
		{Code: "moon", Name: "Moonlit Tide", Category: "light", Rarity: "epic", Icon: "☾", PearlCost: 36},
		{Code: "kelp", Name: "Kelp Forest", Category: "plant", Rarity: "common", Icon: "🌿", PearlCost: 0},
		{Code: "coral", Name: "Peach Coral", Category: "plant", Rarity: "rare", Icon: "🪸", PearlCost: 28},
		{Code: "lotus", Name: "Sea Lotus", Category: "plant", Rarity: "epic", Icon: "🪷", PearlCost: 42},
		{Code: "hoop", Name: "Coral Hoop", Category: "toy", Rarity: "common", Icon: "⭕", PearlCost: 0, BonusType: "happiness", Bonus: 2},
		{Code: "castle", Name: "Sand Castle", Category: "toy", Rarity: "rare", Icon: "🏰", PearlCost: 32, BonusType: "exploration", Bonus: 3},
		{Code: "chest", Name: "Pearl Chest", Category: "toy", Rarity: "epic", Icon: "🧰", PearlCost: 48, BonusType: "luck", Bonus: 2},
	}

	return r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "code"}},
		DoUpdates: clause.AssignmentColumns([]string{"name", "category", "rarity", "icon", "pearl_cost", "bonus_type", "bonus", "updated_at"}),
	}).Create(&items).Error
}

func (r *GameRepository) ConnectPlayer(ctx context.Context, walletAddress, displayName string) (*model.Player, bool, error) {
	return r.connectPlayer(ctx, walletAddress, displayName, r.seedDemoData)
}

// ConnectDemoPlayer creates the isolated player used by the public demo
// bootstrap endpoint. Demo content is always seeded for this player, even
// when real wallet sessions have SEED_DEMO_DATA disabled.
func (r *GameRepository) ConnectDemoPlayer(ctx context.Context, walletAddress, displayName string) (*model.Player, bool, error) {
	return r.connectPlayer(ctx, walletAddress, displayName, true)
}

func (r *GameRepository) connectPlayer(ctx context.Context, walletAddress, displayName string, seedDemoData bool) (*model.Player, bool, error) {
	walletAddress = strings.ToLower(strings.TrimSpace(walletAddress))
	requestedName := strings.TrimSpace(displayName)
	initialName := requestedName
	if initialName == "" {
		initialName = "Ocean Keeper"
	}

	var player model.Player
	created := false
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		result := tx.Where("wallet_address = ?", walletAddress).
			Attrs(model.Player{WalletAddress: walletAddress, DisplayName: initialName, Pearls: 128, Level: 1}).
			FirstOrCreate(&player)
		if result.Error != nil {
			return result.Error
		}
		created = result.RowsAffected == 1

		if !created && requestedName != "" && player.DisplayName != requestedName {
			if err := tx.Model(&player).Update("display_name", requestedName).Error; err != nil {
				return err
			}
			player.DisplayName = requestedName
		}

		return r.ensurePlayerWorld(tx, &player, seedDemoData)
	})
	if err != nil {
		return nil, false, err
	}
	return &player, created, nil
}

func (r *GameRepository) PlayerByWallet(ctx context.Context, walletAddress string) (*model.Player, error) {
	var player model.Player
	err := r.db.WithContext(ctx).
		Where("wallet_address = ?", strings.ToLower(strings.TrimSpace(walletAddress))).
		First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, apperror.ErrUnauthorized
	}
	return &player, err
}

func (r *GameRepository) Snapshot(ctx context.Context, playerID uint) (*model.GameSnapshot, error) {
	if err := r.ensureDailyTasks(r.db.WithContext(ctx), playerID); err != nil {
		return nil, err
	}

	var player model.Player
	if err := r.db.WithContext(ctx).First(&player, playerID).Error; err != nil {
		return nil, mapNotFound(err)
	}

	var aquarium model.Aquarium
	err := r.db.WithContext(ctx).
		Preload("Fish", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).
		Preload("Decorations", "active = ?", true).
		Preload("Decorations.Decoration").
		Where("player_id = ?", playerID).
		First(&aquarium).Error
	if err != nil {
		return nil, mapNotFound(err)
	}

	var inventory []model.PlayerDecoration
	if err := r.db.WithContext(ctx).
		Preload("Decoration").
		Where("player_id = ?", playerID).
		Order("id ASC").
		Find(&inventory).Error; err != nil {
		return nil, err
	}

	var tasks []model.DailyTask
	if err := r.db.WithContext(ctx).
		Where("player_id = ? AND task_date = ?", playerID, today()).
		Order("id ASC").
		Find(&tasks).Error; err != nil {
		return nil, err
	}

	return &model.GameSnapshot{Player: player, Aquarium: aquarium, Inventory: inventory, Tasks: tasks}, nil
}

func (r *GameRepository) Fish(ctx context.Context, playerID uint) ([]model.FishNFT, error) {
	var result []model.FishNFT
	err := r.db.WithContext(ctx).
		Where("owner_id = ?", playerID).
		Order("id ASC").
		Find(&result).Error
	return result, err
}

func (r *GameRepository) FishByID(ctx context.Context, playerID, fishID uint) (*model.FishNFT, error) {
	var fish model.FishNFT
	err := r.db.WithContext(ctx).
		Where("id = ? AND owner_id = ?", fishID, playerID).
		First(&fish).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, apperror.ErrNotFound
	}
	return &fish, err
}

func (r *GameRepository) CareForFish(ctx context.Context, playerID, fishID uint, action string) (*model.FishNFT, error) {
	var fish model.FishNFT
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("id = ? AND owner_id = ?", fishID, playerID).
			First(&fish).Error; err != nil {
			return mapNotFound(err)
		}

		now := time.Now().UTC()
		statGain, xpGain := 12, 5
		updates := map[string]any{}

		switch action {
		case "feed":
			updates["hunger"] = clamp(fish.Hunger+statGain, 0, 100)
			updates["last_fed_at"] = now
		case "clean":
			xpGain = 8
			updates["cleanliness"] = clamp(fish.Cleanliness+statGain, 0, 100)
			updates["last_cleaned_at"] = now
		case "play":
			xpGain = 10
			updates["happiness"] = clamp(fish.Happiness+statGain, 0, 100)
			updates["bond"] = clamp(fish.Bond+2, 0, 100)
			updates["last_played_at"] = now
		default:
			return apperror.ErrInvalidAction
		}

		newXP := fish.XP + xpGain
		updates["xp"] = newXP
		updates["level"] = 1 + newXP/100
		if err := tx.Model(&fish).Updates(updates).Error; err != nil {
			return err
		}

		if err := tx.Create(&model.CareLog{
			PlayerID: playerID, FishNFTID: fish.ID, Action: action, StatGain: statGain, XPGain: xpGain,
		}).Error; err != nil {
			return err
		}

		if err := incrementTask(tx, playerID, "care_fish", 1); err != nil {
			return err
		}
		if action == "feed" {
			if err := incrementTask(tx, playerID, "feed_fish", 1); err != nil {
				return err
			}
		}

		return tx.First(&fish, fish.ID).Error
	})
	return &fish, err
}

func (r *GameRepository) UpdateAquarium(ctx context.Context, playerID, aquariumID uint, settings AquariumSettings) (*model.Aquarium, error) {
	var aquarium model.Aquarium
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("id = ? AND player_id = ?", aquariumID, playerID).
			First(&aquarium).Error; err != nil {
			return mapNotFound(err)
		}

		updates := map[string]any{}
		if settings.Name != nil {
			updates["name"] = strings.TrimSpace(*settings.Name)
		}
		if settings.LightTheme != nil {
			if err := r.requireOwnedDecoration(tx, playerID, "light", *settings.LightTheme); err != nil {
				return err
			}
			updates["light_theme"] = *settings.LightTheme
		}
		if settings.PlantTheme != nil {
			if err := r.requireOwnedDecoration(tx, playerID, "plant", *settings.PlantTheme); err != nil {
				return err
			}
			updates["plant_theme"] = *settings.PlantTheme
		}
		if settings.ToyTheme != nil {
			if err := r.requireOwnedDecoration(tx, playerID, "toy", *settings.ToyTheme); err != nil {
				return err
			}
			updates["toy_theme"] = *settings.ToyTheme
		}
		if settings.BubblesEnabled != nil {
			updates["bubbles_enabled"] = *settings.BubblesEnabled
		}

		if len(updates) == 0 {
			return nil
		}
		if err := tx.Model(&aquarium).Updates(updates).Error; err != nil {
			return err
		}
		if err := incrementTask(tx, playerID, "decorate_tank", 1); err != nil {
			return err
		}
		return tx.First(&aquarium, aquarium.ID).Error
	})
	return &aquarium, err
}

func (r *GameRepository) Catalog(ctx context.Context, playerID uint) ([]model.CatalogItem, error) {
	var decorations []model.Decoration
	if err := r.db.WithContext(ctx).Order("category ASC, pearl_cost ASC").Find(&decorations).Error; err != nil {
		return nil, err
	}

	var inventory []model.PlayerDecoration
	if err := r.db.WithContext(ctx).Where("player_id = ?", playerID).Find(&inventory).Error; err != nil {
		return nil, err
	}
	owned := make(map[uint]int, len(inventory))
	for _, item := range inventory {
		owned[item.DecorationID] = item.Quantity
	}

	result := make([]model.CatalogItem, 0, len(decorations))
	for _, decoration := range decorations {
		quantity := owned[decoration.ID]
		result = append(result, model.CatalogItem{Decoration: decoration, Owned: quantity > 0, Quantity: quantity})
	}
	return result, nil
}

func (r *GameRepository) PurchaseDecoration(ctx context.Context, playerID uint, code string) (*model.PlayerDecoration, error) {
	var inventory model.PlayerDecoration
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var decoration model.Decoration
		if err := tx.Where("code = ?", code).First(&decoration).Error; err != nil {
			return mapNotFound(err)
		}

		err := tx.Preload("Decoration").
			Where("player_id = ? AND decoration_id = ?", playerID, decoration.ID).
			First(&inventory).Error
		if err == nil {
			return apperror.ErrDecorationOwned
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		var player model.Player
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&player, playerID).Error; err != nil {
			return mapNotFound(err)
		}
		if player.Pearls < decoration.PearlCost {
			return apperror.ErrInsufficientPearls
		}
		if err := tx.Model(&player).Update("pearls", player.Pearls-decoration.PearlCost).Error; err != nil {
			return err
		}

		inventory = model.PlayerDecoration{PlayerID: playerID, DecorationID: decoration.ID, Quantity: 1}
		if err := tx.Create(&inventory).Error; err != nil {
			return err
		}
		inventory.Decoration = decoration
		return nil
	})
	return &inventory, err
}

func (r *GameRepository) DailyTasks(ctx context.Context, playerID uint) ([]model.DailyTask, error) {
	if err := r.ensureDailyTasks(r.db.WithContext(ctx), playerID); err != nil {
		return nil, err
	}
	var tasks []model.DailyTask
	err := r.db.WithContext(ctx).
		Where("player_id = ? AND task_date = ?", playerID, today()).
		Order("id ASC").
		Find(&tasks).Error
	return tasks, err
}

func (r *GameRepository) ClaimDailyRewards(ctx context.Context, playerID uint) ([]model.DailyTask, int, error) {
	var tasks []model.DailyTask
	reward := 0
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("player_id = ? AND task_date = ? AND completed = ? AND claimed = ?", playerID, today(), true, false).
			Find(&tasks).Error; err != nil {
			return err
		}
		if len(tasks) == 0 {
			return apperror.ErrNothingToClaim
		}
		ids := make([]uint, 0, len(tasks))
		for i := range tasks {
			reward += tasks[i].RewardPearls
			ids = append(ids, tasks[i].ID)
			tasks[i].Claimed = true
		}
		if err := tx.Model(&model.DailyTask{}).Where("id IN ?", ids).Update("claimed", true).Error; err != nil {
			return err
		}

		var player model.Player
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&player, playerID).Error; err != nil {
			return mapNotFound(err)
		}
		return tx.Model(&player).Update("pearls", player.Pearls+reward).Error
	})
	return tasks, reward, err
}

func (r *GameRepository) ensurePlayerWorld(tx *gorm.DB, player *model.Player, seedDemoData bool) error {
	var aquarium model.Aquarium
	if err := tx.Where("player_id = ?", player.ID).
		Attrs(model.Aquarium{
			Name: player.DisplayName + "'s Aquarium", WaterQuality: 92, Temperature: 26,
			LightTheme: "aqua", PlantTheme: "kelp", ToyTheme: "hoop", BubblesEnabled: true,
		}).
		FirstOrCreate(&aquarium, model.Aquarium{PlayerID: player.ID}).Error; err != nil {
		return err
	}

	var fishCount int64
	if err := tx.Model(&model.FishNFT{}).Where("owner_id = ?", player.ID).Count(&fishCount).Error; err != nil {
		return err
	}
	if seedDemoData {
		seedFish := []model.FishNFT{
			{AquariumID: aquarium.ID, OwnerID: player.ID, TokenID: tokenID(player.ID, 183), ContractAddress: r.contractAddress, ChainID: 137, Name: "Bao", Species: "Cloudscale Fish", Rarity: "legendary", Color: "#d6f6ef", Accent: "#54bfae", Level: 12, XP: 1120, Hunger: 76, Cleanliness: 92, Happiness: 84, Bond: 72, InTank: true},
			{AquariumID: aquarium.ID, OwnerID: player.ID, TokenID: tokenID(player.ID, 247), ContractAddress: r.contractAddress, ChainID: 137, Name: "Cloud", Species: "Azurefin Fish", Rarity: "epic", Color: "#dcecff", Accent: "#679fe5", Level: 8, XP: 720, Hunger: 81, Cleanliness: 88, Happiness: 79, Bond: 64, InTank: true},
			{AquariumID: aquarium.ID, OwnerID: player.ID, TokenID: tokenID(player.ID, 502), ContractAddress: r.contractAddress, ChainID: 137, Name: "Sunny", Species: "Firetail Fish", Rarity: "rare", Color: "#fff0d6", Accent: "#efa95f", Level: 6, XP: 520, Hunger: 59, Cleanliness: 85, Happiness: 75, Bond: 57, InTank: true},
			{AquariumID: aquarium.ID, OwnerID: player.ID, TokenID: tokenID(player.ID, 714), ContractAddress: r.contractAddress, ChainID: 137, Name: "Moss", Species: "Deepwood Fish", Rarity: "common", Color: "#e3f3df", Accent: "#7cae71", Level: 3, XP: 240, Hunger: 72, Cleanliness: 91, Happiness: 82, Bond: 49, InTank: true},
		}
		if fishCount == 0 {
			if err := tx.Create(&seedFish).Error; err != nil {
				return err
			}
		} else {
			for i := range seedFish {
				if err := tx.Model(&model.FishNFT{}).
					Where("owner_id = ? AND token_id = ?", player.ID, seedFish[i].TokenID).
					Updates(map[string]any{"name": seedFish[i].Name, "species": seedFish[i].Species}).Error; err != nil {
					return err
				}
			}
		}
	}

	if seedDemoData {
		var catalog []model.Decoration
		if err := tx.Find(&catalog).Error; err != nil {
			return err
		}
		for _, decoration := range catalog {
			owned := model.PlayerDecoration{PlayerID: player.ID, DecorationID: decoration.ID, Quantity: 1}
			if err := tx.Where("player_id = ? AND decoration_id = ?", player.ID, decoration.ID).
				FirstOrCreate(&owned).Error; err != nil {
				return err
			}
		}
	}

	return r.ensureDailyTasks(tx, player.ID)
}

func (r *GameRepository) ensureDailyTasks(tx *gorm.DB, playerID uint) error {
	tasks := []model.DailyTask{
		{PlayerID: playerID, TaskDate: today(), Code: "feed_fish", Title: "Feed a fish once", Target: 1, RewardPearls: 4},
		{PlayerID: playerID, TaskDate: today(), Code: "care_fish", Title: "Care for fish three times", Target: 3, RewardPearls: 5},
		{PlayerID: playerID, TaskDate: today(), Code: "decorate_tank", Title: "Decorate the aquarium", Target: 1, RewardPearls: 3},
	}
	for i := range tasks {
		if err := tx.Where("player_id = ? AND task_date = ? AND code = ?", playerID, tasks[i].TaskDate, tasks[i].Code).
			Assign(map[string]any{"title": tasks[i].Title, "target": tasks[i].Target, "reward_pearls": tasks[i].RewardPearls}).
			FirstOrCreate(&tasks[i]).Error; err != nil {
			return err
		}
	}
	return nil
}

func (r *GameRepository) requireOwnedDecoration(tx *gorm.DB, playerID uint, category, code string) error {
	var decoration model.Decoration
	if err := tx.Where("category = ? AND code = ?", category, code).First(&decoration).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return apperror.ErrInvalidDecoration
		}
		return err
	}
	var inventory model.PlayerDecoration
	if err := tx.Where("player_id = ? AND decoration_id = ? AND quantity > ?", playerID, decoration.ID, 0).
		First(&inventory).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return apperror.ErrDecorationMissing
		}
		return err
	}
	return nil
}

func incrementTask(tx *gorm.DB, playerID uint, code string, amount int) error {
	var task model.DailyTask
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("player_id = ? AND task_date = ? AND code = ?", playerID, today(), code).
		First(&task).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil || task.Completed {
		return err
	}

	progress := clamp(task.Progress+amount, 0, task.Target)
	return tx.Model(&task).Updates(map[string]any{
		"progress":  progress,
		"completed": progress >= task.Target,
	}).Error
}

func today() time.Time {
	now := time.Now().UTC()
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}

func tokenID(playerID uint, base int) string {
	return fmt.Sprintf("%d-%04d", playerID, base)
}

func clamp(value, minValue, maxValue int) int {
	if value < minValue {
		return minValue
	}
	if value > maxValue {
		return maxValue
	}
	return value
}

func mapNotFound(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return apperror.ErrNotFound
	}
	return err
}
