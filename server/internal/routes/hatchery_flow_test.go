package route

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"server/internal/dto"
)

func TestBreedIncubateHatch(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern") // male guppy, female tetra
	previewPath := "/hatchery/preview?parent_a_id=" + itoa(pip.ID) + "&parent_b_id=" + itoa(fern.ID)
	pair := map[string]uint{"parent_a_id": pip.ID, "parent_b_id": fern.ID}

	// Juveniles cannot breed, and the preview says so for each of them.
	var preview dto.BreedPreview
	h.ok(http.MethodGet, previewPath, guest.Token, nil, &preview)
	if preview.CanBreed || len(preview.Reasons) != 2 || !hasText(preview.Reasons, "Pip is still a juvenile. Only adults can breed.") {
		t.Fatalf("preview = %+v", preview)
	}
	if preview.FeePearls != 30 || preview.IncubationMinutes != 45 {
		t.Fatalf("preview = %+v, want a 30 pearl fee and 45 minutes", preview)
	}
	refused := h.fail(http.MethodPost, "/hatchery/breed", guest.Token, pair, http.StatusConflict, "CANNOT_BREED")
	var reasons []string
	if err := json.Unmarshal(refused.Details, &reasons); err != nil || len(reasons) != 2 || refused.Message != reasons[0] {
		t.Fatalf("CANNOT_BREED details = %s, message %q", refused.Details, refused.Message)
	}

	// Grown up, they can.
	for _, id := range []uint{pip.ID, fern.ID} {
		h.setFish(id, map[string]any{"stage": "adult", "growth": 100})
	}
	h.ok(http.MethodGet, previewPath, guest.Token, nil, &preview)
	if !preview.CanBreed || len(preview.Reasons) != 0 {
		t.Fatalf("preview = %+v, want a pair that can breed", preview)
	}
	if len(preview.SpeciesOdds) != 2 || preview.SpeciesOdds[0].Chance != 0.5 || preview.SpeciesOdds[0].SpeciesName == "" {
		t.Fatalf("species odds = %+v, want the two parents' species at 50%% each", preview.SpeciesOdds)
	}
	// Two common parents: 94% common (42 + 42 + 10), 6% rare.
	if len(preview.RarityOdds) != 2 || preview.RarityOdds[0] != (dto.RarityOdds{Rarity: "common", Chance: 0.94}) || preview.RarityOdds[1].Rarity != "rare" {
		t.Fatalf("rarity odds = %+v", preview.RarityOdds)
	}

	bred := h.act(http.MethodPost, "/hatchery/breed", guest.Token, pair)
	if bred.Outcome.PearlsDelta != -30 || bred.Outcome.XPGain != 10 || bred.Outcome.EggID == nil || len(bred.Snapshot.Eggs) != 2 {
		t.Fatalf("outcome = %+v, eggs %+v", bred.Outcome, bred.Snapshot.Eggs)
	}
	egg := bred.Snapshot.Eggs[1]
	if egg.ID != *bred.Outcome.EggID || egg.Source != "breeding" || egg.Rarity == nil || egg.Ready || egg.SecondsRemaining != 2700 || egg.Progress != 0 {
		t.Fatalf("egg = %+v", egg)
	}
	if egg.MotherID == nil || *egg.MotherID != fern.ID || egg.FatherID == nil || *egg.FatherID != pip.ID {
		t.Fatalf("egg parents = %v / %v, want mother Fern and father Pip", egg.MotherID, egg.FatherID)
	}
	if egg.SpeciesCode != pip.SpeciesCode && egg.SpeciesCode != fern.SpeciesCode {
		t.Fatalf("egg species = %s, want one of the parents'", egg.SpeciesCode)
	}
	if egg.HatchAt != dto.Stamp(testStart.Add(45*time.Minute)) {
		t.Fatalf("egg hatches at %s", egg.HatchAt)
	}
	ready := dto.Stamp(testStart.Add(24 * time.Hour))
	for _, id := range []uint{pip.ID, fern.ID} {
		if parent := fishByID(t, bred.Snapshot, id); parent.BreedReadyAt == nil || *parent.BreedReadyAt != ready {
			t.Fatalf("%s rests until %v, want %s", parent.Name, parent.BreedReadyAt, ready)
		}
	}

	// Both parents rest for a day.
	again := h.fail(http.MethodPost, "/hatchery/breed", guest.Token, pair, http.StatusConflict, "CANNOT_BREED")
	if !strings.Contains(again.Message, "bred recently") {
		t.Fatalf("message = %q", again.Message)
	}

	// Incubation.
	hatchPath := "/hatchery/eggs/" + itoa(egg.ID) + "/hatch"
	early := h.fail(http.MethodPost, hatchPath, guest.Token, nil, http.StatusConflict, "EGG_NOT_READY")
	if !strings.Contains(early.Message, "45 minutes") {
		t.Fatalf("message = %q, want the remaining time", early.Message)
	}
	h.clock.Advance(30 * time.Minute)
	halfway := h.bootstrap(guest.Token)
	if got := halfway.Eggs[1]; got.Ready || got.SecondsRemaining != 900 || got.Progress != 66 {
		t.Fatalf("egg after 30 minutes = %+v", got)
	}
	if gift := halfway.Eggs[0]; !gift.Ready || gift.SecondsRemaining != 0 || gift.Progress != 100 {
		t.Fatalf("welcome egg after 30 minutes = %+v, want ready", gift)
	}
	if item, ok := agendaItem(halfway, "hatch"); !ok || item.EggID == nil || *item.EggID != halfway.Eggs[0].ID || item.Route != "hatchery" {
		t.Fatalf("agenda = %+v, want a hatch item for the welcome egg", halfway.Agenda)
	}
	h.fail(http.MethodPost, hatchPath, guest.Token, nil, http.StatusConflict, "EGG_NOT_READY")
	h.clock.Advance(15 * time.Minute)

	hatched := h.act(http.MethodPost, hatchPath, guest.Token, map[string]string{"name": "Bubbles"})
	if hatched.Outcome.FishID == nil || hatched.Outcome.EggID == nil || *hatched.Outcome.EggID != egg.ID || hatched.Outcome.XPGain != 15 {
		t.Fatalf("outcome = %+v", hatched.Outcome)
	}
	if !contains(hatched.Outcome.UnlockedAchievements, "New Life") || hatched.Outcome.PearlsDelta != 10 {
		t.Fatalf("the first hatch must unlock New Life for 10 pearls: %+v", hatched.Outcome)
	}
	fry := fishByID(t, hatched.Snapshot, *hatched.Outcome.FishID)
	if fry.Name != "Bubbles" || fry.Stage != "fry" || fry.Growth != 0 || fry.Generation != 1 || fry.Level != 1 || fry.Location != "tank" {
		t.Fatalf("fry = %+v", fry)
	}
	if fry.MotherID == nil || *fry.MotherID != fern.ID || fry.FatherID == nil || *fry.FatherID != pip.ID {
		t.Fatalf("fry parents = %v / %v", fry.MotherID, fry.FatherID)
	}
	if fry.SpeciesCode != egg.SpeciesCode || fry.Rarity != *egg.Rarity || fry.Chain.Status != "offchain" || fry.Fullness != 60 || fry.AgeDays != 0 {
		t.Fatalf("fry = %+v, egg %+v", fry, egg)
	}
	if fry.SizeCM >= fishByID(t, hatched.Snapshot, pip.ID).SizeCM {
		t.Fatalf("a fry of %.1f cm must be smaller than its father", fry.SizeCM)
	}
	if len(hatched.Snapshot.Eggs) != 1 || hatched.Snapshot.Tank.Population != 3 {
		t.Fatalf("after hatching: %d eggs, population %d", len(hatched.Snapshot.Eggs), hatched.Snapshot.Tank.Population)
	}
	if hatched.Outcome.Message != "Bubbles hatched: a "+fry.Rarity+" "+fry.SpeciesName+" fry." {
		t.Fatalf("message = %q", hatched.Outcome.Message)
	}

	// An egg hatches once.
	h.fail(http.MethodPost, hatchPath, guest.Token, nil, http.StatusNotFound, "NOT_FOUND")
	h.fail(http.MethodPost, "/hatchery/eggs/9999/hatch", guest.Token, nil, http.StatusNotFound, "NOT_FOUND")

	// The welcome egg gets a name from the game, and reveals its rarity.
	gift := h.act(http.MethodPost, "/hatchery/eggs/"+itoa(halfway.Eggs[0].ID)+"/hatch", guest.Token, nil)
	surprise := fishByID(t, gift.Snapshot, *gift.Outcome.FishID)
	if surprise.Name == "" || surprise.Generation != 0 || surprise.MotherID != nil || len(gift.Snapshot.Eggs) != 0 {
		t.Fatalf("gift fry = %+v", surprise)
	}

	// A parent and its child cannot breed; neither can a fish with itself.
	h.ok(http.MethodGet, "/hatchery/preview?parent_a_id="+itoa(fern.ID)+"&parent_b_id="+itoa(fry.ID), guest.Token, nil, &preview)
	if preview.CanBreed || !hasText(preview.Reasons, "Fern is Bubbles's parent.") || !hasText(preview.Reasons, "Bubbles is still a fry.") {
		t.Fatalf("reasons = %v", preview.Reasons)
	}
	h.ok(http.MethodGet, "/hatchery/preview?parent_a_id="+itoa(pip.ID)+"&parent_b_id="+itoa(pip.ID), guest.Token, nil, &preview)
	if preview.CanBreed || len(preview.Reasons) != 1 || !strings.Contains(preview.Reasons[0], "itself") {
		t.Fatalf("reasons = %v", preview.Reasons)
	}
	h.fail(http.MethodGet, "/hatchery/preview?parent_a_id="+itoa(pip.ID), guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/hatchery/preview?parent_a_id="+itoa(pip.ID)+"&parent_b_id=9999", guest.Token, nil, http.StatusNotFound, "NOT_FOUND")
	h.fail(http.MethodPost, "/hatchery/breed", guest.Token, map[string]uint{"parent_a_id": pip.ID}, http.StatusBadRequest, "VALIDATION_ERROR")

	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.EggsHatched != 2 || stats.FishOwned != 4 {
		t.Fatalf("stats = %+v", stats)
	}
}

func TestBreedingRules(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")
	for _, id := range []uint{pip.ID, fern.ID} {
		h.setFish(id, map[string]any{"stage": "adult", "growth": 100})
	}
	path := "/hatchery/preview?parent_a_id=" + itoa(pip.ID) + "&parent_b_id=" + itoa(fern.ID)
	reasons := func() []string {
		var preview dto.BreedPreview
		h.ok(http.MethodGet, path, guest.Token, nil, &preview)
		if preview.CanBreed != (len(preview.Reasons) == 0) {
			t.Fatalf("can_breed %v with reasons %v", preview.CanBreed, preview.Reasons)
		}
		return preview.Reasons
	}
	if got := reasons(); len(got) != 0 {
		t.Fatalf("reasons = %v, want none", got)
	}

	h.setFish(pip.ID, map[string]any{"health": 50, "fullness": 30, "disease": "fin_rot", "location": "quarantine"})
	h.setPlayer(guest.ID, map[string]any{"pearls": 10})
	got := reasons()
	for _, fragment := range []string{
		"Pip is in quarantine.", "Pip has fin rot.", "Pip's health is 50 and breeding needs at least 60.",
		"Pip is too hungry: its fullness is 30", "Breeding costs 30 pearls and you have 10 pearls.",
	} {
		if !hasText(got, fragment) {
			t.Fatalf("reasons = %v, want %q", got, fragment)
		}
	}

	// Two females.
	h.setFish(pip.ID, map[string]any{"health": 100, "fullness": 80, "disease": "", "location": "tank", "sex": "female"})
	h.setPlayer(guest.ID, map[string]any{"pearls": 500})
	if got := reasons(); len(got) != 1 || !strings.Contains(got[0], "both female") {
		t.Fatalf("reasons = %v", got)
	}
	h.setFish(pip.ID, map[string]any{"sex": "male"})

	// A full hatchery.
	h.act(http.MethodPost, "/shop/mystery_egg/purchase", guest.Token, map[string]int{"quantity": 3})
	if got := reasons(); len(got) != 1 || !strings.Contains(got[0], "hatchery holds 4 eggs") {
		t.Fatalf("reasons = %v", got)
	}
}

func TestHatchNeedsRoomInTheTank(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	for i := 0; i < 6; i++ {
		h.addFish(pip.ID, "Extra"+itoa(uint(i)), nil)
	}
	h.clock.Advance(30 * time.Minute)
	crowded := h.bootstrap(guest.Token)
	if crowded.Tank.Population != 8 {
		t.Fatalf("population = %d, want a full tank of 8", crowded.Tank.Population)
	}
	if item, _ := agendaItem(crowded, "hatch"); !strings.Contains(item.Detail, "make room first") {
		t.Fatalf("hatch item = %+v, want it to say the tank is full", item)
	}
	hatch := "/hatchery/eggs/" + itoa(crowded.Eggs[0].ID) + "/hatch"
	h.fail(http.MethodPost, hatch, guest.Token, nil, http.StatusConflict, "TANK_FULL")

	// Quarantine makes room.
	h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/move", guest.Token, map[string]string{"location": "quarantine"})
	h.fail(http.MethodPost, hatch, guest.Token, map[string]string{"name": strings.Repeat("n", 25)}, http.StatusBadRequest, "VALIDATION_ERROR")
	if hatched := h.act(http.MethodPost, hatch, guest.Token, nil); hatched.Snapshot.Tank.Population != 8 || len(hatched.Snapshot.Eggs) != 0 {
		t.Fatalf("after hatching: %+v", hatched.Snapshot.Tank)
	}
}

func TestFryGrowsUpWithGoodCare(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.clock.Advance(30 * time.Minute)
	egg := h.bootstrap(guest.Token).Eggs[0]
	hatched := h.act(http.MethodPost, "/hatchery/eggs/"+itoa(egg.ID)+"/hatch", guest.Token, map[string]string{"name": "Tiny"})
	fry := fishByID(t, hatched.Snapshot, *hatched.Outcome.FishID)
	feed := "/fish/" + itoa(fry.ID) + "/feed"

	// A fry loses 5 fullness an hour and only grows while it is fed: a meal every 4 hours.
	var latest dto.GameSnapshot
	for hour := 4; hour <= 24; hour += 4 {
		h.clock.Advance(4 * time.Hour)
		latest = h.act(http.MethodPost, feed, guest.Token, map[string]string{"food_code": "flakes"}).Snapshot
		if hour == 12 {
			if half := fishByID(t, latest, fry.ID); half.Stage != "fry" || half.Growth != 50 {
				t.Fatalf("after 12 hours: %+v, want a fry halfway to juvenile", half)
			}
		}
	}
	grown := fishByID(t, latest, fry.ID)
	if grown.Stage != "juvenile" || grown.Growth != 0 || grown.SizeCM <= fry.SizeCM {
		t.Fatalf("after 24 hours of care: %+v", grown)
	}
	// 25 XP for the new stage plus 5 for each of the 6 meals.
	if grown.XP != 25+6*5 {
		t.Fatalf("xp = %d, want 55", grown.XP)
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=growth", guest.Token, nil, &journal)
	if len(journal) != 1 || journal[0].Summary != "Tiny grew into a juvenile." || journal[0].XPDelta != 25 || journal[0].FishID == nil || *journal[0].FishID != fry.ID {
		t.Fatalf("growth journal = %+v", journal)
	}

	// A neglected fry stays a fry.
	h.setFish(fry.ID, map[string]any{"stage": "fry", "growth": 0, "fullness": 20})
	h.clock.Advance(30 * time.Hour)
	if stuck := fishByID(t, h.bootstrap(guest.Token), fry.ID); stuck.Stage != "fry" || stuck.Growth != 0 {
		t.Fatalf("a hungry fry grew: %+v", stuck)
	}
}
