// Package gamestate converts database rows into simulation state and back,
// and answers the derived questions (size, bioload, water score) that both
// the services and the response mapping ask.
package gamestate

import (
	"time"

	"server/internal/game"
	"server/internal/model"
	"server/internal/sim"
)

// GenesOf parses the stored genes of a fish. Rows that have none yet get
// stable genes derived from their serial, so they still render.
func GenesOf(fish *model.Fish) game.Genes {
	if genes, ok := game.ParseGenes(fish.Genes); ok {
		return genes
	}
	return game.GenesFromSeed(fish.Serial)
}

// FishState is the simulation's view of a fish row.
func FishState(fish *model.Fish) sim.Fish {
	species := game.MustSpecies(fish.SpeciesCode)
	state := sim.Fish{
		ID:          fish.ID,
		Location:    fish.Location,
		Stage:       fish.Stage,
		Growth:      fish.Growth,
		Fullness:    fish.Fullness,
		Happiness:   fish.Happiness,
		Health:      fish.Health,
		Disease:     fish.Disease,
		XP:          fish.XP,
		Level:       fish.Level,
		AdultSizeCM: species.AdultSizeCM,
		SizeFactor:  GenesOf(fish).SizeFactor(),
		TempMin:     species.TempMin,
		TempMax:     species.TempMax,
	}
	if fish.DiseaseSince != nil {
		state.DiseaseSince = *fish.DiseaseSince
	}
	return state
}

// ApplyFish writes the simulated values back onto the row.
func ApplyFish(fish *model.Fish, state sim.Fish) {
	fish.Stage = state.Stage
	fish.Growth = state.Growth
	fish.Fullness = state.Fullness
	fish.Happiness = state.Happiness
	fish.Health = state.Health
	fish.XP = state.XP
	fish.Level = state.Level
	if state.Disease != fish.Disease {
		fish.Disease = state.Disease
		fish.DiseaseSince = nil
		if state.Disease != "" && !state.DiseaseSince.IsZero() {
			since := state.DiseaseSince
			fish.DiseaseSince = &since
		}
	}
}

// SizeCM is the current length of a fish.
func SizeCM(fish *model.Fish) float64 {
	return FishState(fish).SizeCM()
}

// Water reads the chemistry columns of a tank.
func Water(tank *model.Tank) sim.Water {
	return sim.Water{
		Temperature: tank.Temperature,
		PH:          tank.PH,
		Ammonia:     tank.Ammonia,
		Nitrite:     tank.Nitrite,
		Nitrate:     tank.Nitrate,
		Oxygen:      tank.Oxygen,
		Clarity:     tank.Clarity,
	}
}

// SetWater writes chemistry back onto the tank row.
func SetWater(tank *model.Tank, water sim.Water) {
	tank.Temperature = water.Temperature
	tank.PH = water.PH
	tank.Ammonia = water.Ammonia
	tank.Nitrite = water.Nitrite
	tank.Nitrate = water.Nitrate
	tank.Oxygen = water.Oxygen
	tank.Clarity = water.Clarity
}

// WaterScore is the 0–100 score of the tank's water.
func WaterScore(tank *model.Tank) float64 {
	return sim.Score(Water(tank))
}

// TankState is the simulation's view of a tank row.
func TankState(tank *model.Tank) sim.Tank {
	state := sim.Tank{
		VolumeLitres:      float64(game.TierByCode(tank.Tier).VolumeLitres),
		FilterLevel:       tank.FilterLevel,
		FilterCondition:   tank.FilterCondition,
		HeaterLevel:       tank.HeaterLevel,
		TargetTemperature: tank.TargetTemperature,
		AirPumpLevel:      tank.AirPumpLevel,
		LightOn:           tank.LightOn,
		PlantLevel:        game.PlantLevel(tank.PlantTheme),
		ToyBonus:          game.ToyBonus(tank.ToyTheme),
		Water:             Water(tank),
	}
	if tank.LastAutoReadingAt != nil {
		state.LastAutoReadingAt = *tank.LastAutoReadingAt
	}
	return state
}

// ApplyTank writes the simulated values back onto the row.
func ApplyTank(tank *model.Tank, state sim.Tank) {
	SetWater(tank, state.Water)
	tank.FilterCondition = state.FilterCondition
	if !state.LastAutoReadingAt.IsZero() {
		at := state.LastAutoReadingAt
		tank.LastAutoReadingAt = &at
	}
}

// Population counts the fish swimming in the display tank.
func Population(fish []*model.Fish) int {
	return CountAt(fish, sim.LocationTank)
}

// CountAt counts the fish at one location.
func CountAt(fish []*model.Fish, location string) int {
	count := 0
	for _, f := range fish {
		if f.Location == location {
			count++
		}
	}
	return count
}

// Bioload is the percentage of the tank's carrying capacity in use.
func Bioload(tank *model.Tank, fish []*model.Fish) float64 {
	total := 0.0
	for _, f := range fish {
		if f.Location == sim.LocationTank {
			total += SizeCM(f)
		}
	}
	return sim.Bioload(total, float64(game.TierByCode(tank.Tier).VolumeLitres), tank.FilterLevel)
}

// Reading turns water into a log row.
func Reading(tankID uint, water sim.Water, source string, at time.Time) *model.WaterReading {
	return &model.WaterReading{
		TankID:      tankID,
		Temperature: water.Temperature,
		PH:          water.PH,
		Ammonia:     water.Ammonia,
		Nitrite:     water.Nitrite,
		Nitrate:     water.Nitrate,
		Oxygen:      water.Oxygen,
		Clarity:     water.Clarity,
		Score:       sim.Score(water),
		Source:      source,
		RecordedAt:  at,
	}
}
