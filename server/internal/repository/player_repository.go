package repository

import (
	"context"
	"errors"
	"sort"
	"time"

	"server/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *Repository) CreatePlayer(ctx context.Context, player *model.Player) error {
	return r.db.WithContext(ctx).Create(player).Error
}

func (r *Repository) SavePlayer(ctx context.Context, player *model.Player) error {
	return r.db.WithContext(ctx).Save(player).Error
}

// PlayerByID returns apperror.ErrNotFound for an unknown or deleted keeper.
func (r *Repository) PlayerByID(ctx context.Context, id uint) (*model.Player, error) {
	var player model.Player
	if err := r.db.WithContext(ctx).First(&player, id).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &player, nil
}

// PlayerByWallet looks a keeper up by its stored wallet address.
func (r *Repository) PlayerByWallet(ctx context.Context, walletAddress string) (*model.Player, error) {
	var player model.Player
	if err := r.db.WithContext(ctx).Where("wallet_address = ?", walletAddress).First(&player).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &player, nil
}

// LockPlayers locks the given keeper rows for the rest of the transaction and
// returns the ones that exist, keyed by id. Rows are always locked in
// ascending id order, so two transactions that need the same keepers can
// never deadlock.
func (r *Repository) LockPlayers(ctx context.Context, ids ...uint) (map[uint]*model.Player, error) {
	unique := make(map[uint]struct{}, len(ids))
	ordered := make([]uint, 0, len(ids))
	for _, id := range ids {
		if _, seen := unique[id]; !seen {
			unique[id] = struct{}{}
			ordered = append(ordered, id)
		}
	}
	sort.Slice(ordered, func(i, j int) bool { return ordered[i] < ordered[j] })

	players := make(map[uint]*model.Player, len(ordered))
	for _, id := range ordered {
		var player model.Player
		err := r.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).First(&player, id).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		players[id] = &player
	}
	return players, nil
}

// PlayersBelowWorldVersion lists keepers whose world was created by an older
// version of the game.
func (r *Repository) PlayersBelowWorldVersion(ctx context.Context, version int) ([]uint, error) {
	var ids []uint
	err := r.db.WithContext(ctx).Model(&model.Player{}).
		Where("world_version < ?", version).
		Order("id ASC").
		Pluck("id", &ids).Error
	return ids, err
}

// Stats returns the keeper's lifetime counters, creating the row on first use.
func (r *Repository) Stats(ctx context.Context, playerID uint) (*model.PlayerStats, error) {
	stats := model.PlayerStats{PlayerID: playerID}
	if err := r.db.WithContext(ctx).Where("player_id = ?", playerID).FirstOrCreate(&stats).Error; err != nil {
		return nil, err
	}
	return &stats, nil
}

func (r *Repository) SaveStats(ctx context.Context, stats *model.PlayerStats) error {
	return r.db.WithContext(ctx).Save(stats).Error
}

func (r *Repository) Achievements(ctx context.Context, playerID uint) ([]*model.PlayerAchievement, error) {
	var unlocked []*model.PlayerAchievement
	err := r.db.WithContext(ctx).Where("player_id = ?", playerID).Order("id ASC").Find(&unlocked).Error
	return unlocked, err
}

func (r *Repository) CreateAchievement(ctx context.Context, achievement *model.PlayerAchievement) error {
	return r.db.WithContext(ctx).Create(achievement).Error
}

// DailyTasksOn returns the keeper's tasks of one UTC day.
func (r *Repository) DailyTasksOn(ctx context.Context, playerID uint, day time.Time) ([]*model.DailyTask, error) {
	var tasks []*model.DailyTask
	err := r.db.WithContext(ctx).
		Where("player_id = ? AND task_date = ?", playerID, day).
		Order("id ASC").
		Find(&tasks).Error
	return tasks, err
}

// ClaimableTasks returns every finished task the keeper has not collected,
// from any day.
func (r *Repository) ClaimableTasks(ctx context.Context, playerID uint) ([]*model.DailyTask, error) {
	var tasks []*model.DailyTask
	err := r.db.WithContext(ctx).
		Where("player_id = ? AND completed = ? AND claimed = ?", playerID, true, false).
		Order("id ASC").
		Find(&tasks).Error
	return tasks, err
}

func (r *Repository) CreateDailyTask(ctx context.Context, task *model.DailyTask) error {
	return r.db.WithContext(ctx).Create(task).Error
}

func (r *Repository) SaveDailyTask(ctx context.Context, task *model.DailyTask) error {
	return r.db.WithContext(ctx).Save(task).Error
}

// PlayersByIDs returns the given keepers keyed by id.
func (r *Repository) PlayersByIDs(ctx context.Context, ids []uint) (map[uint]*model.Player, error) {
	result := make(map[uint]*model.Player, len(ids))
	if len(ids) == 0 {
		return result, nil
	}
	var players []*model.Player
	if err := r.db.WithContext(ctx).Where("id IN ?", ids).Find(&players).Error; err != nil {
		return nil, err
	}
	for _, player := range players {
		result[player.ID] = player
	}
	return result, nil
}
