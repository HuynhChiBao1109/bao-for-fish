package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"server/internal/apperror"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"
)

// SeedCatalog mirrors the supplies catalog into the database. It is
// idempotent and runs at every startup.
func (s *Service) SeedCatalog(ctx context.Context) error {
	items := make([]model.Item, 0, len(game.Items))
	for order, item := range game.Items {
		items = append(items, model.Item{
			Code: item.Code, Name: item.Name, Category: item.Category, Rarity: item.Rarity,
			Description: item.Description, PearlCost: item.PearlCost, PackSize: item.PackSize,
			Consumable: item.Consumable, Nutrition: item.Nutrition, HappinessBonus: item.HappinessBonus,
			HealthBonus: item.HealthBonus, Cures: item.Cures, EquipmentKind: item.EquipmentKind,
			EquipmentLevel: item.EquipmentLevel, TankTier: item.TankTier,
			IncubationMinutes: item.IncubationMinutes, SortOrder: order,
		})
	}
	return s.repo.SeedItems(ctx, items)
}

// UpgradeLegacyWorlds brings keepers created by the first version of the
// game up to date: it fills in everything the new rules need for their tank,
// fish and inventory. It runs at every startup, touches each keeper once
// (players.world_version records it) and returns how many were upgraded.
func (s *Service) UpgradeLegacyWorlds(ctx context.Context) (int, error) {
	ids, err := s.repo.PlayersBelowWorldVersion(ctx, model.CurrentWorldVersion)
	if err != nil {
		return 0, err
	}
	upgraded := 0
	for _, id := range ids {
		err := s.repo.Transaction(ctx, func(tx *repository.Repository) error {
			locked, err := tx.LockPlayers(ctx, id)
			if err != nil {
				return err
			}
			player := locked[id]
			if player == nil || player.WorldVersion >= model.CurrentWorldVersion {
				return nil // deleted, or another instance got there first
			}
			if err := s.upgradeLegacyWorld(ctx, tx, player); err != nil {
				return fmt.Errorf("upgrade keeper %d: %w", id, err)
			}
			upgraded++
			return nil
		})
		if err != nil {
			return upgraded, err
		}
	}
	if upgraded > 0 {
		slog.Info("upgraded keepers from the first version", "count", upgraded)
	}
	return upgraded, nil
}

func (s *Service) upgradeLegacyWorld(ctx context.Context, tx *repository.Repository, player *model.Player) error {
	now := s.Now()

	// Tank: the first version only stored a temperature. Start the new
	// chemistry from clean water, and keep the tank as warm as it was by
	// fitting the heater that warmth implies.
	tank, err := tx.TankByPlayer(ctx, player.ID)
	switch {
	case errors.Is(err, apperror.ErrNotFound):
		tank = s.newTank(player, now)
		if err := tx.CreateTank(ctx, tank); err != nil {
			return err
		}
	case err != nil:
		return err
	default:
		fresh := s.newTank(player, now)
		warmth := tank.Temperature
		tank.Tier = fresh.Tier
		tank.PH, tank.Ammonia, tank.Nitrite = fresh.PH, 0, 0
		tank.Nitrate, tank.Oxygen, tank.Clarity = 8, fresh.Oxygen, 96
		tank.FilterLevel, tank.FilterCondition = 1, 100
		tank.AirPumpLevel, tank.LightOn = 0, true
		tank.HeaterLevel, tank.TargetTemperature = 0, fresh.TargetTemperature
		if warmth > sim.AmbientTemperature {
			tank.HeaterLevel = 1
			tank.TargetTemperature = min(warmth, sim.HeaterMaxTemperature(1))
			tank.Temperature = tank.TargetTemperature
		} else {
			tank.Temperature = sim.AmbientTemperature
		}
		for _, theme := range []struct {
			value    *string
			category string
			fallback string
		}{
			{&tank.LightTheme, game.CategoryLight, game.DefaultLight},
			{&tank.PlantTheme, game.CategoryPlant, game.DefaultPlant},
			{&tank.ToyTheme, game.CategoryToy, game.DefaultToy},
		} {
			if item, ok := game.ItemByCode(*theme.value); !ok || item.Category != theme.category {
				*theme.value = theme.fallback
			}
		}
		tank.LastAutoReadingAt = &now
		tank.SimulatedAt = &now
		if err := tx.SaveTank(ctx, tank); err != nil {
			return err
		}
	}
	if err := tx.AddReadings(ctx, []*model.WaterReading{gamestate.Reading(tank.ID, gamestate.Water(tank), model.ReadingAuto, now)}); err != nil {
		return err
	}

	// Fish: give every old fish a species code, genes, a sex and a life stage.
	// Their old fake token ids stay in the serial column and are never read
	// as blockchain data: every old fish starts off-chain.
	care, err := tx.LegacyCareStats(ctx, player.ID)
	if err != nil {
		return err
	}
	fish, err := tx.FishWithoutGenes(ctx, player.ID)
	if err != nil {
		return err
	}
	for _, f := range fish {
		upgradeLegacyFish(f, tank.ID, care[f.ID], now)
		if err := tx.SaveFish(ctx, f); err != nil {
			return err
		}
	}

	// Inventory: carry over owned decorations, make sure the decor in use
	// and the free defaults are owned, and hand out starter food, which the
	// first version did not have.
	owned := map[string]bool{}
	inventory, err := tx.Inventory(ctx, player.ID)
	if err != nil {
		return err
	}
	hasFood := false
	for _, item := range inventory {
		owned[item.ItemCode] = true
		if catalog, ok := game.ItemByCode(item.ItemCode); ok && catalog.Category == game.CategoryFood && item.Quantity > 0 {
			hasFood = true
		}
	}
	legacyCodes, err := tx.LegacyDecorationCodes(ctx, player.ID)
	if err != nil {
		return err
	}
	decor := append(append([]string{}, game.DefaultDecor...), legacyCodes...)
	decor = append(decor, tank.LightTheme, tank.PlantTheme, tank.ToyTheme)
	for _, code := range decor {
		if _, known := game.ItemByCode(code); !known || owned[code] {
			continue
		}
		owned[code] = true
		if err := tx.SaveInventoryItem(ctx, &model.InventoryItem{PlayerID: player.ID, ItemCode: code, Quantity: 1}); err != nil {
			return err
		}
	}
	if !hasFood && !player.IsHouse {
		for _, code := range sortedKeys(game.StarterFood) {
			if owned[code] {
				continue
			}
			if err := tx.SaveInventoryItem(ctx, &model.InventoryItem{PlayerID: player.ID, ItemCode: code, Quantity: game.StarterFood[code]}); err != nil {
				return err
			}
		}
	}

	if _, err := tx.Stats(ctx, player.ID); err != nil {
		return err
	}
	player.Level, _, _ = game.KeeperLevel(player.XP)
	player.WorldVersion = model.CurrentWorldVersion
	return tx.SavePlayer(ctx, player)
}

// upgradeLegacyFish fills in the columns the first version did not have.
func upgradeLegacyFish(fish *model.Fish, tankID uint, care repository.LegacyCare, now time.Time) {
	species := game.MustSpecies(game.SpeciesCodeForLegacyName(fish.SpeciesName))
	genes := game.GenesFromSeed(fmt.Sprintf("%s/%d", fish.Serial, fish.ID))
	if branded, ok := game.BrandGenes(fish.Name, species.Code, genes); ok {
		genes = branded // the old demo cast keeps the brand look
	}
	look := game.LookOf(genes, species.Body)

	fish.AquariumID = tankID
	fish.SpeciesCode = species.Code
	fish.SpeciesName = species.Name
	fish.Genes = genes.Hex()
	fish.Sex = genes.Sex()
	fish.Color, fish.Accent = look.Primary, look.Accent
	if !game.ValidRarity(fish.Rarity) {
		fish.Rarity = game.RarityCommon
	}

	// Old fish had levels but no age: treat them as grown.
	fish.Stage, fish.Growth = sim.StageAdult, 100
	born := fish.CreatedAt
	if born.IsZero() {
		born = now
	}
	fish.BornAt = born.AddDate(0, 0, -30)
	fish.Generation = 0
	if fish.Level < 1 {
		fish.Level = sim.LevelForXP(fish.XP)
	}

	fish.Fullness, fish.Happiness, fish.Health = 70, 80, 100
	if care.Hunger > 0 {
		fish.Fullness = float64(min(100, care.Hunger))
	}
	if care.Happiness > 0 {
		fish.Happiness = float64(min(100, care.Happiness))
	}
	fish.Bond = max(0, min(100, fish.Bond))
	fish.Disease, fish.DiseaseSince = "", nil
	fish.Location, fish.ListingID = sim.LocationTank, nil

	fish.ChainStatus = game.ChainOffchain
	fish.ChainTokenID, fish.ContractAddress, fish.ChainID = "", "", 0
	fish.MintTxHash, fish.MintedAt = "", nil
}
