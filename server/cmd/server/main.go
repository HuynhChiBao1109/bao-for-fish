package main

import (
	"context"
	"errors"
	"log/slog"
	"math/big"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"server/config"
	"server/internal/auth"
	"server/internal/chain"
	"server/internal/clock"
	"server/internal/database"
	"server/internal/handler"
	"server/internal/repository"
	route "server/internal/routes"
	"server/internal/service"

	"github.com/gin-gonic/gin"
)

func main() {
	cfg := config.Load()
	if cfg.Server.Env == "production" {
		gin.SetMode(gin.ReleaseMode)
		if cfg.JWT.SecretKey == "change-me-in-production" {
			slog.Warn("JWT_SECRET still has its default value; set a long random secret before going live")
		}
	}

	clk := clock.System{}
	db, err := database.Open(cfg, clk)
	if err != nil {
		fatal("database startup failed", err)
	}
	if cfg.App.AutoMigrate {
		if err := database.Migrate(db); err != nil {
			fatal("database migration failed", err)
		}
	}

	repo := repository.New(db)
	options := service.Options{Clock: clk}
	connectChain(cfg.Chain, &options)
	game := service.New(repo, auth.NewTokens(cfg.JWT.SecretKey, clk), service.SettingsFrom(cfg), options)

	startup, cancelStartup := context.WithTimeout(context.Background(), 2*time.Minute)
	if err := prepare(startup, game); err != nil {
		cancelStartup()
		fatal("game data startup failed", err)
	}
	cancelStartup()

	router := route.New(handler.New(game, repo), game, cfg.App.FrontendOrigins())
	server := &http.Server{
		Addr:         cfg.Server.Address(),
		Handler:      router,
		ReadTimeout:  cfg.Server.ReadTimeout,
		WriteTimeout: cfg.Server.WriteTimeout,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		slog.Info("Bao for Fish API started",
			"address", server.Addr,
			"environment", cfg.Server.Env,
			"minting_enabled", game.ChainEnabled(),
		)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("http server failed", err)
		}
	}()

	// Never part of the startup: a slow or unreachable node must not keep
	// the game from starting.
	if game.ChainEnabled() {
		go checkChain(game)
	}

	shutdownSignal := make(chan os.Signal, 1)
	signal.Notify(shutdownSignal, syscall.SIGINT, syscall.SIGTERM)
	<-shutdownSignal

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		slog.Error("graceful shutdown failed", "error", err)
	}
}

// prepare brings the stored game data in line with this version of the
// server. Every step is idempotent, so it is safe on every start.
func prepare(ctx context.Context, game *service.Service) error {
	if err := game.SeedCatalog(ctx); err != nil {
		return err
	}
	if _, err := game.UpgradeLegacyWorlds(ctx); err != nil {
		return err
	}
	return game.EnsureHouseStock(ctx)
}

// connectChain builds the voucher signer and the contract reader from the
// configuration and puts them into the service options. When a setting is
// missing or unusable it logs why and leaves both out: the game then runs
// with minting switched off. Nothing is sent to the node here, and the
// minter key never appears in a log line: the errors of package chain do not
// contain it.
func connectChain(cfg config.ChainSetting, options *service.Options) {
	if !cfg.Enabled() {
		if cfg.RPCURL != "" || cfg.ContractAddress != "" || cfg.MinterPrivateKey != "" {
			slog.Warn("minting is switched off: BLOCKCHAIN_RPC, CONTRACT_ADDRESS and MINTER_PRIVATE_KEY must all be set",
				"blockchain_rpc_set", cfg.RPCURL != "",
				"contract_address_set", cfg.ContractAddress != "",
				"minter_private_key_set", cfg.MinterPrivateKey != "",
			)
		}
		return
	}
	signer, err := chain.NewSigner(cfg.MinterPrivateKey, big.NewInt(cfg.ChainID), cfg.ContractAddress)
	if err != nil {
		slog.Error("minting is switched off: MINTER_PRIVATE_KEY, CHAIN_ID or CONTRACT_ADDRESS cannot be used", "error", err)
		return
	}
	rpc, err := chain.NewRPCClient(cfg.RPCURL)
	if err != nil {
		slog.Error("minting is switched off: BLOCKCHAIN_RPC cannot be used", "error", err)
		return
	}
	reader, err := chain.NewHTTPReader(rpc, cfg.ContractAddress)
	if err != nil {
		slog.Error("minting is switched off: CONTRACT_ADDRESS cannot be used", "error", err)
		return
	}
	options.Signer, options.Chain = signer, reader
	slog.Info("minting is switched on",
		"chain_id", cfg.ChainID,
		"contract", chain.AddressHex(signer.Contract()),
		"minter", chain.AddressHex(signer.Address()),
		"voucher_ttl", config.ClampVoucherTTL(cfg.VoucherTTL).String(),
	)
}

// checkChain asks the node, once and in the background, whether it serves
// the configured chain and whether the minter key may mint. It only logs.
func checkChain(game *service.Service) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	problems, err := game.CheckChainSetup(ctx)
	switch {
	case err != nil:
		slog.Warn("the blockchain setup could not be checked; mint and sync requests answer CHAIN_UNAVAILABLE while the node cannot be reached", "error", err)
	case len(problems) == 0:
		slog.Info("blockchain setup checked: the node serves the configured chain and the minter key holds MINTER_ROLE")
	default:
		for _, problem := range problems {
			slog.Warn("blockchain setup problem: " + problem)
		}
	}
}

func fatal(message string, err error) {
	slog.Error(message, "error", err)
	os.Exit(1)
}
