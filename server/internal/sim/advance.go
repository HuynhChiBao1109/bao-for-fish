package sim

import (
	"math"
	"time"
)

// Advance simulates the world from `from` to `to` and returns the new state.
// The input state is not modified. At most MaxCatchUp is simulated: when more
// time has passed, only the last MaxCatchUp before `to` is played.
func Advance(state State, from, to time.Time, rnd Source) Result {
	result := Result{State: state.clone(), From: from}
	if !to.After(from) {
		return result
	}
	if to.Sub(from) > MaxCatchUp {
		from = to.Add(-MaxCatchUp)
		result.From = from
		result.Capped = true
	}
	if rnd == nil {
		rnd = FixedSource(1)
	}

	world := &result.State
	lastReading := world.Tank.LastAutoReadingAt
	if lastReading.IsZero() || lastReading.After(from) {
		lastReading = from
	}

	bucketSeconds := int64(DiseaseBucket / time.Second)
	for now := from; now.Before(to); {
		// A step ends at the step size, at the next 6-hour boundary or at
		// `to`, whichever comes first, so disease rolls see the exact state
		// at the boundary no matter how the elapsed time is chopped up.
		next := now.Add(StepSize)
		boundary := time.Unix((now.Unix()/bucketSeconds+1)*bucketSeconds, 0).UTC()
		if boundary.Before(next) {
			next = boundary
		}
		if next.After(to) {
			next = to
		}
		dt := next.Sub(now).Hours()

		stepWater(&world.Tank, world.Density(), dt)
		score := Score(world.Tank.Water)
		for i := range world.Fish {
			stepFish(&world.Fish[i], dt, score, world.Tank.ToyBonus, next, &result.Events)
		}
		now = next

		if now.Equal(boundary) {
			rollDiseases(world, now.Unix()/bucketSeconds, now, rnd, &result.Events)
		}
		if now.Sub(lastReading) >= AutoReadingEvery {
			lastReading = now
			result.Readings = append(result.Readings, Reading{At: now, Water: world.Tank.Water, Score: Score(world.Tank.Water)})
		}
	}
	// Always remember the reference point, so short ticks still add up to
	// one reading every AutoReadingEvery.
	world.Tank.LastAutoReadingAt = lastReading
	return result
}

// stepWater advances the water chemistry by dt hours for a given stocking
// density (cm of fish per litre).
func stepWater(tank *Tank, density, dt float64) {
	water := &tank.Water
	efficiency := FilterEfficiency(tank.FilterCondition)
	capacity := FilterCapacity(tank.FilterLevel) * efficiency

	// Nitrogen cycle: fish waste becomes ammonia, the filter bacteria turn it
	// into nitrite and then nitrate. Conversion follows a saturation curve,
	// so a filter that is too small or clogged lets ammonia build up.
	water.Ammonia += AmmoniaPerDensity * density * dt
	converted := math.Min(water.Ammonia, capacity*dt*water.Ammonia/(water.Ammonia+HalfSaturation))
	water.Ammonia -= converted
	water.Nitrite += converted
	converted = math.Min(water.Nitrite, capacity*NitriteBoost*dt*water.Nitrite/(water.Nitrite+HalfSaturation))
	water.Nitrite -= converted
	water.Nitrate += converted * NitratePerNitrite

	// Nitrate only leaves through water changes; plants take up a little
	// while the light is on.
	if tank.LightOn {
		water.Nitrate = math.Max(0, water.Nitrate-PlantNitrateUptake(tank.PlantLevel)*dt)
	}

	clarityLoss := ClarityBaseLoss + ClarityDensityLoss*density + ClarityFilterLoss*(1-efficiency)
	if tank.LightOn {
		clarityLoss += ClarityLightLoss
	}
	water.Clarity = clamp(water.Clarity-clarityLoss*dt, 0, 100)

	tank.FilterCondition = clamp(tank.FilterCondition-FilterWearPerHour*dt, 0, 100)

	water.Temperature = approach(water.Temperature, SettleTemperature(*tank), TemperatureRate*dt)

	water.Oxygen += (SettleOxygen(*tank, density) - water.Oxygen) * (1 - math.Exp(-OxygenRate*dt))

	phTarget := clamp(PHBase-PHPerNitrate*water.Nitrate, PHFloor, PHBase)
	water.PH += (phTarget - water.PH) * (1 - math.Exp(-PHRate*dt))

	water.Ammonia = clamp(water.Ammonia, 0, 2*RangeFor("ammonia").ScaleMax)
	water.Nitrite = clamp(water.Nitrite, 0, 2*RangeFor("nitrite").ScaleMax)
	water.Nitrate = clamp(water.Nitrate, 0, 2*RangeFor("nitrate").ScaleMax)
}

// SettleTemperature is the temperature the water is heading for: the heater
// target, limited to what the heater can hold, or room temperature without a
// heater. A heater can only warm the water, never cool it.
func SettleTemperature(tank Tank) float64 {
	if tank.HeaterLevel <= 0 {
		return AmbientTemperature
	}
	return clamp(tank.TargetTemperature, AmbientTemperature, HeaterMaxTemperature(tank.HeaterLevel))
}

// SettleOxygen is the oxygen level the water is heading for at a stocking
// density (cm of fish per litre).
func SettleOxygen(tank Tank, density float64) float64 {
	target := OxygenBase + OxygenPerPump*float64(tank.AirPumpLevel) - OxygenPerDensity*density
	if tank.LightOn {
		target += PlantOxygen(tank.PlantLevel)
	}
	return clamp(target, RangeFor("oxygen").ScaleMin, 100)
}

// approach moves value toward target by at most step.
func approach(value, target, step float64) float64 {
	switch {
	case value < target:
		return math.Min(target, value+step)
	case value > target:
		return math.Max(target, value-step)
	default:
		return value
	}
}
