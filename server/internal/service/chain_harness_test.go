package service

import (
	"context"
	"fmt"
	"math/big"
	"strings"
	"testing"
	"time"

	"server/config"
	"server/internal/apperror"
	"server/internal/auth"
	"server/internal/chain"
	"server/internal/chain/chaintest"
	"server/internal/clock"
	"server/internal/database"
	"server/internal/dto"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// chainStart is a Monday morning, three hours after a disease boundary.
var chainStart = time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)

// Wallets of the keepers in these tests. Nothing is ever signed with them,
// so they need no keys.
var (
	walletAn   = common.HexToAddress("0x00000000000000000000000000000000000a11ce")
	walletBinh = common.HexToAddress("0x0000000000000000000000000000000000000b0b")
	walletNew  = common.HexToAddress("0x000000000000000000000000000000000000c0de")
)

// chainHarness is the game service on an in-memory database with a fake
// clock, a real voucher signer (Hardhat's public minter key) and a fake
// contract.
type chainHarness struct {
	t        *testing.T
	ctx      context.Context
	clock    *clock.Fake
	db       *gorm.DB
	svc      *Service
	contract *chaintest.Contract
	// reads lists every chain read, in order.
	reads []string
	// onRead, when set, runs before every chain read.
	onRead func(method string)
}

type chainSetup struct {
	// disabled builds the service without a signer and a reader.
	disabled bool
	ttl      time.Duration
	origins  []string
}

func newChainHarness(t *testing.T, changes ...func(*chainSetup)) *chainHarness {
	t.Helper()
	cfg := chainSetup{origins: []string{"https://fish.example", "http://localhost:4000"}}
	for _, change := range changes {
		change(&cfg)
	}

	clk := clock.NewFake(chainStart)
	name := strings.NewReplacer("/", "_", " ", "_", "#", "_").Replace(t.Name())
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:svc_%s?mode=memory&cache=shared", name)), &gorm.Config{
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
	// One connection: a chain read made while a transaction is open cannot
	// get a connection of its own, which is how these tests catch one.
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	h := &chainHarness{t: t, ctx: t.Context(), clock: clk, db: db, contract: chaintest.New()}
	options := Options{Clock: clk, Rolls: sim.FixedSource(1), Seed: 20260302, ReceiptWait: -1}
	if !cfg.disabled {
		signer, err := chain.NewSigner(chaintest.MinterKey, big.NewInt(chaintest.ChainID), chaintest.ContractAddress)
		if err != nil {
			t.Fatalf("signer: %v", err)
		}
		options.Signer, options.Chain = signer, h.contract
	}
	h.svc = New(repository.New(db), auth.NewTokens("test-secret", clk), Settings{
		WalletSession:   24 * time.Hour,
		FrontendOrigins: cfg.origins,
		PublicAPIURL:    "https://api.fish.example/api/v1",
		Chain: config.ChainSetting{
			ChainID: chaintest.ChainID, Name: "Hardhat Local", CurrencySymbol: "ETH",
			RPCURL: "http://127.0.0.1:8545", ContractAddress: chaintest.ContractAddress, MinterPrivateKey: chaintest.MinterKey,
			VoucherTTL: cfg.ttl,
		},
	}, options)
	if err := h.svc.SeedCatalog(h.ctx); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}

	// The rule that matters most: the chain is never asked anything while a
	// database transaction is open. Every read of every test checks it.
	h.contract.BeforeRead = func(_ context.Context, method string) {
		h.reads = append(h.reads, method)
		probe, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		conn, err := sqlDB.Conn(probe)
		if err != nil {
			t.Errorf("%s was read from the chain while a database transaction was open", method)
			return
		}
		_ = conn.Close()
		if h.onRead != nil {
			h.onRead(method)
		}
	}
	return h
}

// keeper creates a keeper with the plain starter world (Pip and Fern) and
// gives it a wallet, as a wallet sign-in would.
func (h *chainHarness) keeper(wallet common.Address) uint {
	h.t.Helper()
	id := h.guest()
	err := h.db.Model(&model.Player{}).Where("id = ?", id).
		Updates(map[string]any{"wallet_address": chain.AddressHex(wallet), "is_guest": false}).Error
	if err != nil {
		h.t.Fatalf("give keeper %d a wallet: %v", id, err)
	}
	return id
}

func (h *chainHarness) guest() uint {
	h.t.Helper()
	result, err := h.svc.SignInGuest(h.ctx)
	if err != nil {
		h.t.Fatalf("guest: %v", err)
	}
	return result.Snapshot.Player.ID
}

// fish finds a keeper's fish by name.
func (h *chainHarness) fish(playerID uint, name string) *model.Fish {
	h.t.Helper()
	var fish model.Fish
	if err := h.db.Where("owner_id = ? AND name = ?", playerID, name).First(&fish).Error; err != nil {
		h.t.Fatalf("keeper %d has no fish called %s: %v", playerID, name, err)
	}
	return &fish
}

// row reloads a fish.
func (h *chainHarness) row(id uint) *model.Fish {
	h.t.Helper()
	var fish model.Fish
	if err := h.db.First(&fish, id).Error; err != nil {
		h.t.Fatalf("load fish %d: %v", id, err)
	}
	return &fish
}

func (h *chainHarness) setFish(id uint, values map[string]any) {
	h.t.Helper()
	if err := h.db.Model(&model.Fish{}).Where("id = ?", id).Updates(values).Error; err != nil {
		h.t.Fatalf("update fish %d: %v", id, err)
	}
}

func genesOf(fish *model.Fish) *big.Int {
	genes, err := chain.ParseGenes(fish.Genes)
	if err != nil {
		panic(err)
	}
	return genes
}

// voucher asks for a mint voucher that must be granted.
func (h *chainHarness) voucher(playerID, fishID uint) *dto.MintVoucherResult {
	h.t.Helper()
	result, err := h.svc.MintVoucher(h.ctx, playerID, fishID)
	if err != nil {
		h.t.Fatalf("voucher for fish %d: %v", fishID, err)
	}
	return result
}

// send plays the keeper's wallet: it submits a voucher to the contract now.
func (h *chainHarness) send(result *dto.MintVoucherResult) (common.Hash, bool) {
	return h.contract.MintWithVoucher(chaintest.Voucher{
		To: result.Voucher.To, TokenID: result.Voucher.TokenID, Genes: result.Voucher.Genes,
		Deadline: result.Voucher.Deadline, Signature: result.Signature,
	}, h.clock.Now())
}

// mintOnChain gets a voucher and mints with it; the game is not told.
func (h *chainHarness) mintOnChain(playerID, fishID uint) common.Hash {
	h.t.Helper()
	hash, accepted := h.send(h.voucher(playerID, fishID))
	if !accepted {
		h.t.Fatalf("the contract refused the voucher for fish %d", fishID)
	}
	return hash
}

// mint runs the whole flow: voucher, transaction, confirmation.
func (h *chainHarness) mint(playerID, fishID uint) common.Hash {
	h.t.Helper()
	hash := h.mintOnChain(playerID, fishID)
	if _, err := h.svc.ConfirmMint(h.ctx, playerID, fishID, hash.Hex()); err != nil {
		h.t.Fatalf("confirm fish %d: %v", fishID, err)
	}
	return hash
}

// sync runs the ownership check, which must succeed.
func (h *chainHarness) sync(playerID uint) *dto.Mutation {
	h.t.Helper()
	result, err := h.svc.SyncChain(h.ctx, playerID)
	if err != nil {
		h.t.Fatalf("sync keeper %d: %v", playerID, err)
	}
	return result
}

// wantCode fails unless err is the game error with this code.
func (h *chainHarness) wantCode(err error, code string) {
	h.t.Helper()
	if err == nil {
		h.t.Fatalf("no error, want %s", code)
	}
	if _, got, message, _, known := apperror.Describe(err); !known || got != code {
		h.t.Fatalf("error %v, want %s", err, code)
	} else if strings.TrimSpace(message) == "" {
		h.t.Fatalf("%s has no message", code)
	}
}

// codeOf is the API code of an error ("" for nil, INTERNAL_ERROR for
// anything that is not a game error).
func codeOf(err error) string {
	if err == nil {
		return ""
	}
	_, code, _, _, _ := apperror.Describe(err)
	return code
}

// journal returns the summaries of a keeper's logbook entries of one kind,
// oldest first.
func (h *chainHarness) journal(playerID uint, kind string) []string {
	h.t.Helper()
	var entries []model.JournalEntry
	if err := h.db.Where("player_id = ? AND kind = ?", playerID, kind).Order("id ASC").Find(&entries).Error; err != nil {
		h.t.Fatalf("journal of %d: %v", playerID, err)
	}
	summaries := make([]string, 0, len(entries))
	for _, entry := range entries {
		summaries = append(summaries, entry.Summary)
	}
	return summaries
}

func (h *chainHarness) stats(playerID uint) model.PlayerStats {
	h.t.Helper()
	var stats model.PlayerStats
	if err := h.db.Where("player_id = ?", playerID).First(&stats).Error; err != nil {
		h.t.Fatalf("stats of %d: %v", playerID, err)
	}
	return stats
}

// count is how often a method of the chain was read.
func (h *chainHarness) count(method string) int {
	total := 0
	for _, read := range h.reads {
		if read == method {
			total++
		}
	}
	return total
}

func snapshotHas(snapshot dto.GameSnapshot, fishID uint) bool {
	for _, fish := range snapshot.Fish {
		if fish.ID == fishID {
			return true
		}
	}
	return false
}

func anyContains(sentences []string, fragment string) bool {
	for _, sentence := range sentences {
		if strings.Contains(sentence, fragment) {
			return true
		}
	}
	return false
}
