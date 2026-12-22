package repository

import (
	"context"
	"time"

	"server/internal/model"

	"gorm.io/gorm/clause"
)

// JournalQuery pages through a keeper's logbook, newest first.
type JournalQuery struct {
	Limit    int
	BeforeID uint
	FishID   uint
	Kind     string
}

// AddJournal appends entries to the logbook.
func (r *Repository) AddJournal(ctx context.Context, entries []*model.JournalEntry) error {
	if len(entries) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).CreateInBatches(entries, 100).Error
}

func (r *Repository) Journal(ctx context.Context, playerID uint, query JournalQuery) ([]*model.JournalEntry, error) {
	db := r.db.WithContext(ctx).Where("player_id = ?", playerID)
	if query.BeforeID != 0 {
		db = db.Where("id < ?", query.BeforeID)
	}
	if query.FishID != 0 {
		db = db.Where("fish_id = ?", query.FishID)
	}
	if query.Kind != "" {
		db = db.Where("kind = ?", query.Kind)
	}
	var entries []*model.JournalEntry
	err := db.Order("id DESC").Limit(query.Limit).Find(&entries).Error
	return entries, err
}

// SaveNonce stores the sign-in challenge of a wallet, replacing any earlier one.
func (r *Repository) SaveNonce(ctx context.Context, nonce *model.AuthNonce) error {
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "wallet_address"}},
		DoUpdates: clause.AssignmentColumns([]string{"nonce", "message", "issued_at", "expires_at", "updated_at"}),
	}).Create(nonce).Error
}

// NonceByWallet returns the pending challenge of a wallet, or
// apperror.ErrNotFound.
func (r *Repository) NonceByWallet(ctx context.Context, walletAddress string) (*model.AuthNonce, error) {
	var nonce model.AuthNonce
	if err := r.db.WithContext(ctx).Where("wallet_address = ?", walletAddress).First(&nonce).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &nonce, nil
}

// BurnNonce deletes a challenge so it can never be used again. It reports
// whether this call was the one that deleted it.
func (r *Repository) BurnNonce(ctx context.Context, walletAddress, nonce string) (bool, error) {
	result := r.db.WithContext(ctx).
		Where("wallet_address = ? AND nonce = ?", walletAddress, nonce).
		Delete(&model.AuthNonce{})
	return result.RowsAffected == 1, result.Error
}

// DeleteExpiredNonces removes challenges nobody answered in time.
func (r *Repository) DeleteExpiredNonces(ctx context.Context, now time.Time) error {
	return r.db.WithContext(ctx).Where("expires_at < ?", now).Delete(&model.AuthNonce{}).Error
}
