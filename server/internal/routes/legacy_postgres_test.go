package route

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"server/config"
	"server/internal/auth"
	"server/internal/clock"
	"server/internal/database"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/handler"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/service"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// TestLegacyPostgres checks a real PostgreSQL database that was created by the
// first version of the game. It is skipped unless BAO_LEGACY_POSTGRES_DSN is
// set, so `go test ./...` never needs a database server.
//
//	BAO_LEGACY_POSTGRES_DSN  the database, e.g. "host=localhost port=5432 user=postgres
//	                         password=postgres dbname=bao_for_fish sslmode=disable"
//	BAO_LEGACY_WALLET        wallet of an old keeper (default 0x1111…1111)
//	BAO_LIVE_URL             optional: the /api/v1 URL of a server already running on
//	                         that database
//
// Without BAO_LIVE_URL the test does what the server does at startup
// (migrate, seed the catalog, upgrade old keepers, stock the market) and
// loads the old keeper's snapshot through the router with a session token.
//
// With BAO_LIVE_URL it leaves the schema alone and signs the old keeper in
// over HTTP: the keeper is pointed at a throwaway wallet for the length of
// the test (and put back afterwards), the challenge is signed with that
// wallet's key, and /auth/verify has to answer with the old keeper's world.
// Use a copy of the database for this mode.
func TestLegacyPostgres(t *testing.T) {
	dsn := os.Getenv("BAO_LEGACY_POSTGRES_DSN")
	if dsn == "" {
		t.Skip("BAO_LEGACY_POSTGRES_DSN is not set")
	}
	legacyWallet := strings.ToLower(os.Getenv("BAO_LEGACY_WALLET"))
	if legacyWallet == "" {
		legacyWallet = "0x1111111111111111111111111111111111111111"
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Warn)})
	if err != nil {
		t.Fatalf("open postgres: %v", err)
	}
	if sqlDB, err := db.DB(); err == nil {
		t.Cleanup(func() { _ = sqlDB.Close() })
	}

	if live := strings.TrimRight(os.Getenv("BAO_LIVE_URL"), "/"); live != "" {
		signInOverHTTP(t, db, live, legacyWallet)
		return
	}

	clk := clock.System{}
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	repo := repository.New(db)
	tokens := auth.NewTokens(testSecret, clk)
	chain := config.ChainSetting{ChainID: 80002, Name: "Polygon Amoy", CurrencySymbol: "POL"}
	keepers := service.New(repo, tokens, service.Settings{
		SeedDemoData: true, WalletSession: time.Hour, FrontendOrigins: []string{"http://localhost:4000"}, Chain: chain,
	}, service.Options{Clock: clk})

	if err := keepers.SeedCatalog(t.Context()); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}
	upgraded, err := keepers.UpgradeLegacyWorlds(t.Context())
	if err != nil {
		t.Fatalf("upgrade old keepers: %v", err)
	}
	t.Logf("keepers upgraded by this run: %d", upgraded)
	if again, err := keepers.UpgradeLegacyWorlds(t.Context()); err != nil || again != 0 {
		t.Fatalf("second upgrade = %d, %v; want nothing left to do", again, err)
	}
	if err := keepers.EnsureHouseStock(t.Context()); err != nil {
		t.Fatalf("stock the market: %v", err)
	}

	player, err := repo.PlayerByWallet(t.Context(), legacyWallet)
	if err != nil {
		t.Fatalf("old keeper %s: %v", legacyWallet, err)
	}
	token, _, err := tokens.Issue(player.ID, false, time.Hour)
	if err != nil {
		t.Fatal(err)
	}

	router := New(handler.New(keepers, repo), keepers, []string{"http://localhost:4000"})
	request := httptest.NewRequest(http.MethodGet, "/api/v1/bootstrap", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	var envelope struct {
		Success bool             `json:"success"`
		Data    dto.GameSnapshot `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil || recorder.Code != http.StatusOK || !envelope.Success {
		t.Fatalf("GET /bootstrap = %d %s", recorder.Code, recorder.Body)
	}
	checkLegacySnapshot(t, envelope.Data, player.ID, legacyWallet)
}

// signInOverHTTP signs the old keeper in through a running server.
func signInOverHTTP(t *testing.T, db *gorm.DB, baseURL, legacyWallet string) {
	t.Helper()
	post := func(path string, body any, target any) int {
		t.Helper()
		raw, _ := json.Marshal(body)
		response, err := http.Post(baseURL+path, "application/json", bytes.NewReader(raw))
		if err != nil {
			t.Fatalf("POST %s: %v", path, err)
		}
		defer response.Body.Close()
		text, _ := io.ReadAll(response.Body)
		var envelope struct {
			Success bool            `json:"success"`
			Data    json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(text, &envelope); err != nil || !envelope.Success {
			t.Fatalf("POST %s = %d %s", path, response.StatusCode, text)
		}
		if err := json.Unmarshal(envelope.Data, target); err != nil {
			t.Fatalf("POST %s: decode: %v", path, err)
		}
		return response.StatusCode
	}

	var player model.Player
	if err := db.Where("wallet_address = ?", legacyWallet).First(&player).Error; err != nil {
		t.Fatalf("old keeper %s: %v", legacyWallet, err)
	}
	if player.WorldVersion != model.CurrentWorldVersion {
		t.Fatalf("keeper %d has world version %d: the server has not upgraded it", player.ID, player.WorldVersion)
	}

	// Nobody holds the key of the old wallet, so borrow the keeper for a moment.
	throwaway := newWallet(t)
	setWallet := func(address string) {
		if err := db.Model(&model.Player{}).Where("id = ?", player.ID).Update("wallet_address", address).Error; err != nil {
			t.Fatalf("set wallet of keeper %d: %v", player.ID, err)
		}
	}
	setWallet(strings.ToLower(throwaway.Address))
	defer setWallet(legacyWallet)

	var challenge dto.WalletChallenge
	post("/auth/nonce", map[string]string{"wallet_address": throwaway.Address}, &challenge)
	var result dto.AuthResult
	status := post("/auth/verify", map[string]string{
		"wallet_address": throwaway.Address, "signature": throwaway.sign(t, challenge.Message),
	}, &result)
	if status != http.StatusOK || result.Created || result.Token == "" {
		t.Fatalf("sign-in: status %d created %v, want the existing keeper", status, result.Created)
	}
	t.Logf("signed in over HTTP as keeper %d with a throwaway wallet", result.Snapshot.Player.ID)
	checkLegacySnapshot(t, result.Snapshot, player.ID, strings.ToLower(throwaway.Address))
}

// checkLegacySnapshot checks that an old keeper's world is complete and that
// none of its fish is taken for a minted token.
func checkLegacySnapshot(t *testing.T, snapshot dto.GameSnapshot, playerID uint, wallet string) {
	t.Helper()
	player := snapshot.Player
	if player.ID != playerID || player.IsGuest || player.WalletAddress != wallet {
		t.Fatalf("player = %+v, want keeper %d with wallet %s", player, playerID, wallet)
	}
	if len(snapshot.Fish) == 0 {
		t.Fatal("the old keeper has no fish")
	}
	genes := regexp.MustCompile(`^0x[0-9a-f]{64}$`)
	for _, fish := range snapshot.Fish {
		if _, known := game.SpeciesByCode(fish.SpeciesCode); !known {
			t.Fatalf("%s: unknown species code %q", fish.Name, fish.SpeciesCode)
		}
		if !genes.MatchString(fish.Genes) || (fish.Sex != "male" && fish.Sex != "female") || fish.Stage == "" || fish.Look.Primary == "" {
			t.Fatalf("%s was not upgraded: %+v", fish.Name, fish)
		}
		if fish.Chain.Status != "offchain" || fish.Chain.TokenID != "" || fish.Chain.ContractAddress != "" || fish.Chain.MintedAt != nil {
			t.Fatalf("%s: chain = %+v, want off-chain with no token", fish.Name, fish.Chain)
		}
		t.Logf("fish %d %-8s %-20s %-9s %-6s %s level %d fullness %d chain=%s", fish.ID, fish.Name, fish.SpeciesCode,
			fish.Rarity, fish.Sex, fish.Stage, fish.Level, fish.Fullness, fish.Chain.Status)
	}
	tank := snapshot.Tank
	if tank.Tier == "" || tank.Equipment.FilterLevel < 1 || tank.Water.Status == "" || tank.Decor.LightTheme == "" {
		t.Fatalf("tank = %+v", tank)
	}
	if len(snapshot.DailyTasks) != len(game.DailyTasks) || len(snapshot.Inventory) == 0 {
		t.Fatalf("daily tasks %d, inventory %d", len(snapshot.DailyTasks), len(snapshot.Inventory))
	}
	owned := []string{}
	for _, entry := range snapshot.Inventory {
		owned = append(owned, entry.Item.Code)
	}
	t.Logf("keeper %d %q: %d pearls, %d fish, tank %s at %.1f °C (heater %d), water %s (%d), inventory %s",
		player.ID, player.DisplayName, player.Pearls, len(snapshot.Fish), tank.Tier, tank.Water.Temperature,
		tank.Equipment.HeaterLevel, tank.Water.Status, tank.Water.Score, strings.Join(owned, ","))
}
