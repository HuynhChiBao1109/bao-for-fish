package route

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"server/internal/dto"
	"server/internal/sim"
)

func TestFeedOverfeedAndOutOfStock(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip") // fullness 72
	feed := "/fish/" + itoa(pip.ID) + "/feed"

	// A hungry fish: fullness up, XP for the fish and the keeper, first achievement.
	fed := h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"})
	fish := fishByID(t, fed.Snapshot, pip.ID)
	if fish.Fullness != 97 || fish.XP != 5 || fish.LastFedAt == nil || *fish.LastFedAt != dto.Stamp(testStart) {
		t.Fatalf("after feeding: %+v", fish)
	}
	outcome := fed.Outcome
	if outcome.Message != "Pip ate a portion of Daily Flakes." || outcome.XPGain != 5 || outcome.LevelUp ||
		outcome.FishID == nil || *outcome.FishID != pip.ID || len(outcome.Warnings) != 0 {
		t.Fatalf("outcome = %+v", outcome)
	}
	if !contains(outcome.UnlockedAchievements, "First Meal") || outcome.PearlsDelta != 5 || fed.Snapshot.Player.Pearls != 155 {
		t.Fatalf("the first feeding must unlock First Meal for 5 pearls: %+v", outcome)
	}
	if quantity(fed.Snapshot, "flakes") != 19 || fed.Snapshot.Player.XP != 2 || fed.Snapshot.Player.StreakDays != 1 {
		t.Fatalf("flakes %d, keeper xp %d, streak %d", quantity(fed.Snapshot, "flakes"), fed.Snapshot.Player.XP, fed.Snapshot.Player.StreakDays)
	}
	if got := task(t, fed.Snapshot, "feed_three"); got.Progress != 1 || got.Completed {
		t.Fatalf("feed task = %+v", got)
	}

	// The same fish again: it is full, so the leftovers foul the water and nothing is earned.
	over := h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"})
	if !hasText(over.Outcome.Warnings, "already full") || over.Outcome.XPGain != 0 {
		t.Fatalf("overfeeding outcome = %+v", over.Outcome)
	}
	if over.Snapshot.Tank.Water.Ammonia != sim.OverfeedAmmonia || fishByID(t, over.Snapshot, pip.ID).Fullness != 100 {
		t.Fatalf("overfeeding must add %.2f ppm of ammonia: %+v", sim.OverfeedAmmonia, over.Snapshot.Tank.Water)
	}
	if quantity(over.Snapshot, "flakes") != 18 || task(t, over.Snapshot, "feed_three").Progress != 1 {
		t.Fatal("an overfed portion is used up but does not count toward the task")
	}

	// A fish that is nearly full eats without reward, and without harm.
	h.setFish(pip.ID, map[string]any{"fullness": 86})
	nibble := h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "pellets"})
	if !hasText(nibble.Outcome.Warnings, "not hungry") || nibble.Outcome.XPGain != 0 || nibble.Snapshot.Tank.Water.Ammonia != sim.OverfeedAmmonia {
		t.Fatalf("nibble outcome = %+v, water %+v", nibble.Outcome, nibble.Snapshot.Tank.Water)
	}

	// Food the keeper does not have.
	h.fail(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "bloodworms"}, http.StatusConflict, "OUT_OF_STOCK")
	h.setItem(guest.ID, "flakes", 0)
	failure := h.fail(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"}, http.StatusConflict, "OUT_OF_STOCK")
	if !strings.Contains(failure.Message, "Daily Flakes") {
		t.Fatalf("message = %q, want it to name the food", failure.Message)
	}

	// Bad requests.
	h.fail(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "ich_remedy"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, feed, guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/fish/abc/feed", guest.Token, map[string]string{"food_code": "pellets"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/fish/9999/feed", guest.Token, map[string]string{"food_code": "pellets"}, http.StatusNotFound, "NOT_FOUND")

	// Another keeper's fish is as good as missing.
	stranger := h.guest()
	h.fail(http.MethodPost, feed, stranger.Token, map[string]string{"food_code": "pellets"}, http.StatusNotFound, "NOT_FOUND")

	// A refused action changes nothing.
	after := h.bootstrap(guest.Token)
	if quantity(after, "pellets") != 5 || quantity(after, "flakes") != 0 {
		t.Fatalf("inventory changed by refused actions: %+v", after.Inventory)
	}
}

func TestOverfeedingCanCauseBloat(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.rolls = sim.FixedSource(0) }) // every chance hits
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	feed := "/fish/" + itoa(pip.ID) + "/feed"

	h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"})
	over := h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"})

	fish := fishByID(t, over.Snapshot, pip.ID)
	if fish.Disease == nil || *fish.Disease != "bloat" || fish.Condition != "sick" || fish.DiseaseSince == nil {
		t.Fatalf("fish = %+v, want bloat", fish)
	}
	if !hasText(over.Outcome.Warnings, "Epsom Salt Bath") {
		t.Fatalf("warnings = %v, want the cure to be named", over.Outcome.Warnings)
	}
	treat, ok := agendaItem(over.Snapshot, "treat")
	if !ok || treat.Route != "supplies" || !strings.Contains(treat.Detail, "Epsom Salt Bath") {
		t.Fatalf("agenda = %+v, want a treat item that sends the keeper to Supplies", over.Snapshot.Agenda)
	}
	if _, ok := agendaItem(over.Snapshot, "quarantine"); ok {
		t.Fatal("bloat is not contagious, so no quarantine advice")
	}
}

func TestFeedAll(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern") // 72 and 68

	// Only fish under 70 fullness are fed.
	first := h.act(http.MethodPost, "/tank/feed-all", guest.Token, map[string]string{"food_code": "flakes"})
	if first.Outcome.Message != "You fed 1 fish a portion of Daily Flakes each." || quantity(first.Snapshot, "flakes") != 19 {
		t.Fatalf("outcome = %+v", first.Outcome)
	}
	if fishByID(t, first.Snapshot, fern.ID).Fullness != 93 || fishByID(t, first.Snapshot, pip.ID).Fullness != 72 {
		t.Fatalf("fish = %+v", first.Snapshot.Fish)
	}
	if first.Outcome.FishID != nil {
		t.Fatal("feeding the whole tank is not about one fish")
	}

	h.fail(http.MethodPost, "/tank/feed-all", guest.Token, map[string]string{"food_code": "flakes"}, http.StatusConflict, "NOTHING_TO_FEED")

	// Ten hours later both are hungry: 72 − 35 = 37 and 93 − 35 = 58.
	h.clock.Advance(10 * time.Hour)
	h.fail(http.MethodPost, "/tank/feed-all", guest.Token, map[string]string{"food_code": "bloodworms"}, http.StatusConflict, "OUT_OF_STOCK")
	h.fail(http.MethodPost, "/tank/feed-all", guest.Token, map[string]string{"food_code": "castle"}, http.StatusBadRequest, "VALIDATION_ERROR")

	// With one portion left the hungriest fish gets it.
	h.setItem(guest.ID, "pellets", 1)
	short := h.act(http.MethodPost, "/tank/feed-all", guest.Token, map[string]string{"food_code": "pellets"})
	if !hasText(short.Outcome.Warnings, "You ran out of Sinking Pellets; 1 fish is still hungry.") {
		t.Fatalf("warnings = %v", short.Outcome.Warnings)
	}
	if fishByID(t, short.Snapshot, pip.ID).Fullness != 77 || fishByID(t, short.Snapshot, fern.ID).Fullness != 58 {
		t.Fatalf("fish = %+v", short.Snapshot.Fish)
	}
	if short.Outcome.XPGain != 5 || task(t, short.Snapshot, "feed_three").Progress != 2 {
		t.Fatalf("outcome = %+v", short.Outcome)
	}
}

func TestPlay(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip") // happiness 80, bond 10
	play := "/fish/" + itoa(pip.ID) + "/play"

	first := h.act(http.MethodPost, play, guest.Token, nil)
	fish := fishByID(t, first.Snapshot, pip.ID)
	if fish.Happiness != 92 || fish.Bond != 12 || fish.XP != 10 || fish.LastPlayedAt == nil {
		t.Fatalf("after playing: %+v", fish)
	}
	if first.Outcome.XPGain != 10 || task(t, first.Snapshot, "play_twice").Progress != 1 || first.Snapshot.Player.XP != 3 {
		t.Fatalf("outcome = %+v", first.Outcome)
	}

	// A tired fish still enjoys it, but earns nothing for 20 minutes.
	tired := h.act(http.MethodPost, play, guest.Token, nil)
	fish = fishByID(t, tired.Snapshot, pip.ID)
	if tired.Outcome.XPGain != 0 || !strings.Contains(tired.Outcome.Message, "20 minutes") || fish.Happiness != 100 || fish.XP != 10 {
		t.Fatalf("tired outcome = %+v, fish %+v", tired.Outcome, fish)
	}
	if task(t, tired.Snapshot, "play_twice").Progress != 1 {
		t.Fatal("a tired play must not count toward the task")
	}

	h.clock.Advance(20 * time.Minute)
	rested := h.act(http.MethodPost, play, guest.Token, nil)
	if rested.Outcome.XPGain != 10 || !task(t, rested.Snapshot, "play_twice").Completed {
		t.Fatalf("rested outcome = %+v", rested.Outcome)
	}
}

func TestTreatAndQuarantine(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")
	h.setPlayer(guest.ID, map[string]any{"pearls": 500})
	h.setFish(pip.ID, map[string]any{"disease": "ich", "disease_since": testStart, "health": 70})

	sick := h.bootstrap(guest.Token)
	fish := fishByID(t, sick, pip.ID)
	if fish.Condition != "sick" || fish.Disease == nil || *fish.Disease != "ich" || fish.DiseaseSince == nil {
		t.Fatalf("fish = %+v", fish)
	}
	treat, _ := agendaItem(sick, "treat")
	isolate, hasIsolate := agendaItem(sick, "quarantine")
	if treat.Route != "supplies" || !hasIsolate || isolate.FishID == nil || *isolate.FishID != pip.ID {
		t.Fatalf("agenda = %+v, want treat (buy medicine) and quarantine items", sick.Agenda)
	}

	treatPath := "/fish/" + itoa(pip.ID) + "/treat"
	movePath := "/fish/" + itoa(pip.ID) + "/move"

	h.fail(http.MethodPost, treatPath, guest.Token, map[string]string{"medicine_code": "ich_remedy"}, http.StatusConflict, "OUT_OF_STOCK")
	h.act(http.MethodPost, "/shop/ich_remedy/purchase", guest.Token, nil)
	h.act(http.MethodPost, "/shop/fin_tonic/purchase", guest.Token, nil)

	mismatch := h.fail(http.MethodPost, treatPath, guest.Token, map[string]string{"medicine_code": "fin_tonic"}, http.StatusConflict, "MEDICINE_MISMATCH")
	if !strings.Contains(mismatch.Message, "Ich Remedy") {
		t.Fatalf("message = %q, want it to name the right medicine", mismatch.Message)
	}
	h.fail(http.MethodPost, "/fish/"+itoa(fern.ID)+"/treat", guest.Token, map[string]string{"medicine_code": "ich_remedy"}, http.StatusConflict, "FISH_NOT_SICK")
	h.fail(http.MethodPost, treatPath, guest.Token, map[string]string{"medicine_code": "flakes"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, treatPath, guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")

	// Quarantine first, so it cannot spread.
	moved := h.act(http.MethodPost, movePath, guest.Token, map[string]string{"location": "quarantine"})
	if fishByID(t, moved.Snapshot, pip.ID).Location != "quarantine" || moved.Snapshot.Tank.Population != 1 {
		t.Fatalf("after the move: %+v", moved.Snapshot.Tank)
	}
	if _, still := agendaItem(moved.Snapshot, "quarantine"); still {
		t.Fatal("no quarantine advice for a fish that is already isolated")
	}
	if item, _ := agendaItem(moved.Snapshot, "treat"); item.Route != "fish" || !strings.Contains(item.Detail, "2 doses") {
		t.Fatalf("treat item = %+v, want it to point at the fish now that the medicine is owned", item)
	}
	h.fail(http.MethodPost, movePath, guest.Token, map[string]string{"location": "quarantine"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, movePath, guest.Token, map[string]string{"location": "market"}, http.StatusBadRequest, "VALIDATION_ERROR")

	cured := h.act(http.MethodPost, treatPath, guest.Token, map[string]string{"medicine_code": "ich_remedy"})
	fish = fishByID(t, cured.Snapshot, pip.ID)
	if fish.Disease != nil || fish.DiseaseSince != nil || fish.Health != 85 || fish.Condition == "sick" {
		t.Fatalf("after the cure: %+v", fish)
	}
	if cured.Outcome.XPGain != 10 || quantity(cured.Snapshot, "ich_remedy") != 1 || quantity(cured.Snapshot, "fin_tonic") != 2 {
		t.Fatalf("outcome = %+v", cured.Outcome)
	}
	if cured.Outcome.Message != "Pip took the Ich Remedy and is cured of ich." {
		t.Fatalf("message = %q", cured.Outcome.Message)
	}

	back := h.act(http.MethodPost, movePath, guest.Token, map[string]string{"location": "tank"})
	if fishByID(t, back.Snapshot, pip.ID).Location != "tank" || back.Snapshot.Tank.Population != 2 {
		t.Fatalf("after moving back: %+v", back.Snapshot.Tank)
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?fish_id="+itoa(pip.ID), guest.Token, nil, &journal)
	kinds := []string{}
	for _, entry := range journal {
		kinds = append(kinds, entry.Kind)
	}
	for _, kind := range []string{"treat", "recovery", "move"} {
		if !contains(kinds, kind) {
			t.Fatalf("journal of Pip = %v, want a %s entry", kinds, kind)
		}
	}

	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.Treatments != 1 {
		t.Fatalf("treatments = %d, want 1", stats.Treatments)
	}
}

func TestQuarantineAndTankLimits(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")
	third := h.addFish(pip.ID, "Third", nil)

	h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/move", guest.Token, map[string]string{"location": "quarantine"})
	h.act(http.MethodPost, "/fish/"+itoa(fern.ID)+"/move", guest.Token, map[string]string{"location": "quarantine"})
	h.fail(http.MethodPost, "/fish/"+itoa(third)+"/move", guest.Token, map[string]string{"location": "quarantine"}, http.StatusConflict, "QUARANTINE_FULL")

	// Fill the display tank (a standard tank holds 8), then try to move one back.
	for i := 0; i < 7; i++ {
		h.addFish(third, "Extra"+itoa(uint(i)), nil)
	}
	full := h.bootstrap(guest.Token)
	if full.Tank.Population != 8 || full.Tank.Capacity != 8 {
		t.Fatalf("tank = %+v, want 8 of 8", full.Tank)
	}
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/move", guest.Token, map[string]string{"location": "tank"}, http.StatusConflict, "TANK_FULL")
}

func TestDiseaseSpreadsDuringTheTick(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.rolls = sim.FixedSource(0) }) // every chance hits
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")
	h.setFish(pip.ID, map[string]any{"disease": "ich", "disease_since": testStart})

	// The next 6-hour check is at 12:00; it is 09:00.
	h.clock.Advance(2 * time.Hour)
	if fishByID(t, h.bootstrap(guest.Token), fern.ID).Disease != nil {
		t.Fatal("nothing spreads before the 6-hour check")
	}
	h.clock.Advance(2 * time.Hour)
	later := h.bootstrap(guest.Token)
	caught := fishByID(t, later, fern.ID)
	if caught.Disease == nil || *caught.Disease != "ich" || caught.DiseaseSince == nil || *caught.DiseaseSince != "2026-03-02T12:00:00Z" {
		t.Fatalf("Fern = %+v, want ich since the 12:00 check", caught)
	}
	if carrier := fishByID(t, later, pip.ID); carrier.Health != 90 {
		t.Fatalf("Pip's health = %d, want 100 − 2.5 × 4 hours", carrier.Health)
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=disease", guest.Token, nil, &journal)
	if len(journal) != 1 || journal[0].Summary != "Fern caught ich from a tank mate." || journal[0].CreatedAt != "2026-03-02T12:00:00Z" {
		t.Fatalf("journal = %+v", journal)
	}
}

func TestColdWaterMakesTropicalFishIll(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.rolls = sim.FixedSource(0) })
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	// A betta needs 24–30 °C; the unheated starter tank sits at 22 °C.
	h.setFish(pip.ID, map[string]any{"species_code": "firetail_betta", "species": "Firetail Betta"})

	now := h.bootstrap(guest.Token)
	cold, ok := agendaItem(now, "temperature")
	if !ok || cold.Severity != "warn" || cold.Route != "supplies" || !strings.Contains(cold.Title, "too cold for Pip") || !strings.Contains(cold.Detail, "Buy a heater") {
		t.Fatalf("agenda = %+v, want a cold-water warning that sends the keeper to Supplies", now.Agenda)
	}

	h.clock.Advance(3 * time.Hour) // past the 12:00 check
	fish := fishByID(t, h.bootstrap(guest.Token), pip.ID)
	if fish.Disease == nil || *fish.Disease != "ich" {
		t.Fatalf("fish = %+v, want ich from the cold", fish)
	}
}

func TestRenameFishAndKeeper(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	path := "/fish/" + itoa(pip.ID)

	renamed := h.act(http.MethodPatch, path, guest.Token, map[string]string{"name": "  Sir   Bubbles "})
	if fishByID(t, renamed.Snapshot, pip.ID).Name != "Sir Bubbles" || renamed.Outcome.Message != "Pip is now called Sir Bubbles." {
		t.Fatalf("outcome = %+v", renamed.Outcome)
	}
	h.fail(http.MethodPatch, path, guest.Token, map[string]string{"name": strings.Repeat("x", 25)}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, path, guest.Token, map[string]string{"name": "   "}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, path, guest.Token, map[string]string{}, http.StatusBadRequest, "VALIDATION_ERROR")
	// 24 characters, counted as characters and not bytes.
	h.act(http.MethodPatch, path, guest.Token, map[string]string{"name": strings.Repeat("é", 24)})

	keeper := h.act(http.MethodPatch, "/player", guest.Token, map[string]string{"display_name": "Marina"})
	if keeper.Snapshot.Player.DisplayName != "Marina" {
		t.Fatalf("player = %+v", keeper.Snapshot.Player)
	}
	h.fail(http.MethodPatch, "/player", guest.Token, map[string]string{"display_name": "M"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPatch, "/player", guest.Token, map[string]string{"display_name": strings.Repeat("m", 41)}, http.StatusBadRequest, "VALIDATION_ERROR")
}

func TestLazyTickAndTheCatchUpCap(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip") // fullness 72, happiness 80

	// Five hours: 72 − 3.5 × 5 = 54.5; happiness 80 − 1.2 × 0.9 × 5 = 74.6 with the hoop.
	h.clock.Advance(5 * time.Hour)
	later := h.bootstrap(guest.Token)
	fish := fishByID(t, later, pip.ID)
	if fish.Fullness != 55 && fish.Fullness != 54 || fish.Happiness != 75 {
		t.Fatalf("after 5 hours: fullness %d happiness %d", fish.Fullness, fish.Happiness)
	}
	if later.ServerTime != dto.Stamp(testStart.Add(5*time.Hour)) {
		t.Fatalf("server time = %s", later.ServerTime)
	}
	// Reading twice does not simulate twice.
	if again := fishByID(t, h.bootstrap(guest.Token), pip.ID); again.Fullness != fish.Fullness || again.Happiness != fish.Happiness {
		t.Fatalf("a second read changed the fish: %+v", again)
	}

	// A refused action rolls the tick back; the next request replays it identically.
	h.clock.Advance(2 * time.Hour)
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/feed", guest.Token, map[string]string{"food_code": "bloodworms"}, http.StatusConflict, "OUT_OF_STOCK")
	if replay := fishByID(t, h.bootstrap(guest.Token), pip.ID); replay.Fullness != 48 && replay.Fullness != 47 {
		t.Fatalf("after 7 hours: fullness %d, want about 47.5", replay.Fullness)
	}

	// A month away is played as 72 hours: hungry, weakened, alive.
	h.clock.Advance(20 * 24 * time.Hour)
	back := h.bootstrap(guest.Token)
	for _, fish := range back.Fish {
		if fish.Fullness != 0 {
			t.Fatalf("%s: fullness %d, want 0 after a long absence", fish.Name, fish.Fullness)
		}
		if fish.Health < 20 || fish.Health > 60 {
			t.Fatalf("%s: health %d, want a weakened fish that can still be saved", fish.Name, fish.Health)
		}
	}
	if kinds := agendaKinds(back); !contains(kinds, "feed:urgent") || kinds[0] != "feed:urgent" {
		t.Fatalf("agenda = %v, want starving fish first", kinds)
	}
	if back.Tank.Equipment.FilterCondition > 60 {
		t.Fatalf("filter condition = %d, want a worn filter", back.Tank.Equipment.FilterCondition)
	}
}
