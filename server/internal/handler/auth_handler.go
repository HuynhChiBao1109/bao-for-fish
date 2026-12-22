package handler

import (
	"server/internal/dto"
	"server/internal/middleware"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

type nonceRequest struct {
	WalletAddress string `json:"wallet_address" binding:"required"`
}

type verifyRequest struct {
	WalletAddress string `json:"wallet_address" binding:"required"`
	Signature     string `json:"signature" binding:"required"`
}

// Catalog is GET /catalog.
func (h *Handler) Catalog(c *gin.Context) {
	c.Header("Cache-Control", "public, max-age=300")
	response.OK(c, h.service.Catalog())
}

// ChainConfig is GET /chain/config.
func (h *Handler) ChainConfig(c *gin.Context) {
	response.OK(c, h.service.ChainConfig())
}

// Guest is POST /auth/guest.
func (h *Handler) Guest(c *gin.Context) {
	result, err := h.service.SignInGuest(c.Request.Context())
	respondAuth(c, result, err)
}

// Nonce is POST /auth/nonce.
func (h *Handler) Nonce(c *gin.Context) {
	var request nonceRequest
	if !bindJSON(c, &request, "Send the wallet to sign in with as wallet_address.") {
		return
	}
	result, err := h.service.WalletChallenge(c.Request.Context(), request.WalletAddress, c.GetHeader("Origin"))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// Verify is POST /auth/verify. A guest token in the Authorization header
// lets the guest keep its progress under the wallet.
func (h *Handler) Verify(c *gin.Context) {
	var request verifyRequest
	if !bindJSON(c, &request, "Send wallet_address and the signature of the sign-in message.") {
		return
	}
	result, err := h.service.VerifyWallet(c.Request.Context(), request.WalletAddress, request.Signature, middleware.BearerToken(c))
	respondAuth(c, result, err)
}

func respondAuth(c *gin.Context, result *dto.AuthResult, err error) {
	if err != nil {
		response.Error(c, err)
		return
	}
	if result.Created {
		response.Created(c, result)
		return
	}
	response.OK(c, result)
}

// Bootstrap is GET /bootstrap.
func (h *Handler) Bootstrap(c *gin.Context) {
	snapshot, err := h.service.Bootstrap(c.Request.Context(), playerID(c))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, snapshot)
}

type renamePlayerRequest struct {
	DisplayName string `json:"display_name" binding:"required"`
}

// RenamePlayer is PATCH /player.
func (h *Handler) RenamePlayer(c *gin.Context) {
	var request renamePlayerRequest
	if !bindJSON(c, &request, "Send the new keeper name as display_name (2 to 40 characters).") {
		return
	}
	result, err := h.service.RenamePlayer(c.Request.Context(), playerID(c), request.DisplayName)
	respond(c, result, err)
}
