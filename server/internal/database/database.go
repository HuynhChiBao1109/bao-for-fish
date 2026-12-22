package database

import (
	"fmt"
	"log/slog"
	"time"

	"server/config"
	"server/internal/clock"
	"server/internal/model"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Open connects to PostgreSQL. Row timestamps are taken from clk so the
// database and the game agree on what "now" is.
func Open(cfg config.Config, clk clock.Clock) (*gorm.DB, error) {
	logLevel := logger.Warn
	if cfg.Server.Env == "development" {
		logLevel = logger.Info
	}

	db, err := gorm.Open(postgres.Open(cfg.Postgres.DSN()), &gorm.Config{
		Logger:  logger.Default.LogMode(logLevel),
		NowFunc: clk.Now,
	})
	if err != nil {
		return nil, fmt.Errorf("open postgres: %w", err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql database: %w", err)
	}

	sqlDB.SetMaxOpenConns(20)
	sqlDB.SetMaxIdleConns(5)
	sqlDB.SetConnMaxLifetime(30 * time.Minute)

	if err := sqlDB.Ping(); err != nil {
		return nil, fmt.Errorf("ping postgres: %w", err)
	}

	slog.Info("connected to postgres")
	return db, nil
}

// Migrate creates missing tables and adds missing columns. It never drops or
// renames anything: the tables of the first version (players, aquaria,
// fish_nfts, daily_tasks) are extended with defaulted columns, and the old
// decoration and care-log tables are left in place untouched.
//
// Rows written by the first version still need their new columns filled in;
// service.UpgradeLegacyWorlds does that right after this.
func Migrate(db *gorm.DB) error {
	return db.AutoMigrate(
		&model.Player{},
		&model.PlayerStats{},
		&model.PlayerAchievement{},
		&model.DailyTask{},
		&model.AuthNonce{},
		&model.Tank{},
		&model.WaterReading{},
		&model.Fish{},
		&model.Egg{},
		&model.Item{},
		&model.InventoryItem{},
		&model.Listing{},
		&model.JournalEntry{},
	)
}
