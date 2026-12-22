package model

import "time"

// Item mirrors the supplies catalog defined in package game. The table is
// rewritten from the code at every startup; it exists so the database is
// self-describing and reports can join against it.
type Item struct {
	ID                uint   `gorm:"primaryKey"`
	Code              string `gorm:"size:50;uniqueIndex;not null"`
	Name              string `gorm:"size:100;not null"`
	Category          string `gorm:"size:32;index;not null"`
	Rarity            string `gorm:"size:32;not null"`
	Description       string `gorm:"size:400;not null"`
	PearlCost         int    `gorm:"not null"`
	PackSize          int    `gorm:"not null"`
	Consumable        bool   `gorm:"not null"`
	Nutrition         int    `gorm:"not null"`
	HappinessBonus    int    `gorm:"not null"`
	HealthBonus       int    `gorm:"not null"`
	Cures             string `gorm:"size:16;not null"`
	EquipmentKind     string `gorm:"size:16;not null"`
	EquipmentLevel    int    `gorm:"not null"`
	TankTier          string `gorm:"size:16;not null"`
	IncubationMinutes int    `gorm:"not null"`
	SortOrder         int    `gorm:"not null"`
	CreatedAt         time.Time
	UpdatedAt         time.Time
}

// InventoryItem is how many units of an item a keeper holds. Food and
// medicine stack; decor is owned once. Equipment is not stored here: the
// tank's levels are the truth.
type InventoryItem struct {
	ID        uint   `gorm:"primaryKey"`
	PlayerID  uint   `gorm:"uniqueIndex:idx_inventory_item;not null"`
	ItemCode  string `gorm:"size:50;uniqueIndex:idx_inventory_item;not null"`
	Quantity  int    `gorm:"not null"`
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Listing is a fish offered on the pearl market.
type Listing struct {
	ID          uint `gorm:"primaryKey"`
	FishID      uint `gorm:"index;not null"`
	SellerID    uint `gorm:"index;not null"`
	BuyerID     *uint
	PricePearls int    `gorm:"not null"`
	Status      string `gorm:"size:12;index;not null"`
	CreatedAt   time.Time
	UpdatedAt   time.Time
	ClosedAt    *time.Time
}

func (Listing) TableName() string { return "market_listings" }

const (
	ListingOpen      = "open"
	ListingSold      = "sold"
	ListingCancelled = "cancelled"
)

// JournalEntry is one line of a keeper's logbook.
type JournalEntry struct {
	ID          uint      `gorm:"primaryKey"`
	PlayerID    uint      `gorm:"index:idx_journal_player,priority:1;not null"`
	Kind        string    `gorm:"size:24;index;not null"`
	Summary     string    `gorm:"size:400;not null"`
	FishID      *uint     `gorm:"index"`
	FishName    string    `gorm:"size:80;not null"`
	PearlsDelta int       `gorm:"not null"`
	XPDelta     int       `gorm:"not null"`
	CreatedAt   time.Time `gorm:"index:idx_journal_player,priority:2"`
}
