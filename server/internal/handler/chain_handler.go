package handler

import (
	"net/http"
	"time"

	"server/internal/service"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

type confirmMintRequest struct {
	TxHash string `json:"tx_hash" binding:"required"`
}

// metadataCache is how long a wallet or marketplace may reuse token metadata.
// Short, because level, life stage and the picture change as the fish grows.
const metadataCache = "public, max-age=60"

// allowTime lets a request that waits for the blockchain outlive the
// server's WRITE_TIMEOUT: the service ends such a request on its own budget
// and must still be able to send its answer. Where the connection cannot
// move its deadlines the server's timeouts simply stay in force.
func allowTime(c *gin.Context, budget time.Duration) {
	controller := http.NewResponseController(c.Writer)
	deadline := time.Now().Add(budget + 10*time.Second)
	_ = controller.SetReadDeadline(deadline)
	_ = controller.SetWriteDeadline(deadline)
}

// MintVoucher is POST /fish/:id/mint/voucher: the server signs the permission
// to mint this fish to the keeper's wallet.
func (h *Handler) MintVoucher(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	result, err := h.service.MintVoucher(c.Request.Context(), playerID(c), fishID)
	if err != nil {
		response.Error(c, err)
		return
	}
	// A signed voucher is as good as the mint itself: keep it out of caches.
	c.Header("Cache-Control", "no-store")
	response.OK(c, result)
}

// ConfirmMint is POST /fish/:id/mint/confirm: the keeper reports the mint
// transaction and the server verifies it on-chain.
func (h *Handler) ConfirmMint(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request confirmMintRequest
	if !bindJSON(c, &request, "Send the hash of the mint transaction as tx_hash.") {
		return
	}
	allowTime(c, service.ConfirmBudget)
	result, err := h.service.ConfirmMint(c.Request.Context(), playerID(c), fishID, request.TxHash)
	respond(c, result, err)
}

// SyncChain is POST /chain/sync: read who owns the keeper's tokens and bring
// the tank in line.
func (h *Handler) SyncChain(c *gin.Context) {
	allowTime(c, service.SyncBudget)
	result, err := h.service.SyncChain(c.Request.Context(), playerID(c))
	respond(c, result, err)
}

// publicToken sets the headers of the two token routes. Wallets and
// marketplaces fetch them from their own origins, so any origin may read
// them, whatever FRONTEND_URL allows for the rest of the API. An answer may
// be reused for a short while; a refusal may not, because a token can be
// minted a moment later.
func publicToken(c *gin.Context, found bool) {
	c.Header("Access-Control-Allow-Origin", "*")
	c.Writer.Header().Del("Vary")
	c.Header("X-Content-Type-Options", "nosniff")
	if found {
		c.Header("Cache-Control", metadataCache)
	} else {
		c.Header("Cache-Control", "no-store")
	}
}

// TokenMetadata is GET /metadata/fish/:tokenId: the ERC-721 metadata JSON,
// as the standard defines it and without the API envelope.
func (h *Handler) TokenMetadata(c *gin.Context) {
	metadata, err := h.service.TokenMetadata(c.Request.Context(), c.Param("tokenId"))
	publicToken(c, err == nil)
	if err != nil {
		response.Error(c, err)
		return
	}
	c.JSON(http.StatusOK, metadata)
}

// TokenImage is GET /metadata/fish/:tokenId/image.svg: the token's picture.
func (h *Handler) TokenImage(c *gin.Context) {
	image, err := h.service.TokenImage(c.Request.Context(), c.Param("tokenId"))
	publicToken(c, err == nil)
	if err != nil {
		response.Error(c, err)
		return
	}
	// The picture carries a name a keeper chose. It is escaped when drawn;
	// this makes sure a browser opening the file directly runs nothing in it.
	c.Header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	c.Data(http.StatusOK, "image/svg+xml", image)
}
