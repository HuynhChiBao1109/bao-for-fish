package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	Server   ServerSetting
	Postgres PostgresSetting
	Redis    RedisSetting
	JWT      JWTSetting
	App      AppSetting
}

type ServerSetting struct {
	Port         string
	Host         string
	Env          string
	ReadTimeout  time.Duration
	WriteTimeout time.Duration
}

type PostgresSetting struct {
	URL      string
	Host     string
	Port     int
	User     string
	Password string
	DBName   string
	SSLMode  string
}

type RedisSetting struct {
	URL string
}

type JWTSetting struct {
	SecretKey      string
	ExpirationTime time.Duration
}

type AppSetting struct {
	FrontendURL     string
	BlockchainRPC   string
	ContractAddress string
	AutoMigrate     bool
	SeedDemoData    bool
}

func Load() Config {
	_ = godotenv.Load()

	return Config{
		Server: ServerSetting{
			Port:         env("PORT", "8080"),
			Host:         env("HOST", "0.0.0.0"),
			Env:          env("APP_ENV", "development"),
			ReadTimeout:  durationEnv("READ_TIMEOUT", 10*time.Second),
			WriteTimeout: durationEnv("WRITE_TIMEOUT", 15*time.Second),
		},
		Postgres: PostgresSetting{
			URL:      strings.TrimSpace(os.Getenv("DATABASE_URL")),
			Host:     env("POSTGRES_HOST", "localhost"),
			Port:     intEnv("POSTGRES_PORT", 5432),
			User:     env("POSTGRES_USER", "postgres"),
			Password: env("POSTGRES_PASSWORD", "postgres"),
			DBName:   env("POSTGRES_DB", "bao_for_fish"),
			SSLMode:  env("POSTGRES_SSLMODE", "disable"),
		},
		Redis: RedisSetting{URL: env("REDIS_URL", "redis://localhost:6379")},
		JWT: JWTSetting{
			SecretKey:      env("JWT_SECRET", "change-me-in-production"),
			ExpirationTime: durationEnv("JWT_EXPIRATION", 24*time.Hour),
		},
		App: AppSetting{
			FrontendURL:     env("FRONTEND_URL", "http://localhost:5173"),
			BlockchainRPC:   strings.TrimSpace(os.Getenv("BLOCKCHAIN_RPC")),
			ContractAddress: strings.TrimSpace(os.Getenv("CONTRACT_ADDRESS")),
			AutoMigrate:     boolEnv("AUTO_MIGRATE", true),
			SeedDemoData:    boolEnv("SEED_DEMO_DATA", true),
		},
	}
}

func (c PostgresSetting) DSN() string {
	if c.URL != "" {
		return c.URL
	}

	return fmt.Sprintf(
		"host=%s port=%d user=%s password=%s dbname=%s sslmode=%s TimeZone=UTC",
		c.Host,
		c.Port,
		c.User,
		c.Password,
		c.DBName,
		c.SSLMode,
	)
}

func (c ServerSetting) Address() string {
	return c.Host + ":" + c.Port
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func intEnv(key string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(os.Getenv(key)))
	if err != nil {
		return fallback
	}
	return value
}

func boolEnv(key string, fallback bool) bool {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func durationEnv(key string, fallback time.Duration) time.Duration {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	parsed, err := time.ParseDuration(value)
	if err != nil {
		return fallback
	}
	return parsed
}
