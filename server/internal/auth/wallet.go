package auth

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
)

// ErrBadSignature is returned when a signature is malformed or was not made
// by the expected wallet.
var ErrBadSignature = errors.New("signature does not match wallet")

var walletPattern = regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)

// ValidWallet reports whether a string is a 0x-prefixed 20-byte address.
func ValidWallet(address string) bool {
	return walletPattern.MatchString(address)
}

// NormalizeWallet is the form addresses are stored and compared in.
func NormalizeWallet(address string) string {
	return strings.ToLower(strings.TrimSpace(address))
}

// ChecksumWallet is the EIP-55 form shown inside the sign-in message.
func ChecksumWallet(address string) string {
	return common.HexToAddress(address).Hex()
}

// NewNonce returns 16 random bytes as hex.
func NewNonce() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}

// ChallengeMessage is the exact text a wallet signs with personal_sign.
// It follows the shape of EIP-4361 (Sign-In with Ethereum).
func ChallengeMessage(wallet, uri string, chainID int64, nonce string, issuedAt time.Time) string {
	return fmt.Sprintf(
		"Bao for Fish wants you to sign in with your wallet:\n%s\n\n"+
			"Sign this message to prove you own this wallet. It costs no gas and sends no transaction.\n\n"+
			"URI: %s\nChain ID: %d\nNonce: %s\nIssued At: %s",
		ChecksumWallet(wallet), uri, chainID, nonce, issuedAt.UTC().Format(time.RFC3339),
	)
}

// VerifyPersonalSign checks that signature is an EIP-191 personal_sign
// signature of message made by wallet. The recovery byte may be 27/28 or 0/1.
func VerifyPersonalSign(wallet, message, signature string) error {
	raw, err := hexutil.Decode(strings.TrimSpace(signature))
	if err != nil || len(raw) != crypto.SignatureLength {
		return ErrBadSignature
	}
	sig := make([]byte, len(raw))
	copy(sig, raw)
	if sig[crypto.RecoveryIDOffset] >= 27 {
		sig[crypto.RecoveryIDOffset] -= 27
	}
	if sig[crypto.RecoveryIDOffset] > 1 {
		return ErrBadSignature
	}
	publicKey, err := crypto.SigToPub(accounts.TextHash([]byte(message)), sig)
	if err != nil {
		return ErrBadSignature
	}
	signer := crypto.PubkeyToAddress(*publicKey)
	if !strings.EqualFold(signer.Hex(), strings.TrimSpace(wallet)) {
		return ErrBadSignature
	}
	return nil
}
