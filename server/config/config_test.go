package config

import (
	"reflect"
	"testing"
	"time"
)

// clearEnv makes Load fall back to its defaults for every key it reads.
func clearEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"PORT", "HOST", "APP_ENV", "READ_TIMEOUT", "WRITE_TIMEOUT", "DATABASE_URL",
		"POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "POSTGRES_SSLMODE",
		"REDIS_URL", "JWT_SECRET", "JWT_EXPIRATION", "FRONTEND_URL", "PUBLIC_API_URL", "AUTO_MIGRATE", "SEED_DEMO_DATA",
		"CHAIN_ID", "CHAIN_NAME", "CHAIN_CURRENCY", "CHAIN_EXPLORER_URL", "CHAIN_PUBLIC_RPC",
		"BLOCKCHAIN_RPC", "CONTRACT_ADDRESS", "MINTER_PRIVATE_KEY",
	} {
		t.Setenv(key, "")
	}
}

func TestDefaults(t *testing.T) {
	clearEnv(t)
	cfg := Load()

	if cfg.Server.Port != "4001" || cfg.Server.Address() != "0.0.0.0:4001" {
		t.Fatalf("server = %+v", cfg.Server)
	}
	if cfg.JWT.ExpirationTime != 24*time.Hour {
		t.Fatalf("wallet sessions last %s, want 24h", cfg.JWT.ExpirationTime)
	}
	wantApp := AppSetting{
		FrontendURL: "http://localhost:4000", PublicAPIURL: "http://localhost:4001/api/v1",
		AutoMigrate: true, SeedDemoData: true,
	}
	if cfg.App != wantApp {
		t.Fatalf("app = %+v, want %+v", cfg.App, wantApp)
	}
	wantChain := ChainSetting{
		ChainID: 80002, Name: "Polygon Amoy", CurrencySymbol: "POL",
		ExplorerURL: "https://amoy.polygonscan.com", PublicRPCURL: "https://polygon-amoy.drpc.org",
	}
	if cfg.Chain != wantChain {
		t.Fatalf("chain = %+v, want %+v", cfg.Chain, wantChain)
	}
	if cfg.Chain.Enabled() {
		t.Fatal("minting must be off by default")
	}
}

func TestChainFromEnvironment(t *testing.T) {
	clearEnv(t)
	t.Setenv("CHAIN_ID", "137")
	t.Setenv("CHAIN_NAME", "Polygon")
	t.Setenv("CHAIN_EXPLORER_URL", "https://polygonscan.com/")
	t.Setenv("BLOCKCHAIN_RPC", "https://rpc.example")
	t.Setenv("CONTRACT_ADDRESS", "0x00000000000000000000000000000000000000aa")
	t.Setenv("PUBLIC_API_URL", "https://api.example/api/v1/")

	cfg := Load()
	if cfg.Chain.ChainID != 137 || cfg.Chain.Name != "Polygon" || cfg.Chain.ExplorerURL != "https://polygonscan.com" {
		t.Fatalf("chain = %+v", cfg.Chain)
	}
	if cfg.App.PublicAPIURL != "https://api.example/api/v1" {
		t.Fatalf("public API URL = %q, want no trailing slash", cfg.App.PublicAPIURL)
	}
	if cfg.Chain.Enabled() {
		t.Fatal("minting needs the minter key as well")
	}
	t.Setenv("MINTER_PRIVATE_KEY", "0xabc")
	if !Load().Chain.Enabled() {
		t.Fatal("minting must be on once RPC, contract and key are set")
	}
}

func TestFrontendOrigins(t *testing.T) {
	cases := map[string][]string{
		"http://localhost:4000":                          {"http://localhost:4000"},
		"http://localhost:4000/, https://fish.example ,": {"http://localhost:4000", "https://fish.example"},
		"*": {"*"},
		"":  nil,
	}
	for value, want := range cases {
		if got := (AppSetting{FrontendURL: value}).FrontendOrigins(); !reflect.DeepEqual(got, want) {
			t.Fatalf("FrontendOrigins(%q) = %v, want %v", value, got, want)
		}
	}
}
