// Package repository is the only place that talks to the database. It uses
// GORM for everything: no raw SQL. Game rules live in package service; the
// methods here load, lock and store rows.
package repository

import (
	"context"
	"errors"

	"server/internal/apperror"

	"gorm.io/gorm"
)

// Repository reads and writes game rows. A Repository created by Transaction
// is bound to that transaction.
type Repository struct {
	db *gorm.DB
}

func New(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// Transaction runs fn inside one database transaction. Returning an error
// rolls everything back.
func (r *Repository) Transaction(ctx context.Context, fn func(tx *Repository) error) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(&Repository{db: tx})
	})
}

// Ping checks that the database answers.
func (r *Repository) Ping(ctx context.Context) error {
	sqlDB, err := r.db.DB()
	if err != nil {
		return err
	}
	return sqlDB.PingContext(ctx)
}

func mapNotFound(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return apperror.ErrNotFound
	}
	return err
}
