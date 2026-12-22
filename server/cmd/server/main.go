package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"server/config"
	"server/internal/auth"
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
	game := service.New(repo, auth.NewTokens(cfg.JWT.SecretKey, clk), service.SettingsFrom(cfg), service.Options{Clock: clk})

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
			"minting_enabled", cfg.Chain.Enabled(),
		)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("http server failed", err)
		}
	}()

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

func fatal(message string, err error) {
	slog.Error(message, "error", err)
	os.Exit(1)
}
