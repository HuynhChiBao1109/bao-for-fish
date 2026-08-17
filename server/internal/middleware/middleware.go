package middleware

import (
	"net/http"
	"strings"

	"server/internal/repository"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

const PlayerIDKey = "player_id"

func CORS(frontendURL string) gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin != "" && (origin == frontendURL || frontendURL == "*") {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
		}
		c.Header("Access-Control-Allow-Headers", "Content-Type, X-Wallet-Address")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func RequireWallet(repository *repository.GameRepository) gin.HandlerFunc {
	return func(c *gin.Context) {
		wallet := strings.TrimSpace(c.GetHeader("X-Wallet-Address"))
		if wallet == "" {
			response.Fail(c, http.StatusUnauthorized, "WALLET_REQUIRED", "Connect your wallet before using this feature.", nil)
			return
		}

		player, err := repository.PlayerByWallet(c.Request.Context(), wallet)
		if err != nil {
			response.Fail(c, http.StatusUnauthorized, "WALLET_NOT_CONNECTED", "This wallet does not have a Bao for Fish session.", nil)
			return
		}
		c.Set(PlayerIDKey, player.ID)
		c.Next()
	}
}
