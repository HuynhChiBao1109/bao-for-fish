// Package sim is the pure aquarium simulation. It takes a state, a time span
// and a deterministic random source, and returns the new state plus the events
// that happened. It never touches the database, the clock or global state.
package sim

import "time"

// Vocabulary shared with the API contract.
const (
	LocationTank       = "tank"
	LocationQuarantine = "quarantine"
	LocationMarket     = "market"

	StageFry      = "fry"
	StageJuvenile = "juvenile"
	StageAdult    = "adult"

	DiseaseIch    = "ich"
	DiseaseFinRot = "fin_rot"
	DiseaseBloat  = "bloat"

	ConditionCritical = "critical"
	ConditionSick     = "sick"
	ConditionStressed = "stressed"
	ConditionHungry   = "hungry"
	ConditionHealthy  = "healthy"
	ConditionThriving = "thriving"

	StatusPristine = "pristine"
	StatusGood     = "good"
	StatusFair     = "fair"
	StatusPoor     = "poor"
	StatusToxic    = "toxic"
)

// Time rules.
const (
	// MaxCatchUp caps how much time one tick may simulate, so a keeper who
	// comes back after a long break finds a tank that needs work, not a disaster.
	MaxCatchUp = 72 * time.Hour
	// StepSize is the longest slice the simulation integrates at once.
	StepSize = 15 * time.Minute
	// DiseaseBucket is how often disease onset is rolled.
	DiseaseBucket = 6 * time.Hour
	// AutoReadingEvery is the minimum simulated gap between "auto" readings.
	AutoReadingEvery = 3 * time.Hour
)

// Water rules.
const (
	AmbientTemperature  = 22.0 // °C, room temperature the tank drifts to
	TapTemperature      = 22.0 // °C of fresh water
	TapPH               = 7.2
	TapOxygen           = 95.0
	HeaterReachPerLevel = 4.0 // °C above ambient a heater level can hold
	TemperatureRate     = 0.5 // °C per hour toward the target

	// CMPerLitre is how many centimetres of fish one litre carries with a
	// level-1 filter before the tank counts as overstocked.
	CMPerLitre = 1.0

	AmmoniaPerDensity = 0.10 // ppm per hour for each cm of fish per litre
	HalfSaturation    = 0.05 // ppm at which the filter bacteria work at half speed
	NitriteBoost      = 1.1  // the second bacteria colony is slightly stronger
	NitratePerNitrite = 4.0  // ppm of nitrate left behind by 1 ppm of nitrite
	OverfeedAmmonia   = 0.15 // ppm added when leftovers rot

	FilterWearPerHour     = 0.6
	FilterFullEfficiency  = 60.0 // condition at or above which the filter works at 100%
	FilterCleanMaxAllowed = 85.0 // cleaning is refused above this condition

	ClarityBaseLoss    = 0.15 // points per hour
	ClarityDensityLoss = 0.40 // extra points per hour for each cm/L
	ClarityFilterLoss  = 0.80 // extra points per hour with a dead filter
	ClarityLightLoss   = 0.05 // algae grows while the light is on

	OxygenBase       = 88.0
	OxygenPerPump    = 7.0
	OxygenPerDensity = 16.0
	OxygenRate       = 0.5 // share of the gap closed per hour (exponential)

	PHBase       = 7.4
	PHPerNitrate = 0.012
	PHFloor      = 5.8
	PHRate       = 0.08
)

// Fish rules (per simulated hour).
const (
	FullnessLoss    = 3.5
	FullnessLossFry = 5.0
	HappinessLoss   = 1.2
	ToySoftening    = 0.05 // share of happiness loss removed per toy bonus point

	HealthRecovery        = 1.5
	HealthStarving        = 1.0
	HealthDisease         = 2.5
	HealthDiseaseIsolated = 1.0
	HealthBadWaterBase    = 0.5
	HealthBadWaterSlope   = 0.06 // extra loss per point of water score under 50

	MinHealth = 5.0 // nothing ever dies

	RecoveryFullness   = 40.0
	RecoveryWaterScore = 70.0
	StarvingFullness   = 15.0
	BadWaterScore      = 50.0

	GrowthFullness   = 40.0
	GrowthHealth     = 50.0
	FryHours         = 24.0
	JuvenileHours    = 72.0
	GrowthStageXP    = 25
	XPPerLevel       = 100
	FrySizeShare     = 0.15
	JuvenileSizeFrom = 0.40

	IchBaseChance    = 0.10
	IchChancePerDeg  = 0.15
	IchMaxChance     = 0.60
	IchSpreadChance  = 0.20
	FinRotChance     = 0.25
	FinRotClarity    = 40.0
	BloatChance      = 0.35
	OverfedFullness  = 90.0
	FeedXPFullness   = 85.0
	FinRotWasteLimit = 0.5
)

// FilterCapacity is the ppm of ammonia a clean filter converts per hour.
func FilterCapacity(level int) float64 {
	switch {
	case level >= 3:
		return 0.36
	case level == 2:
		return 0.22
	case level == 1:
		return 0.12
	default:
		return 0
	}
}

// FilterBoost is how much more fish a better filter lets a tank carry.
func FilterBoost(level int) float64 {
	switch {
	case level >= 3:
		return 1.5
	case level == 2:
		return 1.25
	default:
		return 1
	}
}

// FilterEfficiency maps filter condition (0–100) to a 0–1 working share.
func FilterEfficiency(condition float64) float64 {
	return clamp(condition/FilterFullEfficiency, 0, 1)
}

// PlantNitrateUptake is the ppm of nitrate plants remove per hour with the light on.
func PlantNitrateUptake(plantLevel int) float64 {
	switch {
	case plantLevel >= 3:
		return 0.045
	case plantLevel == 2:
		return 0.03
	case plantLevel == 1:
		return 0.02
	default:
		return 0
	}
}

// PlantOxygen is the oxygen plants add while the light is on.
func PlantOxygen(plantLevel int) float64 {
	if plantLevel <= 0 {
		return 0
	}
	return float64(plantLevel) + 1
}

// HeaterMaxTemperature is the warmest water a heater level can hold.
func HeaterMaxTemperature(level int) float64 {
	if level <= 0 {
		return AmbientTemperature
	}
	return AmbientTemperature + HeaterReachPerLevel*float64(level)
}

func clamp(value, low, high float64) float64 {
	if value < low {
		return low
	}
	if value > high {
		return high
	}
	return value
}
