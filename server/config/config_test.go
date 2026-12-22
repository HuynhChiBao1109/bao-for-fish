package config

import (
	"os"
	"reflect"
	"testing"
	"time"
)

// clearEnv makes Load fall back to its defaults for every key it reads. The
// keys are unset, not emptied: for CHAIN_EXPLORER_URL an empty value means
// "no explorer". t.Setenv puts the old values back when the test ends.
func clearEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"PORT", "HOST", "APP_ENV", "READ_TIMEOUT", "WRITE_TIMEOUT", "DATABASE_URL",
		"POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "POSTGRES_SSLMODE",
		"REDIS_URL", "JWT_SECRET", "JWT_EXPIRATION", "FRONTEND_URL", "PUBLIC_API_URL", "AUTO_MIGRATE", "SEED_DEMO_DATA",
		"CHAIN_ID", "CHAIN_NAME", "CHAIN_CURRENCY", "CHAIN_EXPLORER_URL", "CHAIN_PUBLIC_RPC",
		"BLOCKCHAIN_RPC", "CONTRACT_ADDRESS", "MINTER_PRIVATE_KEY", "MINT_VOUCHER_TTL",
	} {
		t.Setenv(key, "")
		if err := os.Unsetenv(key); err != nil {
			t.Fatalf("unset %s: %v", key, err)
		}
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
		VoucherTTL: 15 * time.Minute,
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

// A local chain has no block explorer. "CHAIN_EXPLORER_URL=" must say so
// instead of falling back to the Amoy explorer, or the client links every
// local transaction to a page that does not exist.
func TestExplorerURLCanBeSwitchedOff(t *testing.T) {
	clearEnv(t)
	if got := Load().Chain.ExplorerURL; got != "https://amoy.polygonscan.com" {
		t.Fatalf("unset explorer = %q, want the Amoy default", got)
	}
	for _, empty := range []string{"", "   "} {
		t.Setenv("CHAIN_EXPLORER_URL", empty)
		if got := Load().Chain.ExplorerURL; got != "" {
			t.Fatalf("CHAIN_EXPLORER_URL=%q gives %q, want no explorer", empty, got)
		}
	}
}

func TestVoucherTTL(t *testing.T) {
	cases := map[string]time.Duration{
		"":      15 * time.Minute, // not set
		"10m":   10 * time.Minute,
		"90s":   90 * time.Second,
		"5s":    time.Minute, // too short to get a transaction mined
		"6h":    time.Hour,   // a forgotten voucher must not block a fish for hours
		"0":     15 * time.Minute,
		"-5m":   15 * time.Minute,
		"soon":  15 * time.Minute,
		" 20m ": 20 * time.Minute,
	}
	for value, want := range cases {
		clearEnv(t)
		if value != "" {
			t.Setenv("MINT_VOUCHER_TTL", value)
		}
		if got := Load().Chain.VoucherTTL; got != want {
			t.Errorf("MINT_VOUCHER_TTL=%q gives %s, want %s", value, got, want)
		}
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
