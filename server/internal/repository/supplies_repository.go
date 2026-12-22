package repository

import (
	"context"

	"server/internal/model"

	"gorm.io/gorm/clause"
)

// SeedItems writes the supplies catalog. It is safe to run at every startup:
// rows are matched by code and updated in place, and items that no longer
// exist in the code are removed.
func (r *Repository) SeedItems(ctx context.Context, items []model.Item) error {
	if len(items) == 0 {
		return nil
	}
	return r.Transaction(ctx, func(tx *Repository) error {
		err := tx.db.WithContext(ctx).Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "code"}},
			DoUpdates: clause.AssignmentColumns([]string{
				"name", "category", "rarity", "description", "pearl_cost", "pack_size", "consumable",
				"nutrition", "happiness_bonus", "health_bonus", "cures", "equipment_kind", "equipment_level",
				"tank_tier", "incubation_minutes", "sort_order", "updated_at",
			}),
		}).Create(&items).Error
		if err != nil {
			return err
		}
		codes := make([]string, 0, len(items))
		for _, item := range items {
			codes = append(codes, item.Code)
		}
		return tx.db.WithContext(ctx).Where("code NOT IN ?", codes).Delete(&model.Item{}).Error
	})
}

// CountItems returns the number of catalog rows.
func (r *Repository) CountItems(ctx context.Context) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&model.Item{}).Count(&count).Error
	return count, err
}

// Inventory returns everything a keeper holds, including rows that dropped
// to zero.
func (r *Repository) Inventory(ctx context.Context, playerID uint) ([]*model.InventoryItem, error) {
	var items []*model.InventoryItem
	err := r.db.WithContext(ctx).Where("player_id = ?", playerID).Order("id ASC").Find(&items).Error
	return items, err
}

// SaveInventoryItem creates or updates one inventory row.
func (r *Repository) SaveInventoryItem(ctx context.Context, item *model.InventoryItem) error {
	if item.ID == 0 {
		return r.db.WithContext(ctx).Create(item).Error
	}
	return r.db.WithContext(ctx).Save(item).Error
}

// The first version of the game kept decorations in their own tables. They
// are read once, when an old keeper is upgraded, and never written again.
type legacyDecoration struct {
	ID   uint
	Code string
}

func (legacyDecoration) TableName() string { return "decorations" }

type legacyPlayerDecoration struct {
	ID           uint
	PlayerID     uint
	DecorationID uint
	Quantity     int
}

func (legacyPlayerDecoration) TableName() string { return "player_decorations" }

type legacyFish struct {
	ID        uint
	Hunger    int
	Happiness int
}

func (legacyFish) TableName() string { return "fish_nfts" }

// LegacyDecorationCodes returns the codes of the decorations an old keeper
// owned. It returns nothing on databases that never had the old tables.
func (r *Repository) LegacyDecorationCodes(ctx context.Context, playerID uint) ([]string, error) {
	migrator := r.db.WithContext(ctx).Migrator()
	if !migrator.HasTable(&legacyPlayerDecoration{}) || !migrator.HasTable(&legacyDecoration{}) {
		return nil, nil
	}
	var decorationIDs []uint
	if err := r.db.WithContext(ctx).Model(&legacyPlayerDecoration{}).
		Where("player_id = ? AND quantity > ?", playerID, 0).
		Pluck("decoration_id", &decorationIDs).Error; err != nil {
		return nil, err
	}
	if len(decorationIDs) == 0 {
		return nil, nil
	}
	var codes []string
	err := r.db.WithContext(ctx).Model(&legacyDecoration{}).
		Where("id IN ?", decorationIDs).
		Order("id ASC").
		Pluck("code", &codes).Error
	return codes, err
}

// LegacyCare is the care state the first version stored for a fish.
type LegacyCare struct {
	// Hunger was an integer where higher meant fuller.
	Hunger    int
	Happiness int
}

// LegacyCareStats returns the old integer care stats of a keeper's fish,
// keyed by fish id. It returns nothing on databases that never had the columns.
func (r *Repository) LegacyCareStats(ctx context.Context, ownerID uint) (map[uint]LegacyCare, error) {
	result := map[uint]LegacyCare{}
	migrator := r.db.WithContext(ctx).Migrator()
	if !migrator.HasColumn(&legacyFish{}, "hunger") || !migrator.HasColumn(&legacyFish{}, "happiness") {
		return result, nil
	}
	var rows []legacyFish
	if err := r.db.WithContext(ctx).Where("owner_id = ?", ownerID).Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		result[row.ID] = LegacyCare{Hunger: row.Hunger, Happiness: row.Happiness}
	}
	return result, nil
}
