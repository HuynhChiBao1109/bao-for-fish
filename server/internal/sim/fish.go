package sim

import "time"

// SizeCM is the current length of the fish. Fry start at 15% of their adult
// size, juveniles at 40%, and both grow linearly with stage progress.
func (f Fish) SizeCM() float64 {
	return SizeCM(f.AdultSizeCM, f.SizeFactor, f.Stage, f.Growth)
}

func SizeCM(adultSizeCM, sizeFactor float64, stage string, growth float64) float64 {
	if sizeFactor <= 0 {
		sizeFactor = 1
	}
	full := adultSizeCM * sizeFactor
	progress := clamp(growth, 0, 100) / 100
	switch stage {
	case StageFry:
		return full * (FrySizeShare + (JuvenileSizeFrom-FrySizeShare)*progress)
	case StageJuvenile:
		return full * (JuvenileSizeFrom + (1-JuvenileSizeFrom)*progress)
	default:
		return full
	}
}

// Condition summarises a fish worst-first. waterScore is the score of the
// water the fish lives in (pass 100 for quarantine and market fish).
func Condition(f Fish, waterScore float64) string {
	switch {
	case f.Health < 20:
		return ConditionCritical
	case f.Disease != "":
		return ConditionSick
	case waterScore < 55 || f.Happiness < 30:
		return ConditionStressed
	case f.Fullness < 35:
		return ConditionHungry
	case f.Fullness >= 80 && f.Happiness >= 80 && f.Health >= 80:
		return ConditionThriving
	default:
		return ConditionHealthy
	}
}

// LevelForXP is the fish level for an XP total.
func LevelForXP(xp int) int {
	if xp < 0 {
		xp = 0
	}
	return 1 + xp/XPPerLevel
}

// NextStage returns the stage after the given one ("" when fully grown).
func NextStage(stage string) string {
	switch stage {
	case StageFry:
		return StageJuvenile
	case StageJuvenile:
		return StageAdult
	default:
		return ""
	}
}

// IchChance is the per-bucket chance of ich for a fish at this temperature.
// It is zero inside the species' range and grows with every degree outside.
func IchChance(f Fish, temperature float64) float64 {
	degreesOut := 0.0
	switch {
	case temperature < f.TempMin:
		degreesOut = f.TempMin - temperature
	case temperature > f.TempMax:
		degreesOut = temperature - f.TempMax
	default:
		return 0
	}
	return clamp(IchBaseChance+IchChancePerDeg*degreesOut, 0, IchMaxChance)
}

// FinRotRisk reports whether the water can cause fin rot.
func FinRotRisk(w Water) bool {
	return w.Ammonia > FinRotWasteLimit || w.Nitrite > FinRotWasteLimit || w.Clarity < FinRotClarity
}

// stepFish advances one fish by dt hours. waterScore and toyBonus describe
// the display tank; quarantine fish live in clean, toy-less water.
func stepFish(f *Fish, dt float64, tankScore float64, toyBonus int, at time.Time, events *[]Event) {
	if f.Location == LocationMarket {
		return // listed fish are looked after by the market and do not change
	}
	isolated := f.Location == LocationQuarantine
	waterScore := tankScore
	if isolated {
		waterScore = 100
	}

	hunger := FullnessLoss
	if f.Stage == StageFry {
		hunger = FullnessLossFry
	}
	f.Fullness = clamp(f.Fullness-hunger*dt, 0, 100)

	boredom := HappinessLoss
	if !isolated {
		boredom *= clamp(1-ToySoftening*float64(toyBonus), 0.5, 1)
	}
	f.Happiness = clamp(f.Happiness-boredom*dt, 0, 100)

	loss := 0.0
	if f.Disease != "" {
		if isolated {
			loss += HealthDiseaseIsolated
		} else {
			loss += HealthDisease
		}
	}
	if f.Fullness < StarvingFullness {
		loss += HealthStarving
	}
	if waterScore < BadWaterScore {
		loss += HealthBadWaterBase + HealthBadWaterSlope*(BadWaterScore-waterScore)
	}
	switch {
	case loss > 0:
		f.Health -= loss * dt
	case f.Fullness >= RecoveryFullness && waterScore >= RecoveryWaterScore:
		f.Health += HealthRecovery * dt
	}
	f.Health = clamp(f.Health, MinHealth, 100)

	growFish(f, dt, at, events)
}

func growFish(f *Fish, dt float64, at time.Time, events *[]Event) {
	if f.Stage == StageAdult || f.Fullness < GrowthFullness || f.Health < GrowthHealth {
		return
	}
	hours := JuvenileHours
	if f.Stage == StageFry {
		hours = FryHours
	}
	f.Growth += 100 / hours * dt
	if f.Growth < 100 {
		return
	}
	f.Stage = NextStage(f.Stage)
	if f.Stage == StageAdult {
		f.Growth = 100
	} else {
		f.Growth -= 100
	}
	*events = append(*events, Event{Kind: EventGrowth, FishID: f.ID, At: at, Stage: f.Stage})

	f.XP += GrowthStageXP
	if level := LevelForXP(f.XP); level > f.Level {
		f.Level = level
		*events = append(*events, Event{Kind: EventLevelUp, FishID: f.ID, At: at, Level: level})
	}
}

// rollDiseases runs the 6-hour disease check for every healthy fish in the
// display tank. Quarantine never catches or spreads anything.
func rollDiseases(state *State, bucket int64, at time.Time, rnd Source, events *[]Event) {
	ichInTank := false
	for _, f := range state.Fish {
		if f.Location == LocationTank && f.Disease == DiseaseIch {
			ichInTank = true
			break
		}
	}
	water := state.Tank.Water
	for i := range state.Fish {
		f := &state.Fish[i]
		if f.Location != LocationTank || f.Disease != "" {
			continue
		}
		disease, spread := "", false
		ichChance := IchChance(*f, water.Temperature)
		switch {
		case ichChance > 0 && rnd.Roll(f.ID, bucket, SaltIch) < ichChance:
			disease = DiseaseIch
		case ichInTank && rnd.Roll(f.ID, bucket, SaltIchSpread) < IchSpreadChance:
			disease, spread = DiseaseIch, true
		case FinRotRisk(water) && rnd.Roll(f.ID, bucket, SaltFinRot) < FinRotChance:
			disease = DiseaseFinRot
		}
		if disease == "" {
			continue
		}
		f.Disease = disease
		f.DiseaseSince = at
		*events = append(*events, Event{Kind: EventDisease, FishID: f.ID, At: at, Disease: disease, Spread: spread})
	}
}
