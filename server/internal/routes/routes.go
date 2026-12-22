package route

import (
	"server/internal/handler"
	"server/internal/middleware"

	"github.com/gin-gonic/gin"
)

// New builds the router. origins are the allowed frontend origins ("*" for any).
func New(h *handler.Handler, authenticator middleware.Authenticator, origins []string) *gin.Engine {
	router := gin.New()
	router.HandleMethodNotAllowed = true
	router.Use(gin.Logger(), gin.Recovery(), middleware.CORS(origins))
	router.NoRoute(h.NotFound)
	router.NoMethod(h.NotFound)

	api := router.Group("/api/v1")

	// Public
	api.GET("/health", h.Health)
	api.GET("/catalog", h.Catalog)
	api.GET("/chain/config", h.ChainConfig)
	api.POST("/auth/guest", h.Guest)
	api.POST("/auth/nonce", h.Nonce)
	api.POST("/auth/verify", h.Verify)

	// Everything below needs "Authorization: Bearer <token>".
	keeper := api.Group("", middleware.RequireAuth(authenticator))

	keeper.GET("/bootstrap", h.Bootstrap)
	keeper.PATCH("/player", h.RenamePlayer)

	keeper.POST("/fish/:id/feed", h.FeedFish)
	keeper.POST("/fish/:id/play", h.PlayWithFish)
	keeper.POST("/fish/:id/treat", h.TreatFish)
	keeper.POST("/fish/:id/move", h.MoveFish)
	keeper.PATCH("/fish/:id", h.RenameFish)

	keeper.PATCH("/tank", h.UpdateTank)
	keeper.POST("/tank/feed-all", h.FeedAll)
	keeper.POST("/tank/water-change", h.ChangeWater)
	keeper.POST("/tank/clean-filter", h.CleanFilter)
	keeper.POST("/tank/test-water", h.TestWater)
	keeper.GET("/tank/readings", h.WaterReadings)

	keeper.GET("/shop", h.Shop)
	keeper.POST("/shop/:code/purchase", h.Purchase)

	keeper.GET("/hatchery/preview", h.PreviewBreeding)
	keeper.POST("/hatchery/breed", h.Breed)
	keeper.POST("/hatchery/eggs/:id/hatch", h.HatchEgg)

	keeper.GET("/market/listings", h.Listings)
	keeper.POST("/market/listings", h.CreateListing)
	keeper.DELETE("/market/listings/:id", h.CancelListing)
	keeper.POST("/market/listings/:id/buy", h.BuyListing)

	keeper.GET("/journal", h.Journal)
	keeper.POST("/daily-tasks/claim", h.ClaimDailyTasks)
	keeper.GET("/achievements", h.Achievements)
	keeper.GET("/stats", h.Stats)

	registerChainRoutes(api, keeper, h)
	return router
}

// registerChainRoutes adds the blockchain endpoints. GET /chain/config is
// served with the other public routes above.
//
// Minting and the ownership check need a wallet: a guest is turned away with
// WALLET_REQUIRED. The two token routes are public and answer in the shape
// the ERC-721 metadata standard defines, without the API envelope, because
// wallets and marketplaces read them.
func registerChainRoutes(public, keeper *gin.RouterGroup, h *handler.Handler) {
	public.GET("/metadata/fish/:tokenId", h.TokenMetadata)
	public.GET("/metadata/fish/:tokenId/image.svg", h.TokenImage)

	wallet := keeper.Group("", middleware.RequireWalletKeeper())
	wallet.POST("/fish/:id/mint/voucher", h.MintVoucher)
	wallet.POST("/fish/:id/mint/confirm", h.ConfirmMint)
	wallet.POST("/chain/sync", h.SyncChain)
}
