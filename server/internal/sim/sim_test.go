package sim

import (
	"math"
	"reflect"
	"testing"
	"time"
)

// start sits on a 6-hour disease boundary, so bucket maths in the tests is
// easy to follow.
var start = time.Date(2026, 1, 5, 0, 0, 0, 0, time.UTC)

func after(hours float64) time.Time {
	return start.Add(time.Duration(hours * float64(time.Hour)))
}

// heatedTank is a clean, heated 60-litre tank with a level-1 filter.
func heatedTank() Tank {
	return Tank{
		VolumeLitres: 60, FilterLevel: 1, FilterCondition: 100,
		HeaterLevel: 1, TargetTemperature: 25, LightOn: true, PlantLevel: 1,
		Water: Water{Temperature: 25, PH: 7.2, Nitrate: 5, Oxygen: 88, Clarity: 100},
	}
}

// adult is a healthy 5 cm adult that is comfortable between 22 and 28 °C.
func adult(id uint) Fish {
	return Fish{
		ID: id, Location: LocationTank, Stage: StageAdult, Growth: 100,
		Fullness: 80, Happiness: 80, Health: 100, Level: 1,
		AdultSizeCM: 5, SizeFactor: 1, TempMin: 22, TempMax: 28,
	}
}

func near(t *testing.T, what string, got, want, tolerance float64) {
	t.Helper()
	if math.Abs(got-want) > tolerance {
		t.Fatalf("%s = %.4f, want %.4f (±%.4f)", what, got, want, tolerance)
	}
}

func TestFishGetHungryAndBored(t *testing.T) {
	fry := adult(2)
	fry.Stage, fry.Growth = StageFry, 0
	state := State{Tank: heatedTank(), Fish: []Fish{adult(1), fry}}

	result := Advance(state, start, after(4), FixedSource(1))

	grown, small := result.State.Fish[0], result.State.Fish[1]
	near(t, "adult fullness", grown.Fullness, 80-FullnessLoss*4, 0.001)
	near(t, "fry fullness", small.Fullness, 80-FullnessLossFry*4, 0.001)
	near(t, "happiness", grown.Happiness, 80-HappinessLoss*4, 0.001)
	near(t, "health", grown.Health, 100, 0.001)
	if state.Fish[0].Fullness != 80 {
		t.Fatal("Advance changed its input state")
	}
}

func TestToysSoftenBoredom(t *testing.T) {
	tank := heatedTank()
	tank.ToyBonus = 4
	result := Advance(State{Tank: tank, Fish: []Fish{adult(1)}}, start, after(10), FixedSource(1))
	near(t, "happiness with a toy", result.State.Fish[0].Happiness, 80-HappinessLoss*10*(1-ToySoftening*4), 0.001)
}

func TestHealthRecoversOnlyWhenFedInGoodWater(t *testing.T) {
	fed := adult(1)
	fed.Health = 60
	hungry := adult(2)
	hungry.Health, hungry.Fullness = 60, 30
	result := Advance(State{Tank: heatedTank(), Fish: []Fish{fed, hungry}}, start, after(4), FixedSource(1))

	near(t, "fed fish health", result.State.Fish[0].Health, 60+HealthRecovery*4, 0.001)
	near(t, "hungry fish health", result.State.Fish[1].Health, 60, 0.001)
}

func TestNothingDies(t *testing.T) {
	sick := adult(1)
	sick.Fullness, sick.Disease, sick.DiseaseSince = 0, DiseaseIch, start
	tank := heatedTank()
	tank.FilterCondition = 0 // the water goes bad as well
	result := Advance(State{Tank: tank, Fish: []Fish{sick}}, start, after(72), FixedSource(1))

	if health := result.State.Fish[0].Health; health != MinHealth {
		t.Fatalf("health = %.2f, want the floor of %.0f", health, MinHealth)
	}
}

func TestQuarantineSlowsDisease(t *testing.T) {
	inTank := adult(1)
	inTank.Disease = DiseaseFinRot
	isolated := adult(2)
	isolated.Disease, isolated.Location = DiseaseFinRot, LocationQuarantine
	result := Advance(State{Tank: heatedTank(), Fish: []Fish{inTank, isolated}}, start, after(10), FixedSource(1))

	near(t, "health in the tank", result.State.Fish[0].Health, 100-HealthDisease*10, 0.001)
	near(t, "health in quarantine", result.State.Fish[1].Health, 100-HealthDiseaseIsolated*10, 0.001)
}

func TestNitrogenCycleWithWorkingFilter(t *testing.T) {
	state := State{Tank: heatedTank(), Fish: []Fish{adult(1), adult(2), adult(3), adult(4)}}
	result := Advance(state, start, after(24), FixedSource(1))
	water := result.State.Tank.Water

	if water.Ammonia > 0.1 || water.Nitrite > 0.1 {
		t.Fatalf("a working filter must keep waste near zero, got ammonia %.3f nitrite %.3f", water.Ammonia, water.Nitrite)
	}
	if water.Nitrate < state.Tank.Water.Nitrate+1 {
		t.Fatalf("nitrate must build up: %.2f → %.2f", state.Tank.Water.Nitrate, water.Nitrate)
	}
	near(t, "filter condition", result.State.Tank.FilterCondition, 100-FilterWearPerHour*24, 0.001)
	if Status(water) != StatusPristine {
		t.Fatalf("a day in a healthy tank must stay pristine, got %s with score %.1f: %+v", Status(water), Score(water), water.Shown())
	}
}

func TestNitrogenCycleWithCloggedFilter(t *testing.T) {
	tank := heatedTank()
	tank.FilterCondition = 0
	state := State{Tank: tank, Fish: []Fish{adult(1), adult(2), adult(3), adult(4)}}
	result := Advance(state, start, after(24), FixedSource(1))
	water := result.State.Tank.Water

	// 20 cm of fish in 60 litres make 0.10 × 20/60 ppm of ammonia per hour.
	near(t, "ammonia", water.Ammonia, AmmoniaPerDensity*20.0/60.0*24, 0.001)
	if water.Nitrite != 0 {
		t.Fatalf("a dead filter converts nothing, got nitrite %.3f", water.Nitrite)
	}
	if water.Nitrate > state.Tank.Water.Nitrate {
		t.Fatalf("nitrate must not rise without conversion: %.2f", water.Nitrate)
	}
	if Score(water) >= Score(state.Tank.Water) {
		t.Fatal("the water score must fall when ammonia builds up")
	}
}

func TestBiggerFilterConvertsMore(t *testing.T) {
	crowd := make([]Fish, 12)
	for i := range crowd {
		crowd[i] = adult(uint(i + 1))
		crowd[i].AdultSizeCM = 15
	}
	ammoniaWith := func(level int) float64 {
		tank := heatedTank()
		tank.FilterLevel = level
		return Advance(State{Tank: tank, Fish: crowd}, start, after(24), FixedSource(1)).State.Tank.Water.Ammonia
	}
	small, large := ammoniaWith(1), ammoniaWith(3)
	if small <= RangeFor("ammonia").WarnMax {
		t.Fatalf("an overstocked tank must overwhelm the starter filter, got %.2f ppm", small)
	}
	if large >= small/2 {
		t.Fatalf("a level-3 filter must convert far more: %.2f vs %.2f ppm", large, small)
	}
}

func TestWaterChangeDilutesWaste(t *testing.T) {
	before := Water{Temperature: 26, PH: 6.8, Ammonia: 0.8, Nitrite: 0.4, Nitrate: 40, Oxygen: 75, Clarity: 50}
	after := ChangeWater(before, 0.5)

	near(t, "ammonia", after.Ammonia, 0.4, 1e-9)
	near(t, "nitrite", after.Nitrite, 0.2, 1e-9)
	near(t, "nitrate", after.Nitrate, 20, 1e-9)
	near(t, "clarity", after.Clarity, 95, 1e-9)
	near(t, "temperature", after.Temperature, 24, 1e-9)
	near(t, "ph", after.PH, 7.0, 1e-9)
	near(t, "oxygen", after.Oxygen, 85, 1e-9)
	if Score(after) <= Score(before) {
		t.Fatal("a water change must improve the score")
	}
}

func TestHeaterHoldsTheTarget(t *testing.T) {
	tank := heatedTank()
	tank.Water.Temperature = 22
	result := Advance(State{Tank: tank}, start, after(8), FixedSource(1))
	near(t, "temperature at target", result.State.Tank.Water.Temperature, 25, 0.001)

	tank.TargetTemperature = 29 // more than a level-1 heater can hold
	result = Advance(State{Tank: tank}, start, after(24), FixedSource(1))
	near(t, "temperature at the heater limit", result.State.Tank.Water.Temperature, HeaterMaxTemperature(1), 0.001)

	tank.HeaterLevel = 0
	tank.Water.Temperature = 26
	result = Advance(State{Tank: tank}, start, after(24), FixedSource(1))
	near(t, "temperature without a heater", result.State.Tank.Water.Temperature, AmbientTemperature, 0.001)
}

func TestOxygenFollowsStockingAndAirPump(t *testing.T) {
	crowd := make([]Fish, 10)
	for i := range crowd {
		crowd[i] = adult(uint(i + 1))
		crowd[i].AdultSizeCM = 6
	}
	oxygenWith := func(pump int) float64 {
		tank := heatedTank()
		tank.AirPumpLevel = pump
		return Advance(State{Tank: tank, Fish: crowd}, start, after(24), FixedSource(1)).State.Tank.Water.Oxygen
	}
	// 60 cm in 60 litres: 88 − 16 + 2 (kelp, light on) = 74.
	near(t, "oxygen without a pump", oxygenWith(0), 74, 0.01)
	near(t, "oxygen with an air stone", oxygenWith(1), 81, 0.01)
}

func TestGrowthThroughTheStages(t *testing.T) {
	fry := adult(1)
	fry.Stage, fry.Growth, fry.Fullness = StageFry, 0, 100
	result := Advance(State{Tank: heatedTank(), Fish: []Fish{fry}}, start, after(6), FixedSource(1))
	near(t, "fry growth after 6 h", result.State.Fish[0].Growth, 100.0/FryHours*6, 0.001)
	near(t, "fry size at the start", fry.SizeCM(), 5*FrySizeShare, 1e-9)

	almost := fry
	almost.Growth = 96
	result = Advance(State{Tank: heatedTank(), Fish: []Fish{almost}}, start, after(2), FixedSource(1))
	grown := result.State.Fish[0]
	if grown.Stage != StageJuvenile {
		t.Fatalf("stage = %s, want juvenile", grown.Stage)
	}
	if grown.XP != GrowthStageXP {
		t.Fatalf("xp = %d, want %d for reaching a stage", grown.XP, GrowthStageXP)
	}
	if len(result.Events) != 1 || result.Events[0].Kind != EventGrowth || result.Events[0].Stage != StageJuvenile {
		t.Fatalf("events = %+v, want one growth event", result.Events)
	}

	juvenile := adult(2)
	juvenile.Stage, juvenile.Growth, juvenile.XP = StageJuvenile, 99.5, 90
	result = Advance(State{Tank: heatedTank(), Fish: []Fish{juvenile}}, start, after(1), FixedSource(1))
	grown = result.State.Fish[0]
	if grown.Stage != StageAdult || grown.Growth != 100 {
		t.Fatalf("stage = %s growth = %.1f, want adult at 100", grown.Stage, grown.Growth)
	}
	if grown.Level != 2 {
		t.Fatalf("level = %d, want 2 after the stage XP", grown.Level)
	}
	kinds := []EventKind{}
	for _, event := range result.Events {
		kinds = append(kinds, event.Kind)
	}
	if !reflect.DeepEqual(kinds, []EventKind{EventGrowth, EventLevelUp}) {
		t.Fatalf("events = %v, want growth then level_up", kinds)
	}
	near(t, "adult size", grown.SizeCM(), 5, 1e-9)
}

func TestHungryFishDoNotGrow(t *testing.T) {
	fry := adult(1)
	fry.Stage, fry.Growth, fry.Fullness = StageFry, 10, 30
	result := Advance(State{Tank: heatedTank(), Fish: []Fish{fry}}, start, after(5), FixedSource(1))
	if growth := result.State.Fish[0].Growth; growth != 10 {
		t.Fatalf("growth = %.2f, want it to stay at 10 while fullness is under %.0f", growth, GrowthFullness)
	}
}

func TestIchFromColdWater(t *testing.T) {
	tank := heatedTank()
	tank.HeaterLevel = 0
	tank.Water.Temperature = AmbientTemperature
	tropical := adult(1)
	tropical.TempMin = 24 // two degrees under its range at room temperature
	near(t, "ich chance", IchChance(tropical, 22), IchBaseChance+IchChancePerDeg*2, 1e-9)
	near(t, "ich chance inside the range", IchChance(tropical, 25), 0, 1e-9)
	near(t, "ich chance cap", IchChance(tropical, 10), IchMaxChance, 1e-9)

	state := State{Tank: tank, Fish: []Fish{tropical}}
	unlucky := Advance(state, start, after(6), FixedSource(0))
	if got := unlucky.State.Fish[0].Disease; got != DiseaseIch {
		t.Fatalf("disease = %q, want ich", got)
	}
	if len(unlucky.Events) != 1 || unlucky.Events[0].Kind != EventDisease || !unlucky.Events[0].At.Equal(after(6)) {
		t.Fatalf("events = %+v, want one disease event at the 6-hour boundary", unlucky.Events)
	}

	lucky := Advance(state, start, after(6), FixedSource(1))
	if got := lucky.State.Fish[0].Disease; got != "" {
		t.Fatalf("disease = %q, want none when the roll misses", got)
	}

	early := Advance(state, start, after(5.9), FixedSource(0))
	if got := early.State.Fish[0].Disease; got != "" {
		t.Fatalf("disease = %q, want none before the boundary", got)
	}
}

func TestIchSpreadsInTheTankButNotToQuarantine(t *testing.T) {
	carrier := adult(1)
	carrier.Disease, carrier.DiseaseSince = DiseaseIch, start
	mate := adult(2)
	isolated := adult(3)
	isolated.Location = LocationQuarantine

	result := Advance(State{Tank: heatedTank(), Fish: []Fish{carrier, mate, isolated}}, start, after(6), FixedSource(0))
	if got := result.State.Fish[1].Disease; got != DiseaseIch {
		t.Fatalf("tank mate disease = %q, want ich", got)
	}
	if got := result.State.Fish[2].Disease; got != "" {
		t.Fatalf("quarantined fish disease = %q, want none", got)
	}
	if len(result.Events) != 1 || !result.Events[0].Spread || result.Events[0].FishID != 2 {
		t.Fatalf("events = %+v, want one spread event for fish 2", result.Events)
	}

	// With the carrier in quarantine nothing spreads.
	carrier.Location = LocationQuarantine
	result = Advance(State{Tank: heatedTank(), Fish: []Fish{carrier, mate}}, start, after(6), FixedSource(0))
	if got := result.State.Fish[1].Disease; got != "" {
		t.Fatalf("disease = %q, want none while the carrier is isolated", got)
	}
}

func TestFinRotFromDirtyWater(t *testing.T) {
	tank := heatedTank()
	tank.Water.Clarity = 30
	result := Advance(State{Tank: tank, Fish: []Fish{adult(1)}}, start, after(6), FixedSource(0))
	if got := result.State.Fish[0].Disease; got != DiseaseFinRot {
		t.Fatalf("disease = %q, want fin_rot", got)
	}

	clean := Advance(State{Tank: heatedTank(), Fish: []Fish{adult(1)}}, start, after(6), FixedSource(0))
	if got := clean.State.Fish[0].Disease; got != "" {
		t.Fatalf("disease = %q, want none in clean, warm water", got)
	}
}

func TestMarketFishAreFrozen(t *testing.T) {
	listed := adult(1)
	listed.Location = LocationMarket
	listed.Stage, listed.Growth = StageJuvenile, 50
	result := Advance(State{Tank: heatedTank(), Fish: []Fish{listed}}, start, after(48), FixedSource(0))
	if !reflect.DeepEqual(result.State.Fish[0], listed) {
		t.Fatalf("a listed fish changed: %+v", result.State.Fish[0])
	}
	if len(result.Events) != 0 {
		t.Fatalf("events = %+v, want none", result.Events)
	}
}

func TestCatchUpIsCappedAt72Hours(t *testing.T) {
	state := State{Tank: heatedTank(), Fish: []Fish{adult(1), adult(2)}}
	to := after(1000)

	long := Advance(state, start, to, HashSource{Seed: 7})
	capped := Advance(state, to.Add(-MaxCatchUp), to, HashSource{Seed: 7})

	if !long.Capped || !long.From.Equal(to.Add(-MaxCatchUp)) {
		t.Fatalf("capped = %v from = %s, want the last 72 hours", long.Capped, long.From)
	}
	if capped.Capped {
		t.Fatal("exactly 72 hours must not count as capped")
	}
	if !reflect.DeepEqual(long.State, capped.State) || !reflect.DeepEqual(long.Events, capped.Events) {
		t.Fatal("a long absence must play out exactly like 72 hours")
	}
	// Three days without care leave work to do, not a dead tank.
	for _, fish := range long.State.Fish {
		if fish.Fullness != 0 {
			t.Fatalf("fullness = %.1f, want 0 after three days", fish.Fullness)
		}
		if fish.Health < 20 {
			t.Fatalf("health = %.1f, want a fish that can still be saved", fish.Health)
		}
	}
}

func TestSameInputsGiveSameWorld(t *testing.T) {
	tank := heatedTank()
	tank.HeaterLevel = 0
	tank.Water.Temperature = AmbientTemperature
	fish := make([]Fish, 6)
	for i := range fish {
		fish[i] = adult(uint(i + 1))
		fish[i].TempMin = 24
	}
	state := State{Tank: tank, Fish: fish}

	first := Advance(state, start, after(48), HashSource{Seed: 42})
	second := Advance(state, start, after(48), HashSource{Seed: 42})
	if !reflect.DeepEqual(first, second) {
		t.Fatal("the same inputs must give the same result")
	}
	if len(first.Events) == 0 {
		t.Fatal("expected some fish to fall ill in cold water over two days")
	}
	other := Advance(state, start, after(48), HashSource{Seed: 43})
	if reflect.DeepEqual(first.Events, other.Events) {
		t.Fatal("a different seed should change the disease rolls")
	}
}

func TestChoppedTicksMatchOneLongTick(t *testing.T) {
	tank := heatedTank()
	tank.HeaterLevel = 0
	tank.Water.Temperature = AmbientTemperature
	fish := make([]Fish, 6)
	for i := range fish {
		fish[i] = adult(uint(i + 1))
		fish[i].TempMin = 24
	}
	state := State{Tank: tank, Fish: fish}
	source := HashSource{Seed: 42}

	whole := Advance(state, start, after(30), source)

	var events []Event
	chopped := state
	cursor := start
	for _, hours := range []float64{0.4, 4.62, 5.99, 6.0, 11.3, 19.77, 30} {
		result := Advance(chopped, cursor, after(hours), source)
		chopped, cursor = result.State, after(hours)
		events = append(events, result.Events...)
	}

	if !reflect.DeepEqual(whole.Events, events) {
		t.Fatalf("disease events differ:\n whole   %+v\n chopped %+v", whole.Events, events)
	}
	for i := range whole.State.Fish {
		a, b := whole.State.Fish[i], chopped.Fish[i]
		if a.Disease != b.Disease {
			t.Fatalf("fish %d: disease %q vs %q", a.ID, a.Disease, b.Disease)
		}
		near(t, "fullness", b.Fullness, a.Fullness, 0.01)
		near(t, "health", b.Health, a.Health, 0.01)
	}
	near(t, "nitrate", chopped.Tank.Water.Nitrate, whole.State.Tank.Water.Nitrate, 0.01)
	near(t, "clarity", chopped.Tank.Water.Clarity, whole.State.Tank.Water.Clarity, 0.01)
}

func TestAutoReadingsEveryThreeHours(t *testing.T) {
	state := State{Tank: heatedTank(), Fish: []Fish{adult(1)}}
	result := Advance(state, start, after(7), FixedSource(1))
	if len(result.Readings) != 2 || !result.Readings[0].At.Equal(after(3)) || !result.Readings[1].At.Equal(after(6)) {
		t.Fatalf("readings = %+v, want one at 3 h and one at 6 h", result.Readings)
	}

	// Short ticks add up to the same rhythm.
	count := 0
	cursor := start
	current := state
	for minutes := 20; minutes <= 7*60; minutes += 20 {
		next := start.Add(time.Duration(minutes) * time.Minute)
		step := Advance(current, cursor, next, FixedSource(1))
		current, cursor = step.State, next
		count += len(step.Readings)
	}
	if count != 2 {
		t.Fatalf("short ticks produced %d readings, want 2", count)
	}
}

func TestScoreAndStatus(t *testing.T) {
	ideal := Water{Temperature: 25, PH: 7.2, Nitrate: 10, Oxygen: 90, Clarity: 95}
	near(t, "ideal score", Score(ideal), 100, 1e-9)

	warn := ideal
	warn.Ammonia = RangeFor("ammonia").WarnMax
	near(t, "param score at the warn limit", ParamScore(RangeFor("ammonia"), warn.Ammonia), 60, 1e-9)
	// Six perfect parameters and one at 60: 0.4 × 660/7 + 0.6 × 60.
	near(t, "score with one warning", Score(warn), 0.4*660.0/7+0.6*60, 1e-9)

	// Past the warn limit a parameter loses its last 60 points over the same
	// width as the caution band: ammonia is at 0 from 0.75 ppm.
	near(t, "param score halfway into danger", ParamScore(RangeFor("ammonia"), 0.625), 30, 1e-9)
	near(t, "param score deep in danger", ParamScore(RangeFor("ammonia"), 0.75), 0, 1e-9)
	near(t, "param score at the end of the gauge", ParamScore(RangeFor("ammonia"), RangeFor("ammonia").ScaleMax), 0, 1e-9)
	near(t, "cold water", ParamScore(RangeFor("temperature"), 21), 30, 1e-9)
	near(t, "thin air", ParamScore(RangeFor("oxygen"), 60), 0, 1e-9)
	toxic := ideal
	toxic.Ammonia = 0.75
	if got := Status(toxic); got != StatusToxic {
		t.Fatalf("0.75 ppm of ammonia is %s (score %.1f), want toxic", got, Score(toxic))
	}
	poor := ideal
	poor.Ammonia = 0.65
	if got := Status(poor); got != StatusPoor {
		t.Fatalf("0.65 ppm of ammonia is %s (score %.1f), want poor", got, Score(poor))
	}

	for score, want := range map[float64]string{95: StatusPristine, 90: StatusPristine, 80: StatusGood, 60: StatusFair, 40: StatusPoor, 10: StatusToxic} {
		if got := StatusForScore(score); got != want {
			t.Fatalf("StatusForScore(%v) = %s, want %s", score, got, want)
		}
	}

	concerns := Concerns(Water{Temperature: 21, PH: 7.2, Ammonia: 0.3, Nitrate: 10, Oxygen: 90, Clarity: 95})
	if len(concerns) != 2 || concerns[0].Range.Param != "temperature" || !concerns[0].Danger || !concerns[0].Low || concerns[1].Range.Param != "ammonia" || concerns[1].Danger {
		t.Fatalf("concerns = %+v, want dangerous temperature first, then ammonia", concerns)
	}
}

// The status has to agree with the gauges: "pristine" is only for water with
// every reading inside its ideal band, however high the score.
func TestPristineNeedsEveryReadingInItsIdealBand(t *testing.T) {
	ideal := Water{Temperature: 25, PH: 7.2, Nitrate: 10, Oxygen: 90, Clarity: 95}
	if got := Status(ideal); got != StatusPristine {
		t.Fatalf("ideal water is %s, want pristine", got)
	}

	// What a new keeper's tank looked like: score 93, yet nitrate and clarity are off.
	offBand := ideal
	offBand.Nitrate, offBand.Clarity = 23.5, 72
	if score := math.Round(Score(offBand)); score != 93 {
		t.Fatalf("score = %v, want 93: the rule must not change the score", score)
	}
	if got := Status(offBand); got != StatusGood {
		t.Fatalf("nitrate 23.5 and clarity 72 are %s, want good", got)
	}
	if concerns := Concerns(offBand); len(concerns) != 2 || concerns[0].Range.Param != "clarity" || concerns[1].Range.Param != "nitrate" {
		t.Fatalf("concerns = %+v, want clarity then nitrate", concerns)
	}

	// One reading outside its band is enough, on either side, for every parameter.
	for _, r := range Ranges {
		step := math.Pow(10, -float64(r.Decimals))
		if r.IdealMax < r.ScaleMax {
			high := ideal
			high.set(r.Param, r.IdealMax+step)
			if got := Status(high); got == StatusPristine || len(Concerns(high)) != 1 {
				t.Fatalf("%s at %v is %s with concerns %+v, want it out of pristine", r.Param, r.IdealMax+step, got, Concerns(high))
			}
		}
		if r.IdealMin > r.ScaleMin {
			low := ideal
			low.set(r.Param, r.IdealMin-step)
			if got := Status(low); got == StatusPristine || len(Concerns(low)) != 1 {
				t.Fatalf("%s at %v is %s with concerns %+v, want it out of pristine", r.Param, r.IdealMin-step, got, Concerns(low))
			}
		}
	}

	// The rule only takes "pristine" away; it never lifts or lowers anything else.
	fair := ideal
	fair.Temperature = 22
	if got := Status(fair); got != StatusFair {
		t.Fatalf("22 °C water is %s, want fair", got)
	}
}

// The status is judged on the readings as the keeper sees them, so a value
// that shows as the edge of its band counts as inside it, and one that shows
// just past the edge counts as outside.
func TestStatusIsJudgedOnTheShownReadings(t *testing.T) {
	ideal := Water{Temperature: 25, PH: 7.2, Nitrate: 10, Oxygen: 90, Clarity: 95}

	edge := ideal
	edge.Nitrate, edge.Clarity, edge.Ammonia, edge.PH = 20.04, 79.6, 0.254, 7.604
	shown := edge.Shown()
	if shown.Nitrate != 20 || shown.Clarity != 80 || shown.Ammonia != 0.25 || shown.PH != 7.6 {
		t.Fatalf("shown = %+v, want the edges of the bands", shown)
	}
	if got := Status(edge); got != StatusPristine || len(Concerns(edge)) != 0 {
		t.Fatalf("water that reads as ideal is %s with concerns %+v, want pristine and none", got, Concerns(edge))
	}

	past := ideal
	past.Nitrate = 20.06 // reads 20.1
	if got := Status(past); got != StatusGood {
		t.Fatalf("nitrate reading 20.1 is %s, want good", got)
	}
	if concerns := Concerns(past); len(concerns) != 1 || concerns[0].Value != 20.1 {
		t.Fatalf("concerns = %+v, want nitrate at 20.1", concerns)
	}

	rounded := Water{Temperature: 24.96, PH: 7.246, Ammonia: 0.014, Nitrite: 0.005, Nitrate: 23.46, Oxygen: 81.5, Clarity: 71.5}.Shown()
	if rounded != (Water{Temperature: 25, PH: 7.25, Ammonia: 0.01, Nitrite: 0.01, Nitrate: 23.5, Oxygen: 82, Clarity: 72}) {
		t.Fatalf("shown = %+v", rounded)
	}
}

func TestConditionWorstFirst(t *testing.T) {
	fish := adult(1)
	fish.Fullness, fish.Happiness, fish.Health = 90, 90, 90
	cases := []struct {
		name   string
		change func(f *Fish)
		water  float64
		want   string
	}{
		{"thriving", func(*Fish) {}, 100, ConditionThriving},
		{"healthy", func(f *Fish) { f.Fullness = 60 }, 100, ConditionHealthy},
		{"hungry", func(f *Fish) { f.Fullness = 20 }, 100, ConditionHungry},
		{"stressed by water", func(f *Fish) { f.Fullness = 20 }, 40, ConditionStressed},
		{"stressed by boredom", func(f *Fish) { f.Happiness = 10 }, 100, ConditionStressed},
		{"sick", func(f *Fish) { f.Disease = DiseaseBloat }, 40, ConditionSick},
		{"critical", func(f *Fish) { f.Disease, f.Health = DiseaseBloat, 10 }, 100, ConditionCritical},
	}
	for _, c := range cases {
		subject := fish
		c.change(&subject)
		if got := Condition(subject, c.water); got != c.want {
			t.Fatalf("%s: condition = %s, want %s", c.name, got, c.want)
		}
	}
}

func TestBioload(t *testing.T) {
	near(t, "bioload", Bioload(30, 60, 1), 50, 1e-9)
	near(t, "bioload with a level-2 filter", Bioload(30, 60, 2), 40, 1e-9)
	near(t, "bioload overstocked", Bioload(90, 60, 1), 150, 1e-9)
}
