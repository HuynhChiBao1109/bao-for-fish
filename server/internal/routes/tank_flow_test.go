package route

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"server/internal/dto"
)

func TestWaterChangeAndCooldown(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setTank(guest.ID, map[string]any{"ammonia": 0.6, "nitrite": 0.3, "nitrate": 44, "clarity": 60})

	dirty := h.bootstrap(guest.Token)
	if dirty.Tank.Water.Status != "poor" {
		t.Fatalf("water = %+v, want poor", dirty.Tank.Water)
	}
	urgent, ok := agendaItem(dirty, "water_change")
	if !ok || urgent.Severity != "urgent" || urgent.Route != "water" || !strings.Contains(urgent.Title, "Ammonia") || dirty.Agenda[0].Kind != "water_change" {
		t.Fatalf("agenda = %+v, want an urgent water change first", dirty.Agenda)
	}

	changed := h.act(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 50})
	water := changed.Snapshot.Tank.Water
	if water.Ammonia != 0.3 || water.Nitrite != 0.15 || water.Nitrate != 22 || water.Clarity != 96 {
		t.Fatalf("after a 50%% change: %+v", water)
	}
	if water.LastChangeAt == nil || *water.LastChangeAt != dto.Stamp(testStart) || water.Score <= dirty.Tank.Water.Score {
		t.Fatalf("water = %+v", water)
	}
	outcome := changed.Outcome
	if outcome.Message != "You changed 50% of the water." || outcome.XPGain != 8 || !contains(outcome.UnlockedAchievements, "Fresh Start") || outcome.PearlsDelta != 5 {
		t.Fatalf("outcome = %+v", outcome)
	}
	// A big change unsettles the fish: 80 → 77 and 78 → 75.
	if !hasText(outcome.Warnings, "lost 3 happiness") || fishNamed(t, changed.Snapshot, "Pip").Happiness != 77 || fishNamed(t, changed.Snapshot, "Fern").Happiness != 75 {
		t.Fatalf("warnings = %v, fish %+v", outcome.Warnings, changed.Snapshot.Fish)
	}
	if !task(t, changed.Snapshot, "maintain_water").Completed {
		t.Fatal("a water change completes the maintenance task")
	}

	// The tank needs 30 minutes to settle.
	soon := h.fail(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 25}, http.StatusConflict, "WATER_CHANGE_TOO_SOON")
	if !strings.Contains(soon.Message, "30 minutes") {
		t.Fatalf("message = %q, want the remaining wait", soon.Message)
	}
	h.clock.Advance(29 * time.Minute)
	h.fail(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 25}, http.StatusConflict, "WATER_CHANGE_TOO_SOON")
	h.clock.Advance(time.Minute)
	gentle := h.act(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 25})
	if gentle.Snapshot.Tank.Water.Nitrate >= 22 || len(gentle.Outcome.Warnings) != 0 || gentle.Outcome.PearlsDelta != 0 {
		t.Fatalf("after a 25%% change: %+v, outcome %+v", gentle.Snapshot.Tank.Water, gentle.Outcome)
	}

	h.fail(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 30}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/tank/water-change", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")

	var readings []dto.WaterReading
	h.ok(http.MethodGet, "/tank/readings?hours=24", guest.Token, nil, &readings)
	changes := 0
	for _, reading := range readings {
		if reading.Source == "water_change" {
			changes++
		}
	}
	if changes != 2 {
		t.Fatalf("water log has %d water_change readings, want 2: %+v", changes, readings)
	}

	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.WaterChanges != 2 {
		t.Fatalf("water changes = %d, want 2", stats.WaterChanges)
	}
}

func TestBigWaterChangeChillsAHeatedTank(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.demo = true })
	guest := h.guest()

	// Half the water at 22 °C takes a 25 °C tank to 23.5 °C; the betta and the angelfish need 24.
	changed := h.act(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 50})
	if changed.Snapshot.Tank.Water.Temperature != 23.5 {
		t.Fatalf("temperature = %v, want 23.5", changed.Snapshot.Tank.Water.Temperature)
	}
	if !hasText(changed.Outcome.Warnings, "too cold for Cloud and Sunny") || !hasText(changed.Outcome.Warnings, "3 hours") {
		t.Fatalf("warnings = %v", changed.Outcome.Warnings)
	}
	// The heater is on, so the agenda stays quiet about it.
	if _, alarmed := agendaItem(changed.Snapshot, "temperature"); alarmed {
		t.Fatalf("agenda = %+v, want no temperature alarm while the heater catches up", changed.Snapshot.Agenda)
	}
	h.clock.Advance(3 * time.Hour)
	if warm := h.bootstrap(guest.Token); warm.Tank.Water.Temperature != 25 {
		t.Fatalf("temperature after 3 hours = %v, want 25", warm.Tank.Water.Temperature)
	}
}

func TestCleanFilter(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()

	h.fail(http.MethodPost, "/tank/clean-filter", guest.Token, nil, http.StatusConflict, "FILTER_ALREADY_CLEAN")

	h.setTank(guest.ID, map[string]any{"filter_condition": 40})
	worn := h.bootstrap(guest.Token)
	if item, ok := agendaItem(worn, "filter"); !ok || item.Severity != "warn" || item.Route != "water" {
		t.Fatalf("agenda = %+v, want a filter warning", worn.Agenda)
	}
	h.setTank(guest.ID, map[string]any{"filter_condition": 20})
	if item, _ := agendaItem(h.bootstrap(guest.Token), "filter"); item.Severity != "urgent" {
		t.Fatalf("filter item = %+v, want urgent under 25", item)
	}

	cleaned := h.act(http.MethodPost, "/tank/clean-filter", guest.Token, nil)
	if cleaned.Snapshot.Tank.Equipment.FilterCondition != 100 || cleaned.Outcome.XPGain != 6 ||
		cleaned.Outcome.Message != "You rinsed the filter; its condition went from 20 to 100." {
		t.Fatalf("outcome = %+v, equipment %+v", cleaned.Outcome, cleaned.Snapshot.Tank.Equipment)
	}
	if !task(t, cleaned.Snapshot, "maintain_water").Completed {
		t.Fatal("cleaning the filter completes the maintenance task")
	}
	if _, still := agendaItem(cleaned.Snapshot, "filter"); still {
		t.Fatal("the filter item must leave the agenda")
	}
	h.fail(http.MethodPost, "/tank/clean-filter", guest.Token, nil, http.StatusConflict, "FILTER_ALREADY_CLEAN")

	// The filter wears 0.6 points an hour: after 26 hours it is at 84.4 and may be rinsed again.
	h.clock.Advance(24 * time.Hour)
	h.fail(http.MethodPost, "/tank/clean-filter", guest.Token, nil, http.StatusConflict, "FILTER_ALREADY_CLEAN")
	h.clock.Advance(2 * time.Hour)
	h.act(http.MethodPost, "/tank/clean-filter", guest.Token, nil)
}

func TestWaterTest(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	if _, due := agendaItem(guest.Snapshot, "water_test"); !due {
		t.Fatalf("agenda = %+v, want a reminder to test a tank that was never tested", guest.Snapshot.Agenda)
	}

	// The unheated starter tank is at 22 °C: fair water, and the test says why.
	tested := h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
	if tested.Outcome.Message != "The water is fair, with a score of 74 out of 100." || tested.Outcome.XPGain != 3 {
		t.Fatalf("outcome = %+v", tested.Outcome)
	}
	if !hasText(tested.Outcome.Warnings, "Temperature is a little low at 22.0 °C (ideal: 24.0 °C to 27.0 °C).") {
		t.Fatalf("warnings = %v", tested.Outcome.Warnings)
	}
	water := tested.Snapshot.Tank.Water
	if water.LastTestAt == nil || *water.LastTestAt != dto.Stamp(testStart) || water.Score != 74 || water.Status != "fair" {
		t.Fatalf("water = %+v", water)
	}
	if !task(t, tested.Snapshot, "test_water").Completed {
		t.Fatal("testing completes the daily task")
	}
	if _, due := agendaItem(tested.Snapshot, "water_test"); due {
		t.Fatal("the reminder must leave the agenda")
	}

	// Testing again is allowed and logged, but pays XP only every 6 hours.
	again := h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
	if again.Outcome.XPGain != 0 {
		t.Fatalf("second test xp = %d, want 0", again.Outcome.XPGain)
	}
	var readings []dto.WaterReading
	h.ok(http.MethodGet, "/tank/readings?hours=1", guest.Token, nil, &readings)
	tests := 0
	for _, reading := range readings {
		if reading.Source == "test" {
			tests++
			if reading.Score != 74 || reading.Temperature != 22 || reading.RecordedAt != dto.Stamp(testStart) {
				t.Fatalf("reading = %+v", reading)
			}
		}
	}
	if tests != 2 {
		t.Fatalf("water log has %d test readings, want 2", tests)
	}

	// A day later the reminder is back.
	h.clock.Advance(24 * time.Hour)
	if item, due := agendaItem(h.bootstrap(guest.Token), "water_test"); !due || !strings.Contains(item.Detail, "a day ago") {
		t.Fatalf("water_test item = %+v", item)
	}
}

func TestPristineTestsCountOncePerSixHours(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	// A heated tank in perfect shape; the heater holds 25 °C between the tests.
	pristine := map[string]any{
		"temperature": 25, "ph": 7.2, "ammonia": 0, "nitrite": 0, "nitrate": 5, "oxygen": 90, "clarity": 100,
		"heater_level": 1, "target_temperature": 25, "filter_condition": 100,
	}

	progress := func() int {
		var achievements []dto.Achievement
		h.ok(http.MethodGet, "/achievements", guest.Token, nil, &achievements)
		for _, achievement := range achievements {
			if achievement.Code == "pristine_tests_5" {
				return achievement.Progress
			}
		}
		t.Fatal("no pristine_tests_5 achievement")
		return 0
	}

	h.setTank(guest.ID, pristine)
	first := h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
	if first.Outcome.Message != "The water is pristine, with a score of 100 out of 100." || len(first.Outcome.Warnings) != 0 {
		t.Fatalf("outcome = %+v", first.Outcome)
	}
	h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
	if got := progress(); got != 1 {
		t.Fatalf("pristine tests = %d, want 1: two tests in a row count once", got)
	}

	for i := 2; i <= 5; i++ {
		h.clock.Advance(6 * time.Hour)
		h.setTank(guest.ID, pristine) // the keeper kept it perfect
		tested := h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
		if i < 5 && len(tested.Outcome.UnlockedAchievements) != 0 {
			t.Fatalf("test %d unlocked %v too early", i, tested.Outcome.UnlockedAchievements)
		}
		if i == 5 && (!contains(tested.Outcome.UnlockedAchievements, "Crystal Clear") || tested.Outcome.PearlsDelta != 20) {
			t.Fatalf("the fifth pristine test must unlock Crystal Clear: %+v", tested.Outcome)
		}
	}
}

func TestTankSettings(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"pearls": 500})

	updated := h.act(http.MethodPatch, "/tank", guest.Token, map[string]any{"name": " Reef  Dreams ", "bubbles_enabled": false, "light_on": false})
	tank := updated.Snapshot.Tank
	if tank.Name != "Reef Dreams" || tank.Decor.BubblesEnabled || tank.Equipment.LightOn {
		t.Fatalf("tank = %+v", tank)
	}

	// Decor has to be owned first.
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]string{"light_theme": "sunset"}, http.StatusConflict, "ITEM_LOCKED")
	h.act(http.MethodPost, "/shop/sunset/purchase", guest.Token, nil)
	h.act(http.MethodPost, "/shop/lotus/purchase", guest.Token, nil)
	h.act(http.MethodPost, "/shop/chest/purchase", guest.Token, nil)
	decorated := h.act(http.MethodPatch, "/tank", guest.Token, map[string]string{"light_theme": "sunset", "plant_theme": "lotus", "toy_theme": "chest"})
	if decorated.Snapshot.Tank.Decor != (dto.TankDecor{LightTheme: "sunset", PlantTheme: "lotus", ToyTheme: "chest"}) {
		t.Fatalf("decor = %+v", decorated.Snapshot.Tank.Decor)
	}
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]string{"plant_theme": "sunset"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]string{"toy_theme": "nope"}, http.StatusBadRequest, "VALIDATION_ERROR")

	// The heater target needs a heater.
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]float64{"target_temperature": 26}, http.StatusConflict, "ITEM_LOCKED")
	h.act(http.MethodPost, "/shop/heater_1/purchase", guest.Token, nil)
	heated := h.act(http.MethodPatch, "/tank", guest.Token, map[string]float64{"target_temperature": 26})
	if heated.Snapshot.Tank.Equipment.TargetTemperature != 26 || heated.Snapshot.Tank.Equipment.HeaterLevel != 1 || len(heated.Outcome.Warnings) != 0 {
		t.Fatalf("equipment = %+v, outcome %+v", heated.Snapshot.Tank.Equipment, heated.Outcome)
	}
	hot := h.act(http.MethodPatch, "/tank", guest.Token, map[string]float64{"target_temperature": 29})
	if !hasText(hot.Outcome.Warnings, "holds at most 26 °C") {
		t.Fatalf("warnings = %v, want the heater limit", hot.Outcome.Warnings)
	}
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]float64{"target_temperature": 35}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]float64{"target_temperature": 12}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]string{}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, "/tank", guest.Token, map[string]string{"name": "x"}, http.StatusBadRequest, "VALIDATION_ERROR")

	// The water warms half a degree an hour and stops at what the heater can hold.
	h.clock.Advance(4 * time.Hour)
	if warm := h.bootstrap(guest.Token); warm.Tank.Water.Temperature != 24 {
		t.Fatalf("temperature after 4 hours = %v, want 24", warm.Tank.Water.Temperature)
	}
	h.clock.Advance(20 * time.Hour)
	settled := h.bootstrap(guest.Token)
	if settled.Tank.Water.Temperature != 26 {
		t.Fatalf("temperature = %v, want the heater's limit of 26", settled.Tank.Water.Temperature)
	}
	if _, cool := agendaItem(settled, "temperature"); cool {
		t.Fatalf("agenda = %+v, want no temperature item at 26 °C", settled.Agenda)
	}
}

func TestWaterLog(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()

	// One automatic reading every three simulated hours, plus the one at the start.
	h.clock.Advance(7 * time.Hour)
	var readings []dto.WaterReading
	h.ok(http.MethodGet, "/tank/readings", guest.Token, nil, &readings)
	stamps := []string{}
	for _, reading := range readings {
		if reading.Source != "auto" {
			t.Fatalf("reading = %+v, want only automatic readings", reading)
		}
		stamps = append(stamps, reading.RecordedAt)
	}
	if strings.Join(stamps, " ") != "2026-03-02T09:00:00Z 2026-03-02T12:00:00Z 2026-03-02T15:00:00Z" {
		t.Fatalf("readings at %v", stamps)
	}

	h.ok(http.MethodGet, "/tank/readings?hours=2", guest.Token, nil, &readings)
	if len(readings) != 1 || readings[0].RecordedAt != "2026-03-02T15:00:00Z" {
		t.Fatalf("readings of the last 2 hours = %+v", readings)
	}

	h.fail(http.MethodGet, "/tank/readings?hours=1000", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/tank/readings?hours=abc", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/tank/readings?hours=-3", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
}
