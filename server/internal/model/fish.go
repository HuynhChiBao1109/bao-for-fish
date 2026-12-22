package model

import "time"

// Fish is one fish. The table keeps its original name `fish_nfts`.
//
// Three columns survive from the first version with a new meaning, because
// they are NOT NULL in existing databases:
//   - token_id (unique) was a fake token id such as "2-0183". It is now an
//     opaque serial that only has to be unique. It is never an ERC-721 token
//     id: the real one lives in chain_token_id.
//   - species was the display name; it still is, kept in sync with species_code.
//   - color / accent were the stored colours; they now cache the primary and
//     accent colour derived from the genes.
type Fish struct {
	ID         uint   `gorm:"primaryKey"`
	AquariumID uint   `gorm:"index;not null"`
	OwnerID    uint   `gorm:"index;not null"`
	Serial     string `gorm:"column:token_id;size:80;uniqueIndex;not null"`

	Name        string `gorm:"size:80;not null"`
	SpeciesName string `gorm:"column:species;size:100;not null"`
	SpeciesCode string `gorm:"size:40;not null;default:''"`
	Rarity      string `gorm:"size:32;not null"`
	Sex         string `gorm:"size:8;not null;default:''"`
	// Genes is 0x + 64 hex. Empty only on rows the startup upgrade has not
	// reached yet.
	Genes  string `gorm:"size:66;not null;default:''"`
	Color  string `gorm:"size:16;not null"`
	Accent string `gorm:"size:16;not null"`

	Stage      string    `gorm:"size:12;not null;default:adult"`
	Growth     float64   `gorm:"not null;default:0"`
	BornAt     time.Time `gorm:"index"`
	Generation int       `gorm:"not null;default:0"`
	MotherID   *uint
	FatherID   *uint

	Level int `gorm:"not null;default:1"`
	XP    int `gorm:"not null;default:0"`

	// Fullness, Happiness and Health are 0–100 and decay with fractions, so
	// they are stored as decimals. Happiness uses a new column because the
	// original `happiness` column is an integer.
	Fullness  float64 `gorm:"not null;default:70"`
	Happiness float64 `gorm:"column:mood;not null;default:80"`
	Health    float64 `gorm:"not null;default:100"`
	Bond      int     `gorm:"not null;default:50"`

	Disease      string `gorm:"size:16;not null;default:''"`
	DiseaseSince *time.Time

	Location     string `gorm:"size:16;not null;default:tank;index"`
	BreedReadyAt *time.Time
	ListingID    *uint

	// Blockchain state. ChainStatus is "offchain" until a mint voucher is issued.
	ChainStatus     string `gorm:"size:16;not null;default:offchain;index"`
	ChainTokenID    string `gorm:"size:80;not null;default:''"`
	ContractAddress string `gorm:"size:64"`
	ChainID         int64  `gorm:"not null;default:0"`
	MintTxHash      string `gorm:"size:80;not null;default:''"`
	MintedAt        *time.Time
	// MintDeadline is when the latest mint voucher of a "pending" fish
	// expires. A sync may give the fish back to the pearl game only well
	// after it; nil once the fish is minted or off-chain again.
	MintDeadline *time.Time

	LastFedAt    *time.Time
	LastPlayedAt *time.Time
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

func (Fish) TableName() string { return "fish_nfts" }

// Egg is an egg in the hatchery, or the record of one that hatched.
type Egg struct {
	ID          uint   `gorm:"primaryKey"`
	PlayerID    uint   `gorm:"index;not null"`
	SpeciesCode string `gorm:"size:40;not null"`
	Rarity      string `gorm:"size:32;not null"`
	// RarityHidden is true for shop eggs: the keeper learns the rarity at hatching.
	RarityHidden  bool   `gorm:"not null"`
	Source        string `gorm:"size:16;not null"`
	MotherID      *uint
	FatherID      *uint
	Genes         string     `gorm:"size:66;not null"`
	Generation    int        `gorm:"not null"`
	LaidAt        time.Time  `gorm:"not null"`
	HatchAt       time.Time  `gorm:"not null"`
	HatchedAt     *time.Time `gorm:"index"`
	HatchedFishID *uint
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

const (
	EggFromBreeding = "breeding"
	EggFromShop     = "shop"
	EggFromGift     = "gift"
)
