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
	Chain    ChainSetting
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
	SecretKey string
	// ExpirationTime is how long a wallet session lasts. Guest sessions
	// always last 30 days.
	ExpirationTime time.Duration
}

type AppSetting struct {
	// FrontendURL is the raw FRONTEND_URL value: one origin, a
	// comma-separated list of origins, or "*".
	FrontendURL  string
	PublicAPIURL string
	AutoMigrate  bool
	SeedDemoData bool
}

// Mint vouchers are valid for MINT_VOUCHER_TTL, held inside this range. Too
// short and a slow transaction expires on the way; too long and a forgotten
// voucher keeps its fish "pending" for nothing.
const (
	DefaultVoucherTTL = 15 * time.Minute
	MinVoucherTTL     = time.Minute
	MaxVoucherTTL     = time.Hour
)

// ChainSetting describes the network fish are minted on. Minting is
// configured only when RPCURL, ContractAddress and MinterPrivateKey are all
// set.
type ChainSetting struct {
	ChainID        int64
	Name           string
	CurrencySymbol string
	// ExplorerURL is "" when the chain has no block explorer (a local node).
	ExplorerURL      string
	PublicRPCURL     string
	RPCURL           string
	ContractAddress  string
	MinterPrivateKey string
	// VoucherTTL is how long a mint voucher stays valid.
	VoucherTTL time.Duration
}

// Enabled reports whether minting is configured: the RPC, the contract and
// the minter key are all set. Whether the server can really mint is decided
// at startup, when the key and the address are parsed; see
// service.ChainEnabled.
func (c ChainSetting) Enabled() bool {
	return c.RPCURL != "" && c.ContractAddress != "" && c.MinterPrivateKey != ""
}

func Load() Config {
	_ = godotenv.Load()

	return Config{
		Server: ServerSetting{
			Port:         env("PORT", "4001"),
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
			FrontendURL:  env("FRONTEND_URL", "http://localhost:4000"),
			PublicAPIURL: strings.TrimRight(env("PUBLIC_API_URL", "http://localhost:4001/api/v1"), "/"),
			AutoMigrate:  boolEnv("AUTO_MIGRATE", true),
			SeedDemoData: boolEnv("SEED_DEMO_DATA", true),
		},
		Chain: ChainSetting{
			ChainID:          int64(intEnv("CHAIN_ID", 80002)),
			Name:             env("CHAIN_NAME", "Polygon Amoy"),
			CurrencySymbol:   env("CHAIN_CURRENCY", "POL"),
			ExplorerURL:      strings.TrimRight(envIfUnset("CHAIN_EXPLORER_URL", "https://amoy.polygonscan.com"), "/"),
			PublicRPCURL:     env("CHAIN_PUBLIC_RPC", "https://polygon-amoy.drpc.org"),
			RPCURL:           strings.TrimSpace(os.Getenv("BLOCKCHAIN_RPC")),
			ContractAddress:  strings.TrimSpace(os.Getenv("CONTRACT_ADDRESS")),
			MinterPrivateKey: strings.TrimSpace(os.Getenv("MINTER_PRIVATE_KEY")),
			VoucherTTL:       ClampVoucherTTL(durationEnv("MINT_VOUCHER_TTL", DefaultVoucherTTL)),
		},
	}
}

// FrontendOrigins splits FRONTEND_URL into its origins, without trailing
// slashes. A single "*" means every origin is allowed.
func (a AppSetting) FrontendOrigins() []string {
	var origins []string
	for _, part := range strings.Split(a.FrontendURL, ",") {
		if origin := strings.TrimRight(strings.TrimSpace(part), "/"); origin != "" {
			origins = append(origins, origin)
		}
	}
	return origins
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

// ClampVoucherTTL holds a voucher lifetime inside the allowed range. Zero or
// less means "not set" and gives the default.
func ClampVoucherTTL(ttl time.Duration) time.Duration {
	switch {
	case ttl <= 0:
		return DefaultVoucherTTL
	case ttl < MinVoucherTTL:
		return MinVoucherTTL
	case ttl > MaxVoucherTTL:
		return MaxVoucherTTL
	default:
		return ttl
	}
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

// envIfUnset is env for a variable whose empty value means something: the
// fallback is used only when the variable is not set at all. "KEY=" in the
// environment or in .env gives "".
func envIfUnset(key, fallback string) string {
	value, set := os.LookupEnv(key)
	if !set {
		return fallback
	}
	return strings.TrimSpace(value)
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
