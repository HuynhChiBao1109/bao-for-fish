package route

import (
	"server/internal/handler"
	"server/internal/middleware"
	"server/internal/repository"

	"github.com/gin-gonic/gin"
)

func New(h *handler.Handler, repository *repository.GameRepository, frontendURL string) *gin.Engine {
	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery(), middleware.CORS(frontendURL))

	api := router.Group("/api/v1")
	api.GET("/health", h.Health)
	api.GET("/demo/bootstrap", h.DemoBootstrap)
	api.POST("/session/wallet", h.ConnectWallet)

	protected := api.Group("")
	protected.Use(middleware.RequireWallet(repository))
	protected.GET("/bootstrap", h.Bootstrap)
	protected.GET("/fish", h.ListFish)
	protected.GET("/fish/:fishID", h.Fish)
	protected.POST("/fish/:fishID/care", h.CareForFish)
	protected.PATCH("/aquariums/:aquariumID", h.UpdateAquarium)
	protected.GET("/decorations", h.Catalog)
	protected.POST("/decorations/:code/purchase", h.PurchaseDecoration)
	protected.GET("/daily-tasks", h.DailyTasks)
	protected.POST("/daily-tasks/claim", h.ClaimDailyRewards)

	return router
}
