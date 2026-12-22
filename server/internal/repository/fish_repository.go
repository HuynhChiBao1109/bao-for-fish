package repository

import (
	"context"

	"server/internal/model"
)

func (r *Repository) CreateFish(ctx context.Context, fish *model.Fish) error {
	return r.db.WithContext(ctx).Create(fish).Error
}

func (r *Repository) SaveFish(ctx context.Context, fish *model.Fish) error {
	return r.db.WithContext(ctx).Save(fish).Error
}

// FishByOwner returns every fish a keeper owns, in every location.
func (r *Repository) FishByOwner(ctx context.Context, ownerID uint) ([]*model.Fish, error) {
	var fish []*model.Fish
	err := r.db.WithContext(ctx).Where("owner_id = ?", ownerID).Order("id ASC").Find(&fish).Error
	return fish, err
}

// FishByIDs returns the given fish keyed by id.
func (r *Repository) FishByIDs(ctx context.Context, ids []uint) (map[uint]*model.Fish, error) {
	result := make(map[uint]*model.Fish, len(ids))
	if len(ids) == 0 {
		return result, nil
	}
	var fish []*model.Fish
	if err := r.db.WithContext(ctx).Where("id IN ?", ids).Find(&fish).Error; err != nil {
		return nil, err
	}
	for _, f := range fish {
		result[f.ID] = f
	}
	return result, nil
}

// FishByID returns one fish regardless of owner.
func (r *Repository) FishByID(ctx context.Context, id uint) (*model.Fish, error) {
	var fish model.Fish
	if err := r.db.WithContext(ctx).First(&fish, id).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &fish, nil
}

// FishWithoutGenes returns a keeper's fish that the first version of the game
// created and that have not been upgraded yet.
func (r *Repository) FishWithoutGenes(ctx context.Context, ownerID uint) ([]*model.Fish, error) {
	var fish []*model.Fish
	err := r.db.WithContext(ctx).Where("owner_id = ? AND genes = ?", ownerID, "").Order("id ASC").Find(&fish).Error
	return fish, err
}

func (r *Repository) CreateEgg(ctx context.Context, egg *model.Egg) error {
	return r.db.WithContext(ctx).Create(egg).Error
}

func (r *Repository) SaveEgg(ctx context.Context, egg *model.Egg) error {
	return r.db.WithContext(ctx).Save(egg).Error
}

// PendingEggs returns the eggs still in a keeper's hatchery, soonest first.
func (r *Repository) PendingEggs(ctx context.Context, playerID uint) ([]*model.Egg, error) {
	var eggs []*model.Egg
	err := r.db.WithContext(ctx).
		Where("player_id = ? AND hatched_at IS NULL", playerID).
		Order("hatch_at ASC, id ASC").
		Find(&eggs).Error
	return eggs, err
}
