// Package auth issues and checks session tokens and verifies wallet signatures.
package auth

import (
	"errors"
	"strconv"
	"time"

	"server/internal/clock"

	"github.com/golang-jwt/jwt/v5"
)

// ErrInvalidToken is returned for a missing, malformed, forged or expired token.
var ErrInvalidToken = errors.New("invalid session token")

// Claims are the contents of a session token. The subject is the player id.
type Claims struct {
	// Guest records whether the keeper was a guest when the token was issued.
	// It is informational: the database decides what a keeper may do.
	Guest bool `json:"gst,omitempty"`
	jwt.RegisteredClaims
}

// Tokens signs and verifies HS256 session tokens.
type Tokens struct {
	secret []byte
	clock  clock.Clock
}

func NewTokens(secret string, clk clock.Clock) *Tokens {
	return &Tokens{secret: []byte(secret), clock: clk}
}

// Issue signs a token for a player that expires after lifetime.
func (t *Tokens) Issue(playerID uint, guest bool, lifetime time.Duration) (token string, expiresAt time.Time, err error) {
	now := t.clock.Now()
	expiresAt = now.Add(lifetime).Truncate(time.Second)
	claims := Claims{
		Guest: guest,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   strconv.FormatUint(uint64(playerID), 10),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}
	token, err = jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(t.secret)
	return token, expiresAt, err
}

// Parse verifies a token and returns the player id it was issued for.
func (t *Tokens) Parse(token string) (uint, error) {
	var claims Claims
	parsed, err := jwt.ParseWithClaims(token, &claims,
		func(*jwt.Token) (any, error) { return t.secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithExpirationRequired(),
		jwt.WithTimeFunc(t.clock.Now),
	)
	if err != nil || !parsed.Valid {
		return 0, ErrInvalidToken
	}
	id, err := strconv.ParseUint(claims.Subject, 10, 64)
	if err != nil || id == 0 {
		return 0, ErrInvalidToken
	}
	return uint(id), nil
}
