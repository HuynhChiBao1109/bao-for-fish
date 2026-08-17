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
	}

	db, err := database.Open(cfg)
	if err != nil {
		slog.Error("database startup failed", "error", err)
		os.Exit(1)
	}
	if cfg.App.AutoMigrate {
		if err := database.Migrate(db); err != nil {
			slog.Error("database migration failed", "error", err)
			os.Exit(1)
		}
	}

	repository := repository.New(db, cfg.App.ContractAddress, cfg.App.SeedDemoData)
	if err := repository.SeedCatalog(context.Background()); err != nil {
		slog.Error("decoration catalog seed failed", "error", err)
		os.Exit(1)
	}
	gameService := service.New(repository)
	h := handler.New(gameService, db)
	router := route.New(h, repository, cfg.App.FrontendURL)

	server := &http.Server{
		Addr:         cfg.Server.Address(),
		Handler:      router,
		ReadTimeout:  cfg.Server.ReadTimeout,
		WriteTimeout: cfg.Server.WriteTimeout,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		slog.Info("Bao for Fish API started", "address", server.Addr, "environment", cfg.Server.Env)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("http server failed", "error", err)
			os.Exit(1)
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
