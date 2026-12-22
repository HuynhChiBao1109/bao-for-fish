// Package model holds the GORM models. They describe database rows only; the
// JSON sent to clients is built from them in package dto.
package model

import (
	"strings"
	"time"

	"gorm.io/gorm"
)

// Wallet address prefixes of keepers that have no wallet. The column keeps
// its unique index from the first version of the game, so every guest stores
// a unique placeholder instead of an empty string.
const (
	GuestWalletPrefix = "guest:"
	HouseWalletPrefix = "house:"
)

// WorldVersion marks how far a keeper's world has been upgraded. Rows created
// by the first version of the game have 0 and are upgraded at startup.
const CurrentWorldVersion = 1

// Player is a keeper. Table `players` exists since the first version; new
// columns carry defaults so old rows stay valid.
type Player struct {
	ID            uint   `gorm:"primaryKey"`
	WalletAddress string `gorm:"size:64;uniqueIndex;not null"`
	DisplayName   string `gorm:"size:80;not null"`
	Pearls        int    `gorm:"not null;default:128"`
	Level         int    `gorm:"not null;default:1"`
	XP            int    `gorm:"not null;default:0"`

	IsGuest bool `gorm:"not null;default:false"`
	// IsHouse marks the system keeper that stocks the market.
	IsHouse bool `gorm:"not null;default:false"`

	StreakDays     int        `gorm:"not null;default:0"`
	BestStreakDays int        `gorm:"not null;default:0"`
	LastCareDate   *time.Time `gorm:"type:date"`

	WorldVersion int `gorm:"not null;default:0"`

	CreatedAt time.Time
	UpdatedAt time.Time
	DeletedAt gorm.DeletedAt `gorm:"index"`
}

// HasWallet reports whether the keeper signed in with a real wallet.
func (p *Player) HasWallet() bool {
	return !p.IsGuest && !p.IsHouse && strings.HasPrefix(p.WalletAddress, "0x")
}

// PublicWallet is the address shown to clients: "" for guests and the house.
func (p *Player) PublicWallet() string {
	if p.HasWallet() {
		return p.WalletAddress
	}
	return ""
}

// PlayerStats are the lifetime counters of one keeper.
type PlayerStats struct {
	PlayerID        uint `gorm:"primaryKey;autoIncrement:false"`
	Feedings        int  `gorm:"not null;default:0"`
	Plays           int  `gorm:"not null;default:0"`
	WaterChanges    int  `gorm:"not null;default:0"`
	FilterCleanings int  `gorm:"not null;default:0"`
	WaterTests      int  `gorm:"not null;default:0"`
	PristineTests   int  `gorm:"not null;default:0"`
	Treatments      int  `gorm:"not null;default:0"`
	EggsHatched     int  `gorm:"not null;default:0"`
	FishBred        int  `gorm:"not null;default:0"`
	FishSold        int  `gorm:"not null;default:0"`
	FishBought      int  `gorm:"not null;default:0"`
	FishMinted      int  `gorm:"not null;default:0"`
	PearlsEarned    int  `gorm:"not null;default:0"`
	PearlsSpent     int  `gorm:"not null;default:0"`
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

// PlayerAchievement records an unlocked achievement.
type PlayerAchievement struct {
	ID         uint      `gorm:"primaryKey"`
	PlayerID   uint      `gorm:"uniqueIndex:idx_player_achievement;not null"`
	Code       string    `gorm:"size:40;uniqueIndex:idx_player_achievement;not null"`
	UnlockedAt time.Time `gorm:"not null"`
	CreatedAt  time.Time
}

// DailyTask is one task of one keeper on one UTC day. Table `daily_tasks`
// exists since the first version.
type DailyTask struct {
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

// AuthNonce is the pending sign-in challenge of one wallet. A new challenge
// replaces the previous one; a successful sign-in deletes it.
type AuthNonce struct {
	WalletAddress string    `gorm:"primaryKey;size:64"`
	Nonce         string    `gorm:"size:64;not null"`
	Message       string    `gorm:"size:1000;not null"`
	IssuedAt      time.Time `gorm:"not null"`
	ExpiresAt     time.Time `gorm:"not null"`
	CreatedAt     time.Time
	UpdatedAt     time.Time
}
