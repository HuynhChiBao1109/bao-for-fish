package service

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/sim"
)

// TankSettings are the optional fields of PATCH /tank. Nil means unchanged.
type TankSettings struct {
	Name              *string
	LightTheme        *string
	PlantTheme        *string
	ToyTheme          *string
	BubblesEnabled    *bool
	LightOn           *bool
	TargetTemperature *float64
}

const (
	minTargetTemperature = 20.0
	maxTargetTemperature = 30.0
	minReadingHours      = 1
	defaultReadingHours  = 168
	maxReadingHours      = 720
)

// UpdateTank renames the tank, changes its decor, switches the light or sets
// the heater target. A target above what the fitted heater can hold is
// refused, never clamped: the keeper is told the limit instead of finding the
// water somewhere other than where they set it.
func (s *Service) UpdateTank(ctx context.Context, playerID uint, settings TankSettings) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		changed := false
		if settings.Name != nil {
			name, err := cleanName(*settings.Name, 2, 40, "A tank name")
			if err != nil {
				return err
			}
			w.Tank.Name = name
			changed = true
		}
		for _, theme := range []struct {
			value    *string
			category string
			target   *string
		}{
			{settings.LightTheme, game.CategoryLight, &w.Tank.LightTheme},
			{settings.PlantTheme, game.CategoryPlant, &w.Tank.PlantTheme},
			{settings.ToyTheme, game.CategoryToy, &w.Tank.ToyTheme},
		} {
			if theme.value == nil {
				continue
			}
			code := strings.ToLower(strings.TrimSpace(*theme.value))
			item, ok := game.ItemByCode(code)
			if !ok || item.Category != theme.category {
				return apperror.Withf(apperror.ErrValidation, "%q is not %s theme.", *theme.value, withArticle(theme.category))
			}
			if w.Quantity(item.Code) < 1 {
				return apperror.Withf(apperror.ErrItemLocked, "You do not own %s yet. Buy it in Supplies first.", item.Name)
			}
			*theme.target = item.Code
			changed = true
		}
		if settings.BubblesEnabled != nil {
			w.Tank.BubblesEnabled = *settings.BubblesEnabled
			changed = true
		}
		if settings.LightOn != nil {
			w.Tank.LightOn = *settings.LightOn
			changed = true
		}
		if settings.TargetTemperature != nil {
			target := *settings.TargetTemperature
			if math.IsNaN(target) || target < minTargetTemperature || target > maxTargetTemperature {
				return apperror.Withf(apperror.ErrValidation, "The heater target must be between %.0f and %.0f °C.", minTargetTemperature, maxTargetTemperature)
			}
			if w.Tank.HeaterLevel == 0 {
				heater, _ := game.EquipmentItem(game.EquipHeater, 1)
				return apperror.Withf(apperror.ErrItemLocked, "The tank has no heater. Buy the %s in Supplies first.", heater.Name)
			}
			target = math.Round(target*10) / 10
			if limit := sim.HeaterMaxTemperature(w.Tank.HeaterLevel); target > limit {
				fitted, _ := game.EquipmentItem(game.EquipHeater, w.Tank.HeaterLevel)
				advice := fmt.Sprintf("The %s holds at most %.0f °C. Set a target between %.0f and %.0f °C",
					fitted.Name, limit, minTargetTemperature, limit)
				if stronger, ok := game.EquipmentItem(game.EquipHeater, w.Tank.HeaterLevel+1); ok {
					advice += fmt.Sprintf(", or fit the %s from Supplies", stronger.Name)
				}
				return apperror.With(apperror.ErrValidation, advice+".")
			}
			w.Tank.TargetTemperature = target
			changed = true
		}
		if !changed {
			return apperror.With(apperror.ErrValidation, "Send at least one tank setting to change.")
		}
		w.Say("Your tank settings are saved.")
		return nil
	})
}

// ChangeWater replaces 25 or 50 percent of the water.
func (s *Service) ChangeWater(ctx context.Context, playerID uint, percent int) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		if percent != 25 && percent != 50 {
			return apperror.With(apperror.ErrValidation, "A water change replaces 25 or 50 percent of the water.")
		}
		if last := w.Tank.LastChangeAt; last != nil && w.Now.Sub(*last) < game.WaterChangeCooldown {
			wait := game.WaterChangeCooldown - w.Now.Sub(*last)
			return apperror.Withf(apperror.ErrWaterChangeTooSoon,
				"The water was changed %s ago. Let the tank settle: you can change it again in %s.",
				elapsed(w.Now.Sub(*last)), duration(wait))
		}

		before := gamestate.Water(w.Tank)
		after := sim.ChangeWater(before, float64(percent)/100)
		gamestate.SetWater(w.Tank, after)
		now := w.Now
		w.Tank.LastChangeAt = &now
		w.readings = append(w.readings, gamestate.Reading(w.Tank.ID, after, model.ReadingWaterChange, now))

		if percent == 50 {
			stressed := 0
			for _, fish := range w.Fish {
				if fish.Location == sim.LocationTank {
					fish.Happiness = math.Max(0, fish.Happiness-game.BigWaterChangeStress)
					stressed++
				}
			}
			if stressed > 0 {
				w.Warn("A big water change unsettles fish: every fish in the tank lost %d happiness.", game.BigWaterChangeStress)
			}
		}
		// Tap water is colder than a heated tank. Say so when the dip takes
		// the water under what a fish in the tank can stand.
		if settle := sim.SettleTemperature(gamestate.TankState(w.Tank)); after.Temperature < settle-0.05 {
			var chilled []*model.Fish
			for _, fish := range w.Fish {
				if fish.Location == sim.LocationTank && after.Temperature < game.MustSpecies(fish.SpeciesCode).TempMin {
					chilled = append(chilled, fish)
				}
			}
			if len(chilled) > 0 {
				seconds := math.Round((settle - after.Temperature) / sim.TemperatureRate * 3600)
				w.Warn("The fresh water cooled the tank to %.1f °C, too cold for %s. The heater needs about %s to warm it up again.",
					after.Temperature, fishNames(chilled), duration(time.Duration(seconds)*time.Second))
			}
		}

		w.GrantKeeperXP(game.WaterChangeKeeperXP)
		w.Stats.WaterChanges++
		w.ProgressTask(game.TaskMaintain, 1)
		w.MarkCare()
		w.Say("You changed %d%% of the water.", percent)
		w.Log("water_change", fmt.Sprintf("You changed %d%% of the water.", percent), nil, 0, game.WaterChangeKeeperXP)
		return nil
	})
}

// CleanFilter rinses the filter media: condition back to 100.
func (s *Service) CleanFilter(ctx context.Context, playerID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		if w.Tank.FilterCondition > sim.FilterCleanMaxAllowed {
			return apperror.Withf(apperror.ErrFilterAlreadyClean,
				"The filter is still clean (condition %d). Rinse it once it drops to %.0f or lower.",
				dto.Shown(w.Tank.FilterCondition), sim.FilterCleanMaxAllowed)
		}
		before := dto.Shown(w.Tank.FilterCondition)
		w.Tank.FilterCondition = 100
		w.GrantKeeperXP(game.FilterCleanKeeperXP)
		w.Stats.FilterCleanings++
		w.ProgressTask(game.TaskMaintain, 1)
		w.MarkCare()
		w.Say("You rinsed the filter; its condition went from %d to 100.", before)
		w.Log("filter_clean", "You rinsed the filter.", nil, 0, game.FilterCleanKeeperXP)
		return nil
	})
}

// TestWater records a reading in the water log. It pays XP, and counts
// toward the pristine-water achievement, at most once every 6 hours.
func (s *Service) TestWater(ctx context.Context, playerID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		water := gamestate.Water(w.Tank)
		score := dto.Shown(sim.Score(water))
		status := sim.Status(water)
		now := w.Now

		w.readings = append(w.readings, gamestate.Reading(w.Tank.ID, water, model.ReadingTest, now))
		w.Tank.LastTestAt = &now
		w.Stats.WaterTests++
		w.ProgressTask(game.TaskTest, 1)
		w.MarkCare()

		xp := 0
		if last := w.Tank.LastTestRewardAt; last == nil || now.Sub(*last) >= game.WaterTestXPEvery {
			w.Tank.LastTestRewardAt = &now
			w.GrantKeeperXP(game.WaterTestKeeperXP)
			xp = game.WaterTestKeeperXP
			if status == sim.StatusPristine {
				w.Stats.PristineTests++
			}
		}

		for _, concern := range sim.Concerns(water) {
			w.Warn("%s", concernSentence(concern))
		}
		w.Say("The water is %s, with a score of %d out of 100.", status, score)
		w.Log("water_test", fmt.Sprintf("You tested the water: %s, score %d.", status, score), nil, 0, xp)
		return nil
	})
}

// concernSentence describes one parameter outside its ideal band.
func concernSentence(concern sim.Concern) string {
	r := concern.Range
	value := formatParam(r.Param, concern.Value)
	direction := "high"
	ideal := fmt.Sprintf("%s or less", formatLimit(r.Param, r.IdealMax))
	if concern.Low {
		direction = "low"
		ideal = fmt.Sprintf("%s or more", formatLimit(r.Param, r.IdealMin))
	}
	if r.Param == "temperature" || r.Param == "ph" {
		ideal = fmt.Sprintf("%s to %s", formatLimit(r.Param, r.IdealMin), formatLimit(r.Param, r.IdealMax))
	}
	if concern.Danger {
		return fmt.Sprintf("%s is dangerously %s at %s (ideal: %s).", r.Label, direction, value, ideal)
	}
	return fmt.Sprintf("%s is a little %s at %s (ideal: %s).", r.Label, direction, value, ideal)
}

// formatParam writes a water reading with its unit, at the precision the
// keeper reads it at everywhere else: "23.5 ppm", "22.0 °C", "71%".
func formatParam(param string, value float64) string {
	r := sim.RangeFor(param)
	return withUnit(strconv.FormatFloat(value, 'f', r.Decimals, 64), r.Unit)
}

// formatLimit writes the edge of a band with its unit and no padding zeros:
// "20 ppm", "0.25 ppm", "24 °C".
func formatLimit(param string, value float64) string {
	return withUnit(strconv.FormatFloat(value, 'f', -1, 64), sim.RangeFor(param).Unit)
}

func withUnit(number, unit string) string {
	switch unit {
	case "":
		return number
	case "%":
		return number + "%"
	default:
		return number + " " + unit
	}
}

// WaterReadings returns the water log of the last `hours` hours, oldest
// first. Zero picks the default of 168 hours; the maximum is 720.
func (s *Service) WaterReadings(ctx context.Context, playerID uint, hours int) ([]dto.WaterReading, error) {
	if hours == 0 {
		hours = defaultReadingHours
	}
	if hours < minReadingHours || hours > maxReadingHours {
		return nil, apperror.Withf(apperror.ErrValidation, "hours must be between %d and %d.", minReadingHours, maxReadingHours)
	}
	var result []dto.WaterReading
	err := s.View(ctx, playerID, func(w *World) error {
		// Save first, so readings recorded by this request's tick are included.
		if err := w.save(); err != nil {
			return err
		}
		readings, err := w.tx.ReadingsSince(ctx, w.Tank.ID, w.Now.Add(-time.Duration(hours)*time.Hour))
		if err != nil {
			return err
		}
		result = make([]dto.WaterReading, 0, len(readings))
		for _, reading := range readings {
			result = append(result, dto.NewReading(reading))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
