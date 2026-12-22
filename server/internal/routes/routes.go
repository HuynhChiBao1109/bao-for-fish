package route

import (
	"server/internal/handler"
	"server/internal/middleware"

	"github.com/gin-gonic/gin"
)

// New builds the router. origins are the allowed frontend origins ("*" for any).
//
// To add blockchain endpoints, register them in registerChainRoutes: it
// receives the group that requires a session, and
// middleware.RequireWalletKeeper() turns guests away with WALLET_REQUIRED.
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

// registerChainRoutes is where the blockchain endpoints go. They are not
// implemented yet:
//
//	POST /fish/:id/mint/voucher   keeper + RequireWalletKeeper
//	POST /fish/:id/mint/confirm   keeper + RequireWalletKeeper
//	POST /chain/sync              keeper + RequireWalletKeeper
//	GET  /metadata/fish/:tokenId  public, raw ERC-721 metadata (no envelope)
//
// GET /chain/config is already served above.
func registerChainRoutes(public, keeper *gin.RouterGroup, h *handler.Handler) {
	_, _, _ = public, keeper, h
}
