package route

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"server/config"
	"server/internal/auth"
	"server/internal/chain/chaintest"
	"server/internal/dto"
	"server/internal/model"
)

func TestHealthAndCatalogArePublic(t *testing.T) {
	h := newHarness(t)

	var health map[string]string
	h.ok(http.MethodGet, "/health", "", nil, &health)
	if health["status"] != "ok" {
		t.Fatalf("health = %v", health)
	}

	var catalog dto.Catalog
	reply := h.ok(http.MethodGet, "/catalog", "", nil, &catalog)
	if len(catalog.Species) != 8 || len(catalog.Diseases) != 3 || len(catalog.TankTiers) != 4 {
		t.Fatalf("catalog has %d species, %d diseases, %d tank tiers; want 8, 3, 4",
			len(catalog.Species), len(catalog.Diseases), len(catalog.TankTiers))
	}
	rules := catalog.Rules
	if rules.BreedingFeePearls != 30 || rules.BreedingCooldownHours != 24 || rules.MarketFeePercent != 5 ||
		rules.MarketMinPrice != 10 || rules.MarketMaxPrice != 5000 || rules.QuarantineCapacity != 2 || rules.HatcheryCapacity != 4 {
		t.Fatalf("rules = %+v", rules)
	}
	if !strings.Contains(reply.Raw, `"hatchery_capacity":4`) {
		t.Fatal("catalog rules must carry hatchery_capacity")
	}
	params := []string{}
	for _, band := range rules.WaterRanges {
		params = append(params, band.Param)
	}
	if strings.Join(params, ",") != "temperature,ph,ammonia,nitrite,nitrate,oxygen,clarity" {
		t.Fatalf("water ranges = %v", params)
	}
	for _, disease := range catalog.Diseases {
		if disease.MedicineCode == "" || disease.Treatment == "" {
			t.Fatalf("disease %s must name its medicine and treatment", disease.Code)
		}
	}
}

func TestChainConfig(t *testing.T) {
	h := newHarness(t)
	var chain dto.ChainConfig
	h.ok(http.MethodGet, "/chain/config", "", nil, &chain)
	want := dto.ChainConfig{
		Enabled: false, ChainID: 80002, ChainName: "Polygon Amoy", CurrencySymbol: "POL",
		RPCURL: "https://polygon-amoy.drpc.org", ExplorerURL: "https://amoy.polygonscan.com", ContractAddress: "",
	}
	if chain != want {
		t.Fatalf("chain config = %+v, want %+v", chain, want)
	}

	// Setting the three variables is not enough: minting is on only when a
	// voucher signer and a chain reader were actually built from them. Here
	// the minter key is not a key, so the server runs with minting off.
	unusable := newHarness(t, func(s *setup) {
		s.chain.RPCURL, s.chain.ContractAddress, s.chain.MinterPrivateKey = "https://rpc.example", "0x00000000000000000000000000000000000000aa", "0xabc"
	})
	unusable.ok(http.MethodGet, "/chain/config", "", nil, &chain)
	if chain.Enabled {
		t.Fatalf("chain config = %+v, want minting off without a usable signer", chain)
	}

	full := newHarness(t, withContract(chaintest.New()), func(s *setup) { s.chain.ExplorerURL = "" })
	full.ok(http.MethodGet, "/chain/config", "", nil, &chain)
	want = dto.ChainConfig{
		Enabled: true, ChainID: chaintest.ChainID, ChainName: "Hardhat Local", CurrencySymbol: "ETH",
		RPCURL: "http://127.0.0.1:8545", ExplorerURL: "", ContractAddress: chaintest.ContractAddress,
	}
	if chain != want {
		t.Fatalf("chain config = %+v, want %+v", chain, want)
	}
	// An empty explorer URL is sent as an empty string, not left out.
	raw := full.call(http.MethodGet, "/chain/config", "", nil).Raw
	if !strings.Contains(raw, `"explorer_url":""`) {
		t.Fatalf("chain config must carry an empty explorer_url: %s", raw)
	}
	if strings.Contains(raw+unusable.call(http.MethodGet, "/chain/config", "", nil).Raw, "0xabc") ||
		strings.Contains(strings.ToLower(raw), strings.TrimPrefix(chaintest.MinterKey, "0x")) {
		t.Fatal("the minter key must never be sent to clients")
	}
}

func TestProtectedRoutesNeedASession(t *testing.T) {
	h := newHarness(t)
	routes := []struct{ method, path string }{
		{http.MethodGet, "/bootstrap"}, {http.MethodPatch, "/player"},
		{http.MethodPost, "/fish/1/feed"}, {http.MethodPost, "/fish/1/play"}, {http.MethodPost, "/fish/1/treat"},
		{http.MethodPost, "/fish/1/move"}, {http.MethodPatch, "/fish/1"},
		{http.MethodPatch, "/tank"}, {http.MethodPost, "/tank/feed-all"}, {http.MethodPost, "/tank/water-change"},
		{http.MethodPost, "/tank/clean-filter"}, {http.MethodPost, "/tank/test-water"}, {http.MethodGet, "/tank/readings"},
		{http.MethodGet, "/shop"}, {http.MethodPost, "/shop/flakes/purchase"},
		{http.MethodGet, "/hatchery/preview"}, {http.MethodPost, "/hatchery/breed"}, {http.MethodPost, "/hatchery/eggs/1/hatch"},
		{http.MethodGet, "/market/listings"}, {http.MethodPost, "/market/listings"},
		{http.MethodDelete, "/market/listings/1"}, {http.MethodPost, "/market/listings/1/buy"},
		{http.MethodGet, "/journal"}, {http.MethodPost, "/daily-tasks/claim"},
		{http.MethodGet, "/achievements"}, {http.MethodGet, "/stats"},
	}
	for _, route := range routes {
		h.fail(route.method, route.path, "", nil, http.StatusUnauthorized, "UNAUTHORIZED")
	}

	h.fail(http.MethodGet, "/bootstrap", "not-a-token", nil, http.StatusUnauthorized, "UNAUTHORIZED")

	forged, _, err := auth.NewTokens("another-secret", h.clock).Issue(1, true, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	h.fail(http.MethodGet, "/bootstrap", forged, nil, http.StatusUnauthorized, "UNAUTHORIZED")

	// A valid token for a keeper that does not exist.
	ghost, _, err := h.tokens.Issue(9999, true, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	h.fail(http.MethodGet, "/bootstrap", ghost, nil, http.StatusUnauthorized, "UNAUTHORIZED")

	// Guest sessions last 30 days.
	guest := h.guest()
	h.clock.Advance(29 * 24 * time.Hour)
	h.bootstrap(guest.Token)
	h.clock.Advance(2 * 24 * time.Hour)
	h.fail(http.MethodGet, "/bootstrap", guest.Token, nil, http.StatusUnauthorized, "UNAUTHORIZED")
}

func TestRetiredRoutesAreNotServed(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	for _, route := range []struct{ method, path string }{
		// Endpoints of the first version.
		{http.MethodPost, "/session/wallet"}, {http.MethodPost, "/demo/bootstrap"},
		{http.MethodPost, "/fish/1/care"}, {http.MethodPost, "/decorations/1/purchase"},
	} {
		h.fail(route.method, route.path, guest.Token, nil, http.StatusNotFound, "NOT_FOUND")
	}
	// A known path with the wrong method answers in the envelope too.
	h.fail(http.MethodDelete, "/bootstrap", guest.Token, nil, http.StatusNotFound, "NOT_FOUND")
}

func TestGuestSignInGivesAStarterWorld(t *testing.T) {
	h := newHarness(t)

	var result dto.AuthResult
	reply := h.ok(http.MethodPost, "/auth/guest", "", nil, &result)
	if reply.Status != http.StatusCreated || !result.Created {
		t.Fatalf("status %d created %v, want 201 and created", reply.Status, result.Created)
	}
	if want := dto.Stamp(testStart.Add(30 * 24 * time.Hour)); result.ExpiresAt != want {
		t.Fatalf("guest session expires at %s, want %s", result.ExpiresAt, want)
	}

	snapshot := result.Snapshot
	player := snapshot.Player
	if !player.IsGuest || player.WalletAddress != "" || player.Pearls != 150 || player.Level != 1 || player.XPForNextLevel != 100 {
		t.Fatalf("player = %+v", player)
	}
	if snapshot.ServerTime != dto.Stamp(testStart) || player.CreatedAt != dto.Stamp(testStart) {
		t.Fatalf("server time %s, created at %s; want %s", snapshot.ServerTime, player.CreatedAt, dto.Stamp(testStart))
	}

	tank := snapshot.Tank
	if tank.Tier != "standard" || tank.VolumeLiters != 60 || tank.Capacity != 8 || tank.Population != 2 {
		t.Fatalf("tank = %+v", tank)
	}
	if tank.Equipment.FilterLevel != 1 || tank.Equipment.FilterCondition != 100 || tank.Equipment.HeaterLevel != 0 || !tank.Equipment.LightOn {
		t.Fatalf("equipment = %+v", tank.Equipment)
	}
	if tank.Decor != (dto.TankDecor{LightTheme: "aqua", PlantTheme: "kelp", ToyTheme: "hoop", BubblesEnabled: true}) {
		t.Fatalf("decor = %+v", tank.Decor)
	}
	if tank.Water.LastChangeAt != nil || tank.Water.LastTestAt != nil || tank.Water.Score < 55 {
		t.Fatalf("water = %+v", tank.Water)
	}

	if len(snapshot.Fish) != 2 {
		t.Fatalf("fish = %d, want 2 starters", len(snapshot.Fish))
	}
	genes := regexp.MustCompile(`^0x[0-9a-f]{64}$`)
	colour := regexp.MustCompile(`^#[0-9a-f]{6}$`)
	sexes := map[string]bool{}
	for _, fish := range snapshot.Fish {
		if !genes.MatchString(fish.Genes) || !colour.MatchString(fish.Look.Primary) || fish.Look.Body == "" {
			t.Fatalf("fish %s: genes %q look %+v", fish.Name, fish.Genes, fish.Look)
		}
		if fish.Chain != (dto.FishChain{Status: "offchain", ChainID: 80002}) {
			t.Fatalf("fish %s: chain = %+v, want off-chain", fish.Name, fish.Chain)
		}
		if fish.Stage != "juvenile" || fish.Location != "tank" || fish.Disease != nil || fish.ListingID != nil || fish.Rarity != "common" {
			t.Fatalf("fish %s = %+v", fish.Name, fish)
		}
		sexes[fish.Sex] = true
	}
	if !sexes["male"] || !sexes["female"] {
		t.Fatal("the starters must be one male and one female")
	}

	if len(snapshot.Eggs) != 1 {
		t.Fatalf("eggs = %d, want the welcome egg", len(snapshot.Eggs))
	}
	egg := snapshot.Eggs[0]
	if egg.Source != "gift" || egg.Rarity != nil || egg.Ready || egg.SecondsRemaining != 1800 || egg.Progress != 0 {
		t.Fatalf("egg = %+v", egg)
	}

	if quantity(snapshot, "flakes") != 20 || quantity(snapshot, "pellets") != 6 ||
		quantity(snapshot, "aqua") != 1 || quantity(snapshot, "kelp") != 1 || quantity(snapshot, "hoop") != 1 {
		t.Fatalf("inventory = %+v", snapshot.Inventory)
	}
	if len(snapshot.DailyTasks) != 4 {
		t.Fatalf("daily tasks = %d, want 4", len(snapshot.DailyTasks))
	}

	// The same world comes back from /bootstrap.
	again := h.bootstrap(result.Token)
	if again.Player.ID != player.ID || len(again.Fish) != 2 {
		t.Fatalf("bootstrap returned another world: %+v", again.Player)
	}
}

func TestEmptyListsAreArraysNotNull(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()

	// A keeper with no eggs and an empty water log.
	for _, table := range []any{&model.Egg{}, &model.WaterReading{}} {
		if err := h.db.Where("1 = 1").Delete(table).Error; err != nil {
			t.Fatal(err)
		}
	}
	raw := h.call(http.MethodGet, "/bootstrap", guest.Token, nil).Raw
	for _, field := range []string{`"fish":[`, `"eggs":[]`, `"inventory":[`, `"daily_tasks":[`, `"agenda":[`} {
		if !strings.Contains(raw, field) {
			t.Fatalf("bootstrap must contain %s\n%s", field, raw)
		}
	}

	for _, path := range []string{"/market/listings?mine=true", "/journal?kind=mint", "/tank/readings?hours=1"} {
		reply := h.call(http.MethodGet, path, guest.Token, nil)
		if reply.Status != http.StatusOK || string(reply.Data) != "[]" {
			t.Fatalf("GET %s = %d %s, want an empty array", path, reply.Status, reply.Raw)
		}
	}

	raw = h.call(http.MethodPost, "/fish/1/play", guest.Token, nil).Raw
	for _, field := range []string{`"warnings":[]`, `"unlocked_achievements":[]`, `"egg_id":null`} {
		if !strings.Contains(raw, field) {
			t.Fatalf("outcome must contain %s\n%s", field, raw)
		}
	}
}

func TestDemoWorld(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.demo = true })
	guest := h.guest()
	snapshot := guest.Snapshot

	names := []string{}
	for _, fish := range snapshot.Fish {
		names = append(names, fish.Name)
	}
	if strings.Join(names, ",") != "Bao,Cloud,Sunny,Moss" {
		t.Fatalf("demo cast = %v", names)
	}
	bao := fishNamed(t, snapshot, "Bao")
	if bao.Rarity != "legendary" || bao.Level != 12 || bao.Stage != "adult" || bao.Growth != 100 {
		t.Fatalf("Bao = %+v", bao)
	}
	if snapshot.Tank.Equipment.HeaterLevel != 1 || snapshot.Tank.Water.Temperature != 25 {
		t.Fatalf("the demo tank must be heated to 25 °C: %+v %+v", snapshot.Tank.Equipment, snapshot.Tank.Water)
	}
	if snapshot.Tank.Water.Status != "pristine" && snapshot.Tank.Water.Status != "good" {
		t.Fatalf("the demo water must be in good shape, got %s (%d)", snapshot.Tank.Water.Status, snapshot.Tank.Water.Score)
	}

	// Sunny arrives hungry, so there is something to do straight away.
	feed, ok := agendaItem(snapshot, "feed")
	if !ok || feed.FishID == nil || *feed.FishID != fishNamed(t, snapshot, "Sunny").ID || feed.Route != "fish" {
		t.Fatalf("agenda = %+v, want a feed item for Sunny", snapshot.Agenda)
	}

	var readings []dto.WaterReading
	h.ok(http.MethodGet, "/tank/readings", guest.Token, nil, &readings)
	sources := map[string]int{}
	for i, reading := range readings {
		sources[reading.Source]++
		if i > 0 && reading.RecordedAt < readings[i-1].RecordedAt {
			t.Fatal("readings must be oldest first")
		}
	}
	if sources["auto"] < 40 || sources["test"] != 3 || sources["water_change"] != 3 {
		t.Fatalf("a week of readings by source = %v", sources)
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?limit=100", guest.Token, nil, &journal)
	if len(journal) < 20 {
		t.Fatalf("journal has %d entries, want a week of history", len(journal))
	}
	for i := 1; i < len(journal); i++ {
		if journal[i].CreatedAt > journal[i-1].CreatedAt {
			t.Fatal("the journal must be newest first")
		}
	}

	// Sample history does not count toward the keeper's own record.
	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.Feedings != 0 || stats.WaterChanges != 0 || stats.FishOwned != 4 || stats.SpeciesCollected != 4 || stats.SpeciesTotal != 8 {
		t.Fatalf("stats = %+v", stats)
	}
}

func TestWalletSignIn(t *testing.T) {
	h := newHarness(t)
	w := newWallet(t)

	challenge := h.challenge(w)
	wantMessage := auth.ChallengeMessage(w.Address, "http://localhost:4000", 80002, challenge.Nonce, testStart)
	if challenge.Message != wantMessage {
		t.Fatalf("message =\n%s\nwant\n%s", challenge.Message, wantMessage)
	}
	if challenge.ExpiresAt != dto.Stamp(testStart.Add(5*time.Minute)) {
		t.Fatalf("nonce expires at %s, want 5 minutes from now", challenge.ExpiresAt)
	}

	signature := w.sign(t, challenge.Message)
	body := map[string]string{"wallet_address": w.Address, "signature": signature}
	var result dto.AuthResult
	reply := h.ok(http.MethodPost, "/auth/verify", "", body, &result)
	if reply.Status != http.StatusCreated || !result.Created {
		t.Fatalf("first sign-in: status %d created %v, want 201 and created", reply.Status, result.Created)
	}
	player := result.Snapshot.Player
	if player.IsGuest || player.WalletAddress != strings.ToLower(w.Address) || len(result.Snapshot.Fish) != 2 {
		t.Fatalf("player = %+v", player)
	}
	if result.ExpiresAt != dto.Stamp(testStart.Add(24*time.Hour)) {
		t.Fatalf("wallet session expires at %s, want JWT_EXPIRATION from now", result.ExpiresAt)
	}
	if h.bootstrap(result.Token).Player.ID != player.ID {
		t.Fatal("the session token must load the same keeper")
	}

	// The nonce is single-use: the same signature cannot sign in twice.
	h.fail(http.MethodPost, "/auth/verify", "", body, http.StatusUnauthorized, "NONCE_EXPIRED")

	// Signing in again finds the same keeper.
	again, created := h.walletSignIn(w, "")
	if created || again.ID != player.ID {
		t.Fatalf("second sign-in: created %v id %d, want the existing keeper %d", created, again.ID, player.ID)
	}

	// Wallet sessions end after JWT_EXPIRATION.
	h.clock.Advance(25 * time.Hour)
	h.fail(http.MethodGet, "/bootstrap", again.Token, nil, http.StatusUnauthorized, "UNAUTHORIZED")
}

func TestWalletSignInNamesTheCallingOrigin(t *testing.T) {
	h := newHarness(t, func(s *setup) { s.origins = []string{"http://localhost:4000", "https://fish.example"} })
	w := newWallet(t)

	ask := func(origin string) string {
		request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/nonce", strings.NewReader(`{"wallet_address":"`+w.Address+`"}`))
		request.Header.Set("Content-Type", "application/json")
		if origin != "" {
			request.Header.Set("Origin", origin)
		}
		recorder := httptest.NewRecorder()
		h.router.ServeHTTP(recorder, request)
		return recorder.Body.String()
	}
	if body := ask("https://fish.example"); !strings.Contains(body, `URI: https://fish.example\n`) {
		t.Fatalf("an allowed origin must be named in the message: %s", body)
	}
	if body := ask("https://evil.example"); !strings.Contains(body, `URI: http://localhost:4000\n`) {
		t.Fatalf("an unknown origin must fall back to the first configured frontend: %s", body)
	}
}

func TestWalletSignInFailures(t *testing.T) {
	h := newHarness(t)
	w := newWallet(t)
	other := newWallet(t)

	// No challenge was requested.
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address, "signature": "0x00"},
		http.StatusUnauthorized, "NONCE_EXPIRED")

	// Malformed input.
	h.fail(http.MethodPost, "/auth/nonce", "", map[string]string{"wallet_address": "0x1234"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/auth/nonce", "", map[string]string{}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/auth/nonce", "", "{not json", http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address}, http.StatusBadRequest, "VALIDATION_ERROR")

	// Signed by another wallet, or not a signature at all.
	challenge := h.challenge(w)
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address, "signature": other.sign(t, challenge.Message)},
		http.StatusUnauthorized, "INVALID_SIGNATURE")
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address, "signature": "0xdeadbeef"},
		http.StatusUnauthorized, "INVALID_SIGNATURE")

	// A newer challenge replaces the older one.
	h.clock.Advance(time.Second)
	newer := h.challenge(w)
	if newer.Nonce == challenge.Nonce {
		t.Fatal("every challenge must have a fresh nonce")
	}
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address, "signature": w.sign(t, challenge.Message)},
		http.StatusUnauthorized, "INVALID_SIGNATURE")

	// The challenge is good for five minutes.
	h.clock.Advance(5*time.Minute + time.Second)
	h.fail(http.MethodPost, "/auth/verify", "", map[string]string{"wallet_address": w.Address, "signature": w.sign(t, newer.Message)},
		http.StatusUnauthorized, "NONCE_EXPIRED")

	// A fresh one works, whatever the letter case of the address.
	fresh := h.challenge(w)
	var result dto.AuthResult
	h.ok(http.MethodPost, "/auth/verify", "", map[string]string{
		"wallet_address": strings.ToLower(w.Address), "signature": w.sign(t, fresh.Message),
	}, &result)
	if result.Snapshot.Player.WalletAddress != strings.ToLower(w.Address) {
		t.Fatalf("player = %+v", result.Snapshot.Player)
	}
}

func TestGuestIsPromotedToWallet(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()

	// The guest makes some progress first.
	pip := fishNamed(t, guest.Snapshot, "Pip")
	h.act(http.MethodPatch, "/fish/"+itoa(pip.ID), guest.Token, map[string]string{"name": "Captain"})
	h.act(http.MethodPost, "/shop/sunset/purchase", guest.Token, nil)

	w := newWallet(t)
	promoted, created := h.walletSignIn(w, guest.Token)
	if created {
		t.Fatal("promoting a guest must not count as a new keeper")
	}
	player := promoted.Snapshot.Player
	if promoted.ID != guest.ID || player.IsGuest || player.WalletAddress != strings.ToLower(w.Address) {
		t.Fatalf("player = %+v, want guest %d with the wallet", player, guest.ID)
	}
	if player.DisplayName != "Ocean Keeper" {
		t.Fatalf("display name = %q, want the default wallet name", player.DisplayName)
	}
	if player.Pearls != 150-24 || quantity(promoted.Snapshot, "sunset") != 1 || fishByID(t, promoted.Snapshot, pip.ID).Name != "Captain" {
		t.Fatalf("progress was lost: pearls %d, inventory %+v", player.Pearls, promoted.Snapshot.Inventory)
	}

	// The wallet now signs in to that keeper from anywhere.
	again, created := h.walletSignIn(w, "")
	if created || again.ID != guest.ID {
		t.Fatalf("sign-in after promotion: created %v id %d, want keeper %d", created, again.ID, guest.ID)
	}

	// A promoted keeper is not a guest any more: another wallet gets its own world.
	second, created := h.walletSignIn(newWallet(t), guest.Token)
	if !created || second.ID == guest.ID {
		t.Fatalf("second wallet: created %v id %d, want a new keeper", created, second.ID)
	}

	// A wallet that already has a keeper keeps it, even with a guest token.
	otherGuest := h.guest()
	back, created := h.walletSignIn(w, otherGuest.Token)
	if created || back.ID != guest.ID {
		t.Fatalf("existing wallet with a guest token: created %v id %d, want keeper %d", created, back.ID, guest.ID)
	}
	if !h.bootstrap(otherGuest.Token).Player.IsGuest {
		t.Fatal("the other guest must stay a guest")
	}
}

func TestCORS(t *testing.T) {
	preflight := func(h *harness, origin string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodOptions, "/api/v1/tank", nil)
		request.Header.Set("Origin", origin)
		request.Header.Set("Access-Control-Request-Method", http.MethodPatch)
		request.Header.Set("Access-Control-Request-Headers", "authorization,content-type")
		recorder := httptest.NewRecorder()
		h.router.ServeHTTP(recorder, request)
		return recorder
	}

	h := newHarness(t, func(s *setup) {
		s.origins = config.AppSetting{FrontendURL: "http://localhost:4000, https://fish.example/"}.FrontendOrigins()
	})
	for _, origin := range []string{"http://localhost:4000", "https://fish.example"} {
		response := preflight(h, origin)
		if response.Code != http.StatusNoContent || response.Header().Get("Access-Control-Allow-Origin") != origin {
			t.Fatalf("preflight from %s: %d %v", origin, response.Code, response.Header())
		}
		if got := response.Header().Get("Access-Control-Allow-Headers"); got != "Authorization, Content-Type" {
			t.Fatalf("allowed headers = %q", got)
		}
		if got := response.Header().Get("Access-Control-Allow-Methods"); got != "GET, POST, PATCH, DELETE, OPTIONS" {
			t.Fatalf("allowed methods = %q", got)
		}
	}
	if got := preflight(h, "https://evil.example").Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("an unknown origin was allowed: %q", got)
	}

	// Real requests carry the header too.
	request := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	request.Header.Set("Origin", "https://fish.example")
	recorder := httptest.NewRecorder()
	h.router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK || recorder.Header().Get("Access-Control-Allow-Origin") != "https://fish.example" {
		t.Fatalf("GET with an origin: %d %v", recorder.Code, recorder.Header())
	}

	open := newHarness(t, func(s *setup) { s.origins = []string{"*"} })
	if got := preflight(open, "https://anywhere.example").Header().Get("Access-Control-Allow-Origin"); got != "https://anywhere.example" {
		t.Fatalf("FRONTEND_URL=* must allow every origin, got %q", got)
	}
}

func itoa(id uint) string {
	const digits = "0123456789"
	if id == 0 {
		return "0"
	}
	var out []byte
	for ; id > 0; id /= 10 {
		out = append([]byte{digits[id%10]}, out...)
	}
	return string(out)
}
