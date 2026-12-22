package auth

import (
	"strings"
	"testing"
	"time"

	"server/internal/clock"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
)

var now = time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)

func TestTokenRoundTrip(t *testing.T) {
	clk := clock.NewFake(now)
	tokens := NewTokens("secret", clk)

	token, expiresAt, err := tokens.Issue(42, true, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if !expiresAt.Equal(now.Add(time.Hour)) {
		t.Fatalf("expires at %s, want one hour from now", expiresAt)
	}
	if id, err := tokens.Parse(token); err != nil || id != 42 {
		t.Fatalf("Parse = %d, %v; want 42", id, err)
	}

	clk.Advance(59 * time.Minute)
	if _, err := tokens.Parse(token); err != nil {
		t.Fatalf("token rejected before it expired: %v", err)
	}
	clk.Advance(2 * time.Minute)
	if _, err := tokens.Parse(token); err == nil {
		t.Fatal("an expired token must be rejected")
	}
}

func TestTokenRejectsForgeries(t *testing.T) {
	clk := clock.NewFake(now)
	token, _, err := NewTokens("secret", clk).Issue(7, false, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewTokens("another secret", clk).Parse(token); err == nil {
		t.Fatal("a token signed with another secret must be rejected")
	}
	for _, bad := range []string{"", "not-a-token", token[:len(token)-2] + "xx",
		// {"alg":"none"} header with the same claims
		"eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + strings.Split(token, ".")[1] + "."} {
		if _, err := NewTokens("secret", clk).Parse(bad); err == nil {
			t.Fatalf("token %q must be rejected", bad)
		}
	}
}

func TestChallengeMessageTemplate(t *testing.T) {
	message := ChallengeMessage("0x52908400098527886e0f7030069857d2e4169ee7", "http://localhost:4000", 80002, "abc123", now)
	want := "Bao for Fish wants you to sign in with your wallet:\n" +
		"0x52908400098527886E0F7030069857D2E4169EE7\n\n" +
		"Sign this message to prove you own this wallet. It costs no gas and sends no transaction.\n\n" +
		"URI: http://localhost:4000\n" +
		"Chain ID: 80002\n" +
		"Nonce: abc123\n" +
		"Issued At: 2026-03-01T12:00:00Z"
	if message != want {
		t.Fatalf("message =\n%s\nwant\n%s", message, want)
	}
}

func TestVerifyPersonalSign(t *testing.T) {
	key, err := crypto.GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	wallet := crypto.PubkeyToAddress(key.PublicKey).Hex()
	message := ChallengeMessage(wallet, "http://localhost:4000", 80002, "abc123", now)

	raw, err := crypto.Sign(accounts.TextHash([]byte(message)), key)
	if err != nil {
		t.Fatal(err)
	}
	low := hexutil.Encode(raw) // recovery byte 0 or 1
	raw[crypto.RecoveryIDOffset] += 27
	high := hexutil.Encode(raw) // recovery byte 27 or 28, as wallets send it

	for name, signature := range map[string]string{"v 0/1": low, "v 27/28": high} {
		if err := VerifyPersonalSign(wallet, message, signature); err != nil {
			t.Fatalf("%s: valid signature rejected: %v", name, err)
		}
		if err := VerifyPersonalSign(strings.ToLower(wallet), message, signature); err != nil {
			t.Fatalf("%s: lower-case wallet rejected: %v", name, err)
		}
	}

	if err := VerifyPersonalSign(wallet, message+" ", high); err == nil {
		t.Fatal("a signature of another message must be rejected")
	}
	if err := VerifyPersonalSign("0x1111111111111111111111111111111111111111", message, high); err == nil {
		t.Fatal("a signature by another wallet must be rejected")
	}
	for _, bad := range []string{"", "0x", "0x1234", "zz", high[:len(high)-2] + "63"} {
		if err := VerifyPersonalSign(wallet, message, bad); err == nil {
			t.Fatalf("malformed signature %q must be rejected", bad)
		}
	}
}

func TestWalletFormat(t *testing.T) {
	if !ValidWallet("0x52908400098527886E0F7030069857D2E4169EE7") {
		t.Fatal("a 40-hex address is valid")
	}
	for _, bad := range []string{"", "0x123", "52908400098527886E0F7030069857D2E4169EE7", "0xZZ908400098527886E0F7030069857D2E4169EE7"} {
		if ValidWallet(bad) {
			t.Fatalf("%q must not be a valid wallet", bad)
		}
	}
	if got := NormalizeWallet(" 0x52908400098527886E0F7030069857D2E4169EE7 "); got != "0x52908400098527886e0f7030069857d2e4169ee7" {
		t.Fatalf("normalized = %q", got)
	}
	first, _ := NewNonce()
	second, _ := NewNonce()
	if len(first) != 32 || first == second {
		t.Fatalf("nonces %q and %q must be 32 hex characters and differ", first, second)
	}
}
