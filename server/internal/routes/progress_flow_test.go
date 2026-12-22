package route

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/middleware"
	"server/internal/service"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

func TestDailyTasksAndClaim(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")

	codes := []string{}
	for _, item := range guest.Snapshot.DailyTasks {
		codes = append(codes, item.Code)
		if item.Progress != 0 || item.Completed || item.Claimed || item.Title == "" {
			t.Fatalf("fresh task = %+v", item)
		}
	}
	if strings.Join(codes, ",") != "feed_three,play_twice,test_water,maintain_water" {
		t.Fatalf("daily tasks = %v", codes)
	}
	h.fail(http.MethodPost, "/daily-tasks/claim", guest.Token, nil, http.StatusConflict, "NOTHING_TO_CLAIM")

	// A day's routine.
	feed := func(id uint) dto.Mutation {
		return h.act(http.MethodPost, "/fish/"+itoa(id)+"/feed", guest.Token, map[string]string{"food_code": "flakes"})
	}
	feed(pip.ID)
	feed(fern.ID)
	h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", guest.Token, nil)
	h.act(http.MethodPost, "/fish/"+itoa(fern.ID)+"/play", guest.Token, nil)
	h.act(http.MethodPost, "/tank/test-water", guest.Token, nil)
	h.clock.Advance(6 * time.Hour)
	halfway := feed(pip.ID).Snapshot
	if got := task(t, halfway, "feed_three"); !got.Completed || got.Progress != 3 || got.Claimed {
		t.Fatalf("feed task = %+v", got)
	}

	claim, ok := agendaItem(halfway, "claim")
	if !ok || claim.Route != "logbook" || claim.Detail != "You finished 3 daily tasks worth 13 pearls. Claim them in the logbook." {
		t.Fatalf("agenda = %+v, want a claim item", halfway.Agenda)
	}

	before := halfway.Player.Pearls
	claimed := h.act(http.MethodPost, "/daily-tasks/claim", guest.Token, nil)
	if claimed.Outcome.PearlsDelta != 13 || claimed.Snapshot.Player.Pearls != before+13 || claimed.Outcome.Message != "You collected 13 pearls for 3 daily tasks." {
		t.Fatalf("outcome = %+v", claimed.Outcome)
	}
	for _, code := range []string{"feed_three", "play_twice", "test_water"} {
		if got := task(t, claimed.Snapshot, code); !got.Claimed {
			t.Fatalf("%s = %+v, want claimed", code, got)
		}
	}
	if got := task(t, claimed.Snapshot, "maintain_water"); got.Completed || got.Claimed {
		t.Fatalf("maintain_water = %+v, want untouched", got)
	}
	if _, still := agendaItem(claimed.Snapshot, "claim"); still {
		t.Fatal("the claim item must leave the agenda")
	}
	h.fail(http.MethodPost, "/daily-tasks/claim", guest.Token, nil, http.StatusConflict, "NOTHING_TO_CLAIM")

	// The last task is finished late and left unclaimed overnight.
	h.act(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 25})
	h.clock.Advance(18 * time.Hour) // 09:00 the next day

	tomorrow := h.bootstrap(guest.Token)
	for _, item := range tomorrow.DailyTasks {
		if item.Progress != 0 || item.Completed || item.Claimed {
			t.Fatalf("a new day must start with fresh tasks: %+v", item)
		}
	}
	if claim, ok := agendaItem(tomorrow, "claim"); !ok || !strings.Contains(claim.Detail, "1 daily task worth 7 pearls") {
		t.Fatalf("agenda = %+v, want yesterday's reward still waiting", tomorrow.Agenda)
	}
	late := h.act(http.MethodPost, "/daily-tasks/claim", guest.Token, nil)
	if late.Outcome.PearlsDelta != 7 {
		t.Fatalf("late claim paid %d pearls, want 7", late.Outcome.PearlsDelta)
	}

	var rewards []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=reward", guest.Token, nil, &rewards)
	if len(rewards) != 3 || rewards[0].PearlsDelta != 7 || rewards[1].PearlsDelta != 13 {
		t.Fatalf("reward journal = %+v, want two claims and the welcome egg", rewards)
	}
}

func TestStreak(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	play := "/fish/" + itoa(pip.ID) + "/play"
	if guest.Snapshot.Player.StreakDays != 0 {
		t.Fatalf("streak = %d, want 0 before any care", guest.Snapshot.Player.StreakDays)
	}

	var last dto.Mutation
	for day := 1; day <= 7; day++ {
		last = h.act(http.MethodPost, play, guest.Token, nil)
		if last.Snapshot.Player.StreakDays != day {
			t.Fatalf("day %d: streak = %d", day, last.Snapshot.Player.StreakDays)
		}
		// A second action on the same day does not count twice.
		if again := h.act(http.MethodPost, play, guest.Token, nil); again.Snapshot.Player.StreakDays != day {
			t.Fatalf("day %d: streak after a second action = %d", day, again.Snapshot.Player.StreakDays)
		}
		if day < 7 {
			if len(last.Outcome.UnlockedAchievements) != 0 {
				t.Fatalf("day %d unlocked %v", day, last.Outcome.UnlockedAchievements)
			}
			h.clock.Advance(24 * time.Hour)
		}
	}
	if !contains(last.Outcome.UnlockedAchievements, "Steady Hands") || last.Outcome.PearlsDelta != 40 {
		t.Fatalf("day 7 must unlock Steady Hands for 40 pearls: %+v", last.Outcome)
	}

	// Looking in without caring keeps the streak for one more day, then it breaks.
	h.clock.Advance(24 * time.Hour)
	if got := h.bootstrap(guest.Token).Player.StreakDays; got != 7 {
		t.Fatalf("streak the day after = %d, want 7 (today is not over)", got)
	}
	h.clock.Advance(24 * time.Hour)
	if got := h.bootstrap(guest.Token).Player.StreakDays; got != 0 {
		t.Fatalf("streak after a missed day = %d, want 0", got)
	}
	restart := h.act(http.MethodPost, play, guest.Token, nil)
	if restart.Snapshot.Player.StreakDays != 1 {
		t.Fatalf("streak after starting again = %d, want 1", restart.Snapshot.Player.StreakDays)
	}

	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.StreakDays != 1 || stats.BestStreakDays != 7 || stats.DaysKeeping != 9 {
		t.Fatalf("stats = %+v", stats)
	}
}

func TestAchievements(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")

	list := func() map[string]dto.Achievement {
		var achievements []dto.Achievement
		h.ok(http.MethodGet, "/achievements", guest.Token, nil, &achievements)
		if len(achievements) != 12 {
			t.Fatalf("achievements = %d, want 12", len(achievements))
		}
		byCode := map[string]dto.Achievement{}
		for _, achievement := range achievements {
			if achievement.Title == "" || achievement.Description == "" || achievement.RewardPearls <= 0 || achievement.Target <= 0 {
				t.Fatalf("achievement = %+v", achievement)
			}
			if achievement.Unlocked != (achievement.UnlockedAt != nil) || achievement.Progress > achievement.Target {
				t.Fatalf("achievement = %+v", achievement)
			}
			byCode[achievement.Code] = achievement
		}
		return byCode
	}

	fresh := list()
	for _, code := range []string{
		"first_feeding", "feedings_50", "first_water_change", "water_changes_10", "pristine_tests_5", "first_hatch",
		"hatches_5", "species_6", "cures_3", "streak_7", "first_sale", "first_mint",
	} {
		achievement, ok := fresh[code]
		if !ok || achievement.Unlocked {
			t.Fatalf("%s = %+v, want it listed and locked", code, achievement)
		}
	}
	if fresh["species_6"].Progress != 2 || fresh["feedings_50"].Progress != 0 {
		t.Fatalf("progress = %+v", fresh)
	}

	fed := h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/feed", guest.Token, map[string]string{"food_code": "flakes"})
	if len(fed.Outcome.UnlockedAchievements) != 1 || fed.Outcome.UnlockedAchievements[0] != "First Meal" {
		t.Fatalf("unlocked = %v", fed.Outcome.UnlockedAchievements)
	}
	after := list()
	if first := after["first_feeding"]; !first.Unlocked || *first.UnlockedAt != dto.Stamp(testStart) || first.Progress != 1 {
		t.Fatalf("first_feeding = %+v", first)
	}
	if after["feedings_50"].Progress != 1 || after["feedings_50"].Unlocked {
		t.Fatalf("feedings_50 = %+v", after["feedings_50"])
	}

	// An achievement pays once.
	h.setFish(pip.ID, map[string]any{"fullness": 10})
	if again := h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/feed", guest.Token, map[string]string{"food_code": "flakes"}); len(again.Outcome.UnlockedAchievements) != 0 || again.Outcome.PearlsDelta != 0 {
		t.Fatalf("second feeding: %+v", again.Outcome)
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=achievement", guest.Token, nil, &journal)
	if len(journal) != 1 || journal[0].Summary != "Achievement unlocked: First Meal. You earned 5 pearls." || journal[0].PearlsDelta != 5 {
		t.Fatalf("achievement journal = %+v", journal)
	}

	// Three cures.
	h.setItem(guest.ID, "epsom_salt", 3)
	var cured dto.Mutation
	for i := 0; i < 3; i++ {
		h.setFish(pip.ID, map[string]any{"disease": "bloat", "disease_since": testStart})
		cured = h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/treat", guest.Token, map[string]string{"medicine_code": "epsom_salt"})
	}
	if !contains(cured.Outcome.UnlockedAchievements, "Fish Doctor") || cured.Outcome.PearlsDelta != 20 {
		t.Fatalf("third cure: %+v", cured.Outcome)
	}

	// Six species at home.
	for i, species := range []struct{ code, name string }{
		{"firetail_betta", "Firetail Betta"}, {"azurefin_angelfish", "Azurefin Angelfish"},
		{"moonlit_goldfish", "Moonlit Goldfish"}, {"pearl_discus", "Pearl Discus"},
	} {
		h.addFish(pip.ID, "Guest"+itoa(uint(i)), map[string]any{"species_code": species.code, "species": species.name, "location": "quarantine"})
	}
	curator := h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", guest.Token, nil)
	if !contains(curator.Outcome.UnlockedAchievements, "Curator") {
		t.Fatalf("six species must unlock Curator: %+v", curator.Outcome)
	}
}

func TestMintHelpersForTheBlockchainWork(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")

	// A guest has no wallet: chain features answer WALLET_REQUIRED.
	_, err := h.game.Mutate(t.Context(), guest.ID, func(w *service.World) error { return w.RequireWallet() })
	if !errors.Is(err, apperror.ErrWalletRequired) {
		t.Fatalf("RequireWallet for a guest = %v, want WALLET_REQUIRED", err)
	}

	owner, _ := h.walletSignIn(newWallet(t), guest.Token)
	minted, err := h.game.Mutate(t.Context(), owner.ID, func(w *service.World) error {
		if err := w.RequireWallet(); err != nil {
			return err
		}
		fish, err := w.FishByID(pip.ID)
		if err != nil {
			return err
		}
		fish.ChainStatus, fish.ChainTokenID = "minted", "1"
		w.RecordMint(fish)
		w.Say("%s is minted.", fish.Name)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if !contains(minted.Outcome.UnlockedAchievements, "On the Record") || minted.Outcome.PearlsDelta != 25 || minted.Outcome.FishID == nil {
		t.Fatalf("outcome = %+v, want the first-mint achievement", minted.Outcome)
	}
	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", owner.Token, nil, &stats)
	if stats.FishMinted != 1 {
		t.Fatalf("fish minted = %d, want 1", stats.FishMinted)
	}
	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=mint", owner.Token, nil, &journal)
	if len(journal) != 1 || journal[0].Summary != "Pip was minted as an NFT." {
		t.Fatalf("mint journal = %+v", journal)
	}
}

func TestWalletOnlyRoutesTurnGuestsAway(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	owner, _ := h.walletSignIn(newWallet(t), "")

	// The way a blockchain route is protected.
	router := gin.New()
	router.POST("/mint", middleware.RequireAuth(h.game), middleware.RequireWalletKeeper(), func(c *gin.Context) {
		response.OK(c, gin.H{"player_id": middleware.PlayerID(c), "wallet": middleware.Player(c).PublicWallet()})
	})
	call := func(token string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/mint", nil)
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, request)
		return recorder
	}

	if got := call(""); got.Code != http.StatusUnauthorized || !strings.Contains(got.Body.String(), `"code":"UNAUTHORIZED"`) {
		t.Fatalf("no token: %d %s", got.Code, got.Body)
	}
	if got := call(guest.Token); got.Code != http.StatusForbidden || !strings.Contains(got.Body.String(), `"code":"WALLET_REQUIRED"`) {
		t.Fatalf("guest: %d %s", got.Code, got.Body)
	}
	if got := call(owner.Token); got.Code != http.StatusOK || !strings.Contains(got.Body.String(), owner.Snapshot.Player.WalletAddress) {
		t.Fatalf("wallet keeper: %d %s", got.Code, got.Body)
	}
}

func TestAgenda(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")

	// A new keeper: test the water, and the unheated tank is a little cool.
	if kinds := agendaKinds(guest.Snapshot); strings.Join(kinds, " ") != "water_test:info temperature:info" {
		t.Fatalf("agenda of a new keeper = %v", kinds)
	}
	cool, _ := agendaItem(guest.Snapshot, "temperature")
	if cool.Title != "The water is on the cool side" || cool.Route != "supplies" || !strings.Contains(cool.Detail, "22.0 °C") {
		t.Fatalf("temperature item = %+v", cool)
	}
	for _, item := range guest.Snapshot.Agenda {
		if item.ID == "" || item.Title == "" || !strings.HasSuffix(item.Detail, ".") {
			t.Fatalf("agenda item = %+v, want an id, a title and a finished sentence", item)
		}
	}

	// Twelve hours on: both fish are hungry (72 − 42 = 30, 68 − 42 = 26) and the egg is ready.
	h.clock.Advance(12 * time.Hour)
	hungry := h.bootstrap(guest.Token)
	if kinds := agendaKinds(hungry); strings.Join(kinds, " ") != "feed:warn feed:warn water_test:info temperature:info hatch:info" {
		t.Fatalf("agenda after 12 hours = %v", kinds)
	}
	first := hungry.Agenda[0]
	if first.ID != "feed:"+itoa(pip.ID) || first.FishID == nil || *first.FishID != pip.ID || first.Route != "fish" || first.Title != "Pip is hungry" {
		t.Fatalf("feed item = %+v", first)
	}
	if got := fishByID(t, hungry, pip.ID).Condition; got != "hungry" {
		t.Fatalf("Pip's condition = %s, want hungry", got)
	}

	// Six more hours and they are starving: urgent, and on top.
	h.clock.Advance(6 * time.Hour)
	starving := h.bootstrap(guest.Token)
	if kinds := agendaKinds(starving); kinds[0] != "feed:urgent" || kinds[1] != "feed:urgent" {
		t.Fatalf("agenda after 18 hours = %v", kinds)
	}
	if starving.Agenda[0].Title != "Pip is starving" {
		t.Fatalf("feed item = %+v", starving.Agenda[0])
	}

	// Out of food.
	h.setItem(guest.ID, "flakes", 3)
	h.setItem(guest.ID, "pellets", 0)
	if item, ok := agendaItem(h.bootstrap(guest.Token), "restock"); !ok || item.Severity != "info" || item.Detail != "You have 3 portions left for 2 fish." || item.Route != "supplies" {
		t.Fatalf("restock item = %+v", item)
	}
	h.setItem(guest.ID, "flakes", 0)
	if item, _ := agendaItem(h.bootstrap(guest.Token), "restock"); item.Severity != "warn" || item.Title != "You are out of fish food" {
		t.Fatalf("restock item = %+v", item)
	}

	// Nitrate creeping up, then far too high.
	h.setTank(guest.ID, map[string]any{"nitrate": 26})
	if item, _ := agendaItem(h.bootstrap(guest.Token), "water_change"); item.Severity != "info" || item.Title != "A water change is due" {
		t.Fatalf("water_change item = %+v", item)
	}
	h.setTank(guest.ID, map[string]any{"nitrate": 48})
	if item, _ := agendaItem(h.bootstrap(guest.Token), "water_change"); item.Severity != "warn" || !strings.Contains(item.Detail, "Nitrate is at 48.0 ppm") {
		t.Fatalf("water_change item = %+v", item)
	}
	h.setTank(guest.ID, map[string]any{"nitrate": 5, "clarity": 45})
	if item, _ := agendaItem(h.bootstrap(guest.Token), "water_change"); item.Severity != "warn" || item.Title != "The water is cloudy" {
		t.Fatalf("water_change item = %+v", item)
	}
	h.setTank(guest.ID, map[string]any{"clarity": 100})

	// Two koi in a 60-litre tank: overstocked, and the oxygen is no longer ideal.
	koi := map[string]any{"species_code": "coral_koi", "species": "Coral Koi", "stage": "adult", "growth": 100}
	h.addFish(fern.ID, "Goliath", koi)
	h.addFish(fern.ID, "Titan", koi)
	if air, ok := agendaItem(h.bootstrap(guest.Token), "oxygen"); !ok || air.Severity != "info" || air.Title != "Oxygen could be higher" {
		t.Fatalf("oxygen item with two koi = %+v", air)
	}
	// A third one and the fish are short of air.
	h.addFish(fern.ID, "Atlas", koi)
	crowded := h.bootstrap(guest.Token)
	if crowded.Tank.Bioload <= 100 {
		t.Fatalf("bioload = %d, want more than 100", crowded.Tank.Bioload)
	}
	over, ok := agendaItem(crowded, "overstocked")
	if !ok || over.Severity != "warn" || over.Route != "supplies" || !strings.Contains(over.Detail, itoa(uint(crowded.Tank.Bioload))+"%") {
		t.Fatalf("agenda = %+v, want an overstocked warning with the bioload", crowded.Agenda)
	}
	air, ok := agendaItem(crowded, "oxygen")
	if !ok || air.Severity != "warn" || air.Route != "supplies" || !strings.Contains(air.Detail, "Air Stone") {
		t.Fatalf("agenda = %+v, want a low-oxygen warning that names the air stone", crowded.Agenda)
	}

	// Urgent items come first, then warnings, then information.
	rank := map[string]int{"urgent": 0, "warn": 1, "info": 2}
	for i := 1; i < len(crowded.Agenda); i++ {
		if rank[crowded.Agenda[i].Severity] < rank[crowded.Agenda[i-1].Severity] {
			t.Fatalf("agenda is not sorted by urgency: %v", agendaKinds(crowded))
		}
	}
}

func TestJournalPagingAndFilters(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	pip, fern := fishNamed(t, guest.Snapshot, "Pip"), fishNamed(t, guest.Snapshot, "Fern")
	for i := 0; i < 3; i++ {
		h.clock.Advance(time.Hour)
		h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", guest.Token, nil)
		h.act(http.MethodPost, "/fish/"+itoa(fern.ID)+"/play", guest.Token, nil)
	}

	var all []dto.JournalEntry
	h.ok(http.MethodGet, "/journal", guest.Token, nil, &all)
	// 3 starter entries (two arrivals and the welcome egg) and 6 plays.
	if len(all) != 9 || all[0].Kind != "play" || all[0].FishName != "Fern" || all[0].XPDelta != 10 || all[0].CreatedAt != dto.Stamp(testStart.Add(3*time.Hour)) {
		t.Fatalf("journal = %+v", all)
	}
	for i := 1; i < len(all); i++ {
		if all[i].ID >= all[i-1].ID {
			t.Fatal("the journal must be newest first")
		}
	}

	var page []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?limit=4", guest.Token, nil, &page)
	if len(page) != 4 || page[3].ID != all[3].ID {
		t.Fatalf("first page = %+v", page)
	}
	h.ok(http.MethodGet, "/journal?limit=4&before_id="+itoa(page[3].ID), guest.Token, nil, &page)
	if len(page) != 4 || page[0].ID != all[4].ID {
		t.Fatalf("second page = %+v", page)
	}

	h.ok(http.MethodGet, "/journal?fish_id="+itoa(pip.ID)+"&kind=play", guest.Token, nil, &page)
	if len(page) != 3 {
		t.Fatalf("Pip's plays = %+v", page)
	}
	for _, entry := range page {
		if entry.FishID == nil || *entry.FishID != pip.ID || entry.Kind != "play" || entry.Summary != "You played with Pip." {
			t.Fatalf("entry = %+v", entry)
		}
	}
	h.ok(http.MethodGet, "/journal?kind=adoption", guest.Token, nil, &page)
	if len(page) != 2 {
		t.Fatalf("arrivals = %+v", page)
	}

	// Another keeper's logbook is their own.
	stranger := h.guest()
	h.ok(http.MethodGet, "/journal?fish_id="+itoa(pip.ID), stranger.Token, nil, &page)
	if len(page) != 0 {
		t.Fatalf("a stranger read Pip's journal: %+v", page)
	}

	h.fail(http.MethodGet, "/journal?kind=gossip", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/journal?limit=0", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/journal?limit=101", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/journal?before_id=x", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
}

func TestKeeperLevelsUp(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"xp": 95})

	// A water change is worth 8 keeper XP: 95 → 103 crosses the first level.
	changed := h.act(http.MethodPost, "/tank/water-change", guest.Token, map[string]int{"percent": 25})
	player := changed.Snapshot.Player
	if !changed.Outcome.LevelUp || player.Level != 2 || player.XP != 103 || player.XPIntoLevel != 3 || player.XPForNextLevel != 150 {
		t.Fatalf("player = %+v, outcome %+v", player, changed.Outcome)
	}
	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=level_up", guest.Token, nil, &journal)
	if len(journal) != 1 || journal[0].Summary != "You reached keeper level 2." {
		t.Fatalf("level_up journal = %+v", journal)
	}

	// A fish levels up every 100 XP.
	pip := fishNamed(t, guest.Snapshot, "Pip")
	h.setFish(pip.ID, map[string]any{"xp": 95})
	played := h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", guest.Token, nil)
	if fish := fishByID(t, played.Snapshot, pip.ID); !played.Outcome.LevelUp || fish.Level != 2 || fish.XP != 105 {
		t.Fatalf("fish = %+v, outcome %+v", fish, played.Outcome)
	}
}
