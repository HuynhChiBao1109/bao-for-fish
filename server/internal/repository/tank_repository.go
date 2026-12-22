package repository

import (
	"context"
	"time"

	"server/internal/model"
)

func (r *Repository) CreateTank(ctx context.Context, tank *model.Tank) error {
	return r.db.WithContext(ctx).Create(tank).Error
}

func (r *Repository) SaveTank(ctx context.Context, tank *model.Tank) error {
	return r.db.WithContext(ctx).Save(tank).Error
}

func (r *Repository) TankByPlayer(ctx context.Context, playerID uint) (*model.Tank, error) {
	var tank model.Tank
	if err := r.db.WithContext(ctx).Where("player_id = ?", playerID).First(&tank).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &tank, nil
}

// AddReadings appends entries to the water log.
func (r *Repository) AddReadings(ctx context.Context, readings []*model.WaterReading) error {
	if len(readings) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).CreateInBatches(readings, 100).Error
}

// ReadingsSince returns the water log from `since` on, oldest first.
func (r *Repository) ReadingsSince(ctx context.Context, tankID uint, since time.Time) ([]*model.WaterReading, error) {
	var readings []*model.WaterReading
	err := r.db.WithContext(ctx).
		Where("tank_id = ? AND recorded_at >= ?", tankID, since).
		Order("recorded_at ASC, id ASC").
		Find(&readings).Error
	return readings, err
}

// PruneReadings deletes water log entries recorded before `before`.
func (r *Repository) PruneReadings(ctx context.Context, tankID uint, before time.Time) error {
	return r.db.WithContext(ctx).
		Where("tank_id = ? AND recorded_at < ?", tankID, before).
		Delete(&model.WaterReading{}).Error
}
