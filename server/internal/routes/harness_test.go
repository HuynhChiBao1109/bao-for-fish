package route

import (
	"bytes"
	"crypto/ecdsa"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"server/config"
	"server/internal/auth"
	"server/internal/clock"
	"server/internal/database"
	"server/internal/dto"
	"server/internal/handler"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/service"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// TestMain keeps the request log of the router out of the test output.
func TestMain(m *testing.M) {
	gin.SetMode(gin.TestMode)
	gin.DefaultWriter = io.Discard
	os.Exit(m.Run())
}

// testStart is a Monday morning, on a 6-hour simulation boundary plus three
// hours, so tests can reason about disease buckets (00, 06, 12, 18 UTC).
var testStart = time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)

const (
	testSecret    = "test-secret"
	testPublicAPI = "https://api.fish.example/api/v1"
)

// setup changes how a harness is built.
type setup struct {
	// demo gives new keepers the demo cast instead of the plain starter world.
	demo bool
	// rolls decides disease rolls: FixedSource(1) never hits (the default),
	// FixedSource(0) always hits.
	rolls   sim.Source
	chain   config.ChainSetting
	origins []string
	// before runs on the empty database, before the migration: the place to
	// build the tables and rows of an older version.
	before func(db *gorm.DB)
	// signer and reader switch minting on; see withContract.
	signer service.VoucherSigner
	reader service.ChainReader
}

// harness is the whole API on an in-memory database with a clock the test
// controls.
type harness struct {
	t      *testing.T
	clock  *clock.Fake
	db     *gorm.DB
	repo   *repository.Repository
	game   *service.Service
	tokens *auth.Tokens
	router *gin.Engine
}

func newHarness(t *testing.T, changes ...func(*setup)) *harness {
	t.Helper()
	gin.SetMode(gin.TestMode)

	cfg := setup{
		rolls:   sim.FixedSource(1),
		chain:   config.ChainSetting{ChainID: 80002, Name: "Polygon Amoy", CurrencySymbol: "POL", ExplorerURL: "https://amoy.polygonscan.com", PublicRPCURL: "https://polygon-amoy.drpc.org"},
		origins: []string{"http://localhost:4000"},
	}
	for _, change := range changes {
		change(&cfg)
	}

	clk := clock.NewFake(testStart)
	db := openTestDB(t, clk)
	if cfg.before != nil {
		cfg.before(db)
	}
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	repo := repository.New(db)
	tokens := auth.NewTokens(testSecret, clk)
	game := service.New(repo, tokens, service.Settings{
		SeedDemoData:    cfg.demo,
		WalletSession:   24 * time.Hour,
		FrontendOrigins: cfg.origins,
		PublicAPIURL:    testPublicAPI,
		Chain:           cfg.chain,
	}, service.Options{Clock: clk, Rolls: cfg.rolls, Seed: 20260302, Signer: cfg.signer, Chain: cfg.reader, ReceiptWait: -1})
	if err := game.SeedCatalog(t.Context()); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}

	return &harness{
		t: t, clock: clk, db: db, repo: repo, game: game, tokens: tokens,
		router: New(handler.New(game, repo), game, cfg.origins),
	}
}

// openTestDB opens a private in-memory SQLite database. One connection keeps
// the in-memory database alive and makes every statement see the same data.
func openTestDB(t *testing.T, clk clock.Clock) *gorm.DB {
	t.Helper()
	name := strings.NewReplacer("/", "_", " ", "_", "#", "_").Replace(t.Name())
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", name)), &gorm.Config{
		Logger:  logger.Default.LogMode(logger.Silent),
		NowFunc: clk.Now,
	})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("sql db: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	return db
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

type apiError struct {
	Code    string          `json:"code"`
	Message string          `json:"message"`
	Details json.RawMessage `json:"details"`
}

type reply struct {
	Status  int
	Header  http.Header
	Raw     string
	Success bool            `json:"success"`
	Data    json.RawMessage `json:"data"`
	Error   *apiError       `json:"error"`
}

// call sends one request. A nil body sends none; token "" sends no
// Authorization header.
func (h *harness) call(method, path, token string, body any) *reply {
	h.t.Helper()
	var reader *bytes.Reader
	if body == nil {
		reader = bytes.NewReader(nil)
	} else if text, ok := body.(string); ok {
		reader = bytes.NewReader([]byte(text))
	} else {
		raw, err := json.Marshal(body)
		if err != nil {
			h.t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(raw)
	}
	request := httptest.NewRequest(method, "/api/v1"+path, reader)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	h.router.ServeHTTP(recorder, request)

	result := &reply{Status: recorder.Code, Header: recorder.Header(), Raw: recorder.Body.String()}
	if recorder.Body.Len() > 0 {
		if err := json.Unmarshal(recorder.Body.Bytes(), result); err != nil {
			h.t.Fatalf("%s %s: response is not the JSON envelope: %v\n%s", method, path, err, result.Raw)
		}
	}
	return result
}

// ok sends a request that must succeed and decodes its data into target.
func (h *harness) ok(method, path, token string, body, target any) *reply {
	h.t.Helper()
	result := h.call(method, path, token, body)
	if result.Status != http.StatusOK && result.Status != http.StatusCreated || !result.Success {
		h.t.Fatalf("%s %s: status %d, want success\n%s", method, path, result.Status, result.Raw)
	}
	if target != nil {
		if err := json.Unmarshal(result.Data, target); err != nil {
			h.t.Fatalf("%s %s: decode data: %v\n%s", method, path, err, result.Raw)
		}
	}
	return result
}

// act sends a mutation that must succeed.
func (h *harness) act(method, path, token string, body any) dto.Mutation {
	h.t.Helper()
	var mutation dto.Mutation
	h.ok(method, path, token, body, &mutation)
	return mutation
}

// fail sends a request that must be refused with the given status and code.
func (h *harness) fail(method, path, token string, body any, status int, code string) *apiError {
	h.t.Helper()
	result := h.call(method, path, token, body)
	if result.Status != status || result.Success || result.Error == nil || result.Error.Code != code {
		h.t.Fatalf("%s %s: status %d, want %d %s\n%s", method, path, result.Status, status, code, result.Raw)
	}
	if strings.TrimSpace(result.Error.Message) == "" {
		h.t.Fatalf("%s %s: %s has no message", method, path, code)
	}
	return result.Error
}

func (h *harness) bootstrap(token string) dto.GameSnapshot {
	h.t.Helper()
	var snapshot dto.GameSnapshot
	h.ok(http.MethodGet, "/bootstrap", token, nil, &snapshot)
	return snapshot
}

// ---------------------------------------------------------------------------
// Keepers
// ---------------------------------------------------------------------------

type keeper struct {
	Token    string
	ID       uint
	Snapshot dto.GameSnapshot
}

func (h *harness) guest() keeper {
	h.t.Helper()
	var result dto.AuthResult
	reply := h.ok(http.MethodPost, "/auth/guest", "", nil, &result)
	if reply.Status != http.StatusCreated || !result.Created {
		h.t.Fatalf("guest sign-in: status %d created %v, want 201 and created", reply.Status, result.Created)
	}
	return keeper{Token: result.Token, ID: result.Snapshot.Player.ID, Snapshot: result.Snapshot}
}

type wallet struct {
	key     *ecdsa.PrivateKey
	Address string
}

func newWallet(t *testing.T) wallet {
	t.Helper()
	key, err := crypto.GenerateKey()
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	return wallet{key: key, Address: crypto.PubkeyToAddress(key.PublicKey).Hex()}
}

// sign makes the personal_sign signature a browser wallet would return.
func (w wallet) sign(t *testing.T, message string) string {
	t.Helper()
	signature, err := crypto.Sign(accounts.TextHash([]byte(message)), w.key)
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	signature[crypto.RecoveryIDOffset] += 27
	return hexutil.Encode(signature)
}

func (h *harness) challenge(w wallet) dto.WalletChallenge {
	h.t.Helper()
	var challenge dto.WalletChallenge
	h.ok(http.MethodPost, "/auth/nonce", "", map[string]string{"wallet_address": w.Address}, &challenge)
	return challenge
}

// walletSignIn runs nonce → sign → verify. guestToken "" signs in without a
// guest session to promote.
func (h *harness) walletSignIn(w wallet, guestToken string) (keeper, bool) {
	h.t.Helper()
	challenge := h.challenge(w)
	var result dto.AuthResult
	h.ok(http.MethodPost, "/auth/verify", guestToken, map[string]string{
		"wallet_address": w.Address,
		"signature":      w.sign(h.t, challenge.Message),
	}, &result)
	return keeper{Token: result.Token, ID: result.Snapshot.Player.ID, Snapshot: result.Snapshot}, result.Created
}

// ---------------------------------------------------------------------------
// Direct database access for arranging a scene
// ---------------------------------------------------------------------------

// fishRow loads a fish row.
func (h *harness) fishRow(id uint) *model.Fish {
	h.t.Helper()
	var fish model.Fish
	if err := h.db.First(&fish, id).Error; err != nil {
		h.t.Fatalf("load fish %d: %v", id, err)
	}
	return &fish
}

// setFish changes columns of a fish, the way a long story would have.
func (h *harness) setFish(id uint, values map[string]any) {
	h.t.Helper()
	if err := h.db.Model(&model.Fish{}).Where("id = ?", id).Updates(values).Error; err != nil {
		h.t.Fatalf("update fish %d: %v", id, err)
	}
}

func (h *harness) setTank(playerID uint, values map[string]any) {
	h.t.Helper()
	if err := h.db.Model(&model.Tank{}).Where("player_id = ?", playerID).Updates(values).Error; err != nil {
		h.t.Fatalf("update tank of %d: %v", playerID, err)
	}
}

func (h *harness) setPlayer(playerID uint, values map[string]any) {
	h.t.Helper()
	if err := h.db.Model(&model.Player{}).Where("id = ?", playerID).Updates(values).Error; err != nil {
		h.t.Fatalf("update player %d: %v", playerID, err)
	}
}

func (h *harness) setItem(playerID uint, code string, units int) {
	h.t.Helper()
	result := h.db.Model(&model.InventoryItem{}).Where("player_id = ? AND item_code = ?", playerID, code).Update("quantity", units)
	if result.Error != nil {
		h.t.Fatalf("update item %s of %d: %v", code, playerID, result.Error)
	}
	if result.RowsAffected == 0 {
		if err := h.db.Create(&model.InventoryItem{PlayerID: playerID, ItemCode: code, Quantity: units}).Error; err != nil {
			h.t.Fatalf("create item %s of %d: %v", code, playerID, err)
		}
	}
}

// addFish puts another fish in a keeper's tank: a copy of one they own, with
// its own name and whatever else the scene needs.
func (h *harness) addFish(like uint, name string, values map[string]any) uint {
	h.t.Helper()
	fish := h.fishRow(like)
	fish.ID = 0
	fish.Name = name
	fish.Serial = fmt.Sprintf("test-%s-%d", name, h.clock.Now().UnixNano())
	fish.ListingID = nil
	if err := h.db.Create(fish).Error; err != nil {
		h.t.Fatalf("add fish %s: %v", name, err)
	}
	if len(values) > 0 {
		h.setFish(fish.ID, values)
	}
	return fish.ID
}

// ---------------------------------------------------------------------------
// Reading snapshots
// ---------------------------------------------------------------------------

func fishNamed(t *testing.T, snapshot dto.GameSnapshot, name string) dto.Fish {
	t.Helper()
	for _, fish := range snapshot.Fish {
		if fish.Name == name {
			return fish
		}
	}
	t.Fatalf("no fish called %s in the snapshot", name)
	return dto.Fish{}
}

func fishByID(t *testing.T, snapshot dto.GameSnapshot, id uint) dto.Fish {
	t.Helper()
	for _, fish := range snapshot.Fish {
		if fish.ID == id {
			return fish
		}
	}
	t.Fatalf("no fish %d in the snapshot", id)
	return dto.Fish{}
}

func quantity(snapshot dto.GameSnapshot, code string) int {
	for _, entry := range snapshot.Inventory {
		if entry.Item.Code == code {
			return entry.Quantity
		}
	}
	return 0
}

func task(t *testing.T, snapshot dto.GameSnapshot, code string) dto.DailyTask {
	t.Helper()
	for _, item := range snapshot.DailyTasks {
		if item.Code == code {
			return item
		}
	}
	t.Fatalf("no daily task %s in the snapshot", code)
	return dto.DailyTask{}
}

func agendaItem(snapshot dto.GameSnapshot, kind string) (dto.AgendaItem, bool) {
	for _, item := range snapshot.Agenda {
		if item.Kind == kind {
			return item, true
		}
	}
	return dto.AgendaItem{}, false
}

func agendaKinds(snapshot dto.GameSnapshot) []string {
	kinds := make([]string, 0, len(snapshot.Agenda))
	for _, item := range snapshot.Agenda {
		kinds = append(kinds, item.Kind+":"+item.Severity)
	}
	return kinds
}

// hasText reports whether any of the sentences contains the fragment.
func hasText(sentences []string, fragment string) bool {
	for _, sentence := range sentences {
		if strings.Contains(sentence, fragment) {
			return true
		}
	}
	return false
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}
