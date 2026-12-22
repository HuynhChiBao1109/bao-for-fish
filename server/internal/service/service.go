// Package service holds the game rules that need the database: every keeper
// action, the lazy world tick, sign-in, the shop, the hatchery, the market
// and the logbook. Pure rules live in packages sim and game.
package service

import (
	crand "crypto/rand"
	"encoding/binary"
	"log/slog"
	"math/rand/v2"
	"sync"
	"sync/atomic"
	"time"

	"server/config"
	"server/internal/auth"
	"server/internal/clock"
	"server/internal/repository"
	"server/internal/sim"
)

// Settings are the configuration values the services need.
type Settings struct {
	// SeedDemoData gives new keepers the demo cast and a week of history.
	SeedDemoData bool
	// WalletSession is how long a wallet sign-in lasts.
	WalletSession time.Duration
	// FrontendOrigins are the allowed origins ("*" for any); the first one
	// is the URI named in sign-in messages when the request has no Origin,
	// and the site token metadata links back to.
	FrontendOrigins []string
	// PublicAPIURL is where this API is reachable from outside, ending in
	// /api/v1. Token metadata builds its image URL from it.
	PublicAPIURL string
	Chain        config.ChainSetting
}

// SettingsFrom reads the service settings out of the loaded configuration.
func SettingsFrom(cfg config.Config) Settings {
	return Settings{
		SeedDemoData:    cfg.App.SeedDemoData,
		WalletSession:   cfg.JWT.ExpirationTime,
		FrontendOrigins: cfg.App.FrontendOrigins(),
		PublicAPIURL:    cfg.App.PublicAPIURL,
		Chain:           cfg.Chain,
	}
}

// Options are the injectable parts of the service. Zero values pick the
// production defaults.
type Options struct {
	// Clock is the source of "now" (default: the system clock).
	Clock clock.Clock
	// Rolls is the deterministic random source for disease rolls
	// (default: a hash of fish id and time bucket).
	Rolls sim.Source
	// Seed seeds the generator for genes, egg rolls and market stock
	// (default: a random seed).
	Seed uint64
	// Signer signs mint vouchers and Chain reads the fish contract. Minting
	// is switched on only when both are given and agree on the contract and
	// the chain; leave them nil to run without a blockchain.
	Signer VoucherSigner
	Chain  ChainReader
	// ReceiptWait is how long a mint confirmation waits for its transaction
	// to reach a block before it answers TX_NOT_CONFIRMED (default: 4
	// seconds; negative: do not wait).
	ReceiptWait time.Duration
}

// Service implements the game on top of the repository.
type Service struct {
	repo     *repository.Repository
	clock    clock.Clock
	tokens   *auth.Tokens
	rolls    sim.Source
	rng      *lockedRand
	settings Settings
	// houseID caches the id of the system keeper that stocks the market.
	houseID atomic.Uint64

	// signer and chain are both set or both nil: see ChainEnabled.
	signer      VoucherSigner
	chain       ChainReader
	receiptWait time.Duration
	// signInBudget is what a wallet sign-in may spend checking the chain.
	signInBudget time.Duration
	// custodianID caches the id of the system keeper that holds fish whose
	// token belongs to a wallet without a keeper.
	custodianID atomic.Uint64
}

func New(repo *repository.Repository, tokens *auth.Tokens, settings Settings, options Options) *Service {
	if options.Clock == nil {
		options.Clock = clock.System{}
	}
	if options.Rolls == nil {
		options.Rolls = sim.HashSource{Seed: 0xba0f15}
	}
	seed := options.Seed
	if seed == 0 {
		var raw [8]byte
		if _, err := crand.Read(raw[:]); err == nil {
			seed = binary.LittleEndian.Uint64(raw[:])
		} else {
			seed = uint64(time.Now().UnixNano())
		}
	}
	if settings.WalletSession <= 0 {
		settings.WalletSession = 24 * time.Hour
	}
	settings.Chain.VoucherTTL = config.ClampVoucherTTL(settings.Chain.VoucherTTL)
	if options.ReceiptWait == 0 {
		options.ReceiptWait = defaultReceiptWait
	}

	service := &Service{
		repo:        repo,
		clock:       options.Clock,
		tokens:      tokens,
		rolls:       options.Rolls,
		rng:         &lockedRand{rand: rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))},
		settings:    settings,
		receiptWait: options.ReceiptWait,

		signInBudget: signInSyncBudget,
	}
	if options.Signer != nil && options.Chain != nil {
		if problem := chainMismatch(options.Signer, options.Chain, settings.Chain.ChainID); problem != "" {
			slog.Error("minting is switched off: " + problem)
		} else {
			service.signer, service.chain = options.Signer, options.Chain
		}
	}
	return service
}

// Repository exposes the data layer to code that extends the service.
func (s *Service) Repository() *repository.Repository { return s.repo }

// Now is the current game time.
func (s *Service) Now() time.Time { return s.clock.Now().UTC() }

// lockedRand makes a math/rand generator safe for concurrent requests.
type lockedRand struct {
	mu   sync.Mutex
	rand *rand.Rand
}

func (l *lockedRand) Float64() float64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rand.Float64()
}

func (l *lockedRand) IntN(n int) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rand.IntN(n)
}

func (l *lockedRand) Uint64() uint64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.rand.Uint64()
}
