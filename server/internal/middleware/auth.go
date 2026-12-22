package middleware

import (
	"context"
	"strings"

	"server/internal/apperror"
	"server/internal/model"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

const (
	// PlayerIDKey holds the signed-in keeper's id (uint) in the gin context.
	PlayerIDKey = "player_id"
	// PlayerKey holds the signed-in keeper (*model.Player) as it was when the
	// request arrived.
	PlayerKey = "player"
)

// Authenticator resolves a session token to a keeper.
type Authenticator interface {
	Authenticate(ctx context.Context, token string) (*model.Player, error)
}

// BearerToken reads the token from "Authorization: Bearer <token>" ("" if
// the header is missing or has another scheme).
func BearerToken(c *gin.Context) string {
	scheme, token, found := strings.Cut(strings.TrimSpace(c.GetHeader("Authorization")), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return ""
	}
	return strings.TrimSpace(token)
}

// RequireAuth rejects requests without a valid session token with 401
// UNAUTHORIZED and stores the keeper in the context for the handlers.
func RequireAuth(authenticator Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		token := BearerToken(c)
		if token == "" {
			response.Error(c, apperror.ErrUnauthorized)
			return
		}
		player, err := authenticator.Authenticate(c.Request.Context(), token)
		if err != nil {
			response.Error(c, err)
			return
		}
		c.Set(PlayerIDKey, player.ID)
		c.Set(PlayerKey, player)
		c.Next()
	}
}

// RequireWalletKeeper rejects guest keepers with 403 WALLET_REQUIRED. Put it
// after RequireAuth on routes that need a wallet, such as minting.
func RequireWalletKeeper() gin.HandlerFunc {
	return func(c *gin.Context) {
		if player := Player(c); player == nil || !player.HasWallet() {
			response.Error(c, apperror.ErrWalletRequired)
			return
		}
		c.Next()
	}
}

// PlayerID is the signed-in keeper's id (0 outside RequireAuth).
func PlayerID(c *gin.Context) uint {
	value, _ := c.Get(PlayerIDKey)
	id, _ := value.(uint)
	return id
}

// Player is the signed-in keeper (nil outside RequireAuth).
func Player(c *gin.Context) *model.Player {
	value, _ := c.Get(PlayerKey)
	player, _ := value.(*model.Player)
	return player
}
