package model

import (
	"time"

	"gorm.io/gorm"
)

type Player struct {
	ID            uint           `gorm:"primaryKey" json:"id"`
	WalletAddress string         `gorm:"size:64;uniqueIndex;not null" json:"wallet_address"`
	DisplayName   string         `gorm:"size:80;not null" json:"display_name"`
	Pearls        int            `gorm:"not null;default:128" json:"pearls"`
	Level         int            `gorm:"not null;default:1" json:"level"`
	XP            int            `gorm:"not null;default:0" json:"xp"`
	CreatedAt     time.Time      `json:"created_at"`
	UpdatedAt     time.Time      `json:"updated_at"`
	DeletedAt     gorm.DeletedAt `gorm:"index" json:"-"`
}

type Aquarium struct {
	ID             uint                 `gorm:"primaryKey" json:"id"`
	PlayerID       uint                 `gorm:"uniqueIndex;not null" json:"player_id"`
	Name           string               `gorm:"size:100;not null" json:"name"`
	WaterQuality   int                  `gorm:"not null;default:92" json:"water_quality"`
	Temperature    float64              `gorm:"not null;default:26" json:"temperature"`
	LightTheme     string               `gorm:"size:32;not null;default:aqua" json:"light_theme"`
	PlantTheme     string               `gorm:"size:32;not null;default:kelp" json:"plant_theme"`
	ToyTheme       string               `gorm:"size:32;not null;default:hoop" json:"toy_theme"`
	BubblesEnabled bool                 `gorm:"not null;default:true" json:"bubbles_enabled"`
	Fish           []FishNFT            `gorm:"foreignKey:AquariumID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"fish"`
	Decorations    []AquariumDecoration `gorm:"foreignKey:AquariumID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"decorations"`
	CreatedAt      time.Time            `json:"created_at"`
	UpdatedAt      time.Time            `json:"updated_at"`
}

type FishNFT struct {
	ID              uint       `gorm:"primaryKey" json:"id"`
	AquariumID      uint       `gorm:"index;not null" json:"aquarium_id"`
	OwnerID         uint       `gorm:"index;not null" json:"owner_id"`
	TokenID         string     `gorm:"size:80;uniqueIndex;not null" json:"token_id"`
	ContractAddress string     `gorm:"size:64" json:"contract_address"`
	ChainID         int64      `gorm:"not null;default:137" json:"chain_id"`
	Name            string     `gorm:"size:80;not null" json:"name"`
	Species         string     `gorm:"size:100;not null" json:"species"`
	Rarity          string     `gorm:"size:32;not null" json:"rarity"`
	Color           string     `gorm:"size:16;not null" json:"color"`
	Accent          string     `gorm:"size:16;not null" json:"accent"`
	Level           int        `gorm:"not null;default:1" json:"level"`
	XP              int        `gorm:"not null;default:0" json:"xp"`
	Hunger          int        `gorm:"not null;default:70" json:"hunger"`
	Cleanliness     int        `gorm:"not null;default:90" json:"cleanliness"`
	Happiness       int        `gorm:"not null;default:80" json:"happiness"`
	Bond            int        `gorm:"not null;default:50" json:"bond"`
	InTank          bool       `gorm:"not null;default:true" json:"in_tank"`
	MetadataURI     string     `gorm:"size:512" json:"metadata_uri,omitempty"`
	ImageURL        string     `gorm:"size:512" json:"image_url,omitempty"`
	LastFedAt       *time.Time `json:"last_fed_at,omitempty"`
	LastPlayedAt    *time.Time `json:"last_played_at,omitempty"`
	LastCleanedAt   *time.Time `json:"last_cleaned_at,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

type Decoration struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Code      string    `gorm:"size:50;uniqueIndex;not null" json:"code"`
	Name      string    `gorm:"size:100;not null" json:"name"`
	Category  string    `gorm:"size:32;index;not null" json:"category"`
	Rarity    string    `gorm:"size:32;not null" json:"rarity"`
	Icon      string    `gorm:"size:16" json:"icon"`
	PearlCost int       `gorm:"not null;default:0" json:"pearl_cost"`
	BonusType string    `gorm:"size:32" json:"bonus_type,omitempty"`
	Bonus     int       `gorm:"not null;default:0" json:"bonus"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type PlayerDecoration struct {
	ID           uint       `gorm:"primaryKey" json:"id"`
	PlayerID     uint       `gorm:"uniqueIndex:idx_player_decoration;not null" json:"player_id"`
	DecorationID uint       `gorm:"uniqueIndex:idx_player_decoration;not null" json:"decoration_id"`
	Decoration   Decoration `gorm:"constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"decoration"`
	Quantity     int        `gorm:"not null;default:1" json:"quantity"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

type AquariumDecoration struct {
	ID           uint       `gorm:"primaryKey" json:"id"`
	AquariumID   uint       `gorm:"index;not null" json:"aquarium_id"`
	DecorationID uint       `gorm:"index;not null" json:"decoration_id"`
	Decoration   Decoration `gorm:"constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"decoration"`
	Slot         string     `gorm:"size:40;not null" json:"slot"`
	PositionX    float64    `gorm:"not null;default:50" json:"position_x"`
	PositionY    float64    `gorm:"not null;default:50" json:"position_y"`
	Scale        float64    `gorm:"not null;default:1" json:"scale"`
	Active       bool       `gorm:"not null;default:true" json:"active"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

type CareLog struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	PlayerID  uint      `gorm:"index;not null" json:"player_id"`
	FishNFTID uint      `gorm:"index;not null" json:"fish_nft_id"`
	Action    string    `gorm:"size:24;index;not null" json:"action"`
	StatGain  int       `gorm:"not null" json:"stat_gain"`
	XPGain    int       `gorm:"not null" json:"xp_gain"`
	CreatedAt time.Time `gorm:"index" json:"created_at"`
}

type DailyTask struct {
	ID           uint      `gorm:"primaryKey" json:"id"`
	PlayerID     uint      `gorm:"uniqueIndex:idx_daily_task;not null" json:"player_id"`
	TaskDate     time.Time `gorm:"type:date;uniqueIndex:idx_daily_task;not null" json:"task_date"`
	Code         string    `gorm:"size:40;uniqueIndex:idx_daily_task;not null" json:"code"`
	Title        string    `gorm:"size:120;not null" json:"title"`
	Target       int       `gorm:"not null" json:"target"`
	Progress     int       `gorm:"not null;default:0" json:"progress"`
	RewardPearls int       `gorm:"not null;default:0" json:"reward_pearls"`
	Completed    bool      `gorm:"not null;default:false" json:"completed"`
	Claimed      bool      `gorm:"not null;default:false" json:"claimed"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type GameSnapshot struct {
	Player    Player             `json:"player"`
	Aquarium  Aquarium           `json:"aquarium"`
	Inventory []PlayerDecoration `json:"inventory"`
	Tasks     []DailyTask        `json:"daily_tasks"`
}

type CatalogItem struct {
	Decoration Decoration `json:"decoration"`
	Owned      bool       `json:"owned"`
	Quantity   int        `json:"quantity"`
}
