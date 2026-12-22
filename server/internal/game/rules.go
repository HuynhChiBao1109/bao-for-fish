// Package game holds the static reference data of Bao for Fish: species,
// diseases, tank tiers, supplies, achievements and the gene rules. It is the
// single source of truth for anything the keeper cannot change.
package game

import "time"

// Rarities, lowest first.
const (
	RarityCommon    = "common"
	RarityRare      = "rare"
	RarityEpic      = "epic"
	RarityLegendary = "legendary"
)

var Rarities = []string{RarityCommon, RarityRare, RarityEpic, RarityLegendary}

// RarityRank orders rarities (common 0 … legendary 3; unknown values rank 0).
func RarityRank(rarity string) int {
	for i, r := range Rarities {
		if r == rarity {
			return i
		}
	}
	return 0
}

// ValidRarity reports whether a string is one of the four rarities.
func ValidRarity(rarity string) bool {
	for _, r := range Rarities {
		if r == rarity {
			return true
		}
	}
	return false
}

const (
	SexMale   = "male"
	SexFemale = "female"
)

// Chain statuses of a fish.
const (
	ChainOffchain = "offchain"
	ChainPending  = "pending"
	ChainMinted   = "minted"
)

// Economy and limits. Values exposed through GET /catalog are marked.
const (
	StartingPearls = 150

	BreedingFeePearls     = 30 // catalog
	BreedingCooldownHours = 24 // catalog
	BreedingIncubation    = 45 * time.Minute
	BreedingMinHealth     = 60
	BreedingMinFullness   = 40
	GeneMutationChance    = 0.04

	HatcheryCapacity   = 4 // catalog
	QuarantineCapacity = 2 // catalog

	MarketFeePercent = 5    // catalog
	MarketMinPrice   = 10   // catalog
	MarketMaxPrice   = 5000 // catalog
	HouseStock       = 8

	WaterChangeCooldown = 30 * time.Minute
	PlayRestTime        = 20 * time.Minute
	WaterTestXPEvery    = 6 * time.Hour
	ReadingRetention    = 30 * 24 * time.Hour
	FeedAllBelow        = 70

	NonceLifetime = 5 * time.Minute
	GuestSession  = 30 * 24 * time.Hour
)

// Care action effects.
const (
	FeedFishXP   = 5
	FeedKeeperXP = 2

	PlayHappiness = 12
	PlayBond      = 2
	PlayFishXP    = 10
	PlayKeeperXP  = 3

	TreatHealth   = 15
	TreatKeeperXP = 10

	WaterChangeKeeperXP  = 8
	BigWaterChangeStress = 3 // happiness lost by every tank fish on a 50% change
	FilterCleanKeeperXP  = 6
	WaterTestKeeperXP    = 3
	BreedKeeperXP        = 10
	HatchKeeperXP        = 15

	NewOwnerBond       = 5
	HatchlingFullness  = 60
	HatchlingHappiness = 80
)

// Keeper levels: level 1→2 needs 100 XP, every later level 50 more.
const (
	keeperFirstLevelXP = 100
	keeperLevelStepXP  = 50
)

// KeeperLevel turns a keeper's XP total into a level, the XP earned inside
// that level and the XP the level needs in total.
func KeeperLevel(xp int) (level, intoLevel, forNextLevel int) {
	if xp < 0 {
		xp = 0
	}
	level, forNextLevel = 1, keeperFirstLevelXP
	for xp >= forNextLevel {
		xp -= forNextLevel
		level++
		forNextLevel += keeperLevelStepXP
	}
	return level, xp, forNextLevel
}

// Rand is the randomness the game rules need. *math/rand/v2.Rand satisfies it.
type Rand interface {
	Float64() float64
	IntN(n int) int
	Uint64() uint64
}
