package handler

import (
	"strings"

	"server/internal/apperror"
	"server/internal/service"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

type purchaseRequest struct {
	Quantity *int `json:"quantity"`
}

// Shop is GET /shop.
func (h *Handler) Shop(c *gin.Context) {
	items, err := h.service.Shop(c.Request.Context(), playerID(c))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, items)
}

// Purchase is POST /shop/:code/purchase. Without a body it buys one pack.
func (h *Handler) Purchase(c *gin.Context) {
	var request purchaseRequest
	if !bindOptionalJSON(c, &request, "Send quantity as a whole number from 1 to 20.") {
		return
	}
	quantity := 1
	if request.Quantity != nil {
		quantity = *request.Quantity
	}
	result, err := h.service.Purchase(c.Request.Context(), playerID(c), c.Param("code"), quantity)
	respond(c, result, err)
}

type breedRequest struct {
	ParentAID uint `json:"parent_a_id" binding:"required"`
	ParentBID uint `json:"parent_b_id" binding:"required"`
}

type hatchRequest struct {
	Name string `json:"name"`
}

// PreviewBreeding is GET /hatchery/preview?parent_a_id=&parent_b_id=.
func (h *Handler) PreviewBreeding(c *gin.Context) {
	parentA, ok := uintQuery(c, "parent_a_id")
	if !ok {
		return
	}
	parentB, ok := uintQuery(c, "parent_b_id")
	if !ok {
		return
	}
	if parentA == 0 || parentB == 0 {
		response.Error(c, apperror.With(apperror.ErrValidation, "Send both fish as parent_a_id and parent_b_id."))
		return
	}
	preview, err := h.service.PreviewBreeding(c.Request.Context(), playerID(c), parentA, parentB)
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, preview)
}

// Breed is POST /hatchery/breed.
func (h *Handler) Breed(c *gin.Context) {
	var request breedRequest
	if !bindJSON(c, &request, "Send both fish as parent_a_id and parent_b_id.") {
		return
	}
	result, err := h.service.Breed(c.Request.Context(), playerID(c), request.ParentAID, request.ParentBID)
	respond(c, result, err)
}

// HatchEgg is POST /hatchery/eggs/:id/hatch. The name is optional.
func (h *Handler) HatchEgg(c *gin.Context) {
	eggID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request hatchRequest
	if !bindOptionalJSON(c, &request, "Send the fry's name as name, or leave it empty.") {
		return
	}
	result, err := h.service.HatchEgg(c.Request.Context(), playerID(c), eggID, request.Name)
	respond(c, result, err)
}

type createListingRequest struct {
	FishID      uint `json:"fish_id" binding:"required"`
	PricePearls int  `json:"price_pearls" binding:"required"`
}

// Listings is GET /market/listings.
func (h *Handler) Listings(c *gin.Context) {
	mine, ok := boolQuery(c, "mine")
	if !ok {
		return
	}
	listings, err := h.service.Listings(c.Request.Context(), playerID(c), service.ListingQuery{
		Rarity:      strings.ToLower(strings.TrimSpace(c.Query("rarity"))),
		SpeciesCode: strings.ToLower(strings.TrimSpace(c.Query("species_code"))),
		Sort:        strings.ToLower(strings.TrimSpace(c.Query("sort"))),
		Mine:        mine,
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, listings)
}

// CreateListing is POST /market/listings.
func (h *Handler) CreateListing(c *gin.Context) {
	var request createListingRequest
	if !bindJSON(c, &request, "Send the fish as fish_id and the price as price_pearls.") {
		return
	}
	result, err := h.service.CreateListing(c.Request.Context(), playerID(c), request.FishID, request.PricePearls)
	respond(c, result, err)
}

// CancelListing is DELETE /market/listings/:id.
func (h *Handler) CancelListing(c *gin.Context) {
	listingID, ok := idParam(c, "id")
	if !ok {
		return
	}
	result, err := h.service.CancelListing(c.Request.Context(), playerID(c), listingID)
	respond(c, result, err)
}

// BuyListing is POST /market/listings/:id/buy.
func (h *Handler) BuyListing(c *gin.Context) {
	listingID, ok := idParam(c, "id")
	if !ok {
		return
	}
	result, err := h.service.BuyListing(c.Request.Context(), playerID(c), listingID)
	respond(c, result, err)
}

// Journal is GET /journal.
func (h *Handler) Journal(c *gin.Context) {
	limit, ok := uintQuery(c, "limit")
	if !ok {
		return
	}
	beforeID, ok := uintQuery(c, "before_id")
	if !ok {
		return
	}
	fishID, ok := uintQuery(c, "fish_id")
	if !ok {
		return
	}
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" && limit == 0 {
		response.Error(c, apperror.With(apperror.ErrValidation, "limit must be between 1 and 100."))
		return
	}
	entries, err := h.service.Journal(c.Request.Context(), playerID(c), service.JournalQuery{
		Limit: int(limit), BeforeID: beforeID, FishID: fishID, Kind: strings.ToLower(strings.TrimSpace(c.Query("kind"))),
	})
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, entries)
}

// ClaimDailyTasks is POST /daily-tasks/claim.
func (h *Handler) ClaimDailyTasks(c *gin.Context) {
	result, err := h.service.ClaimDailyTasks(c.Request.Context(), playerID(c))
	respond(c, result, err)
}

// Achievements is GET /achievements.
func (h *Handler) Achievements(c *gin.Context) {
	achievements, err := h.service.Achievements(c.Request.Context(), playerID(c))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, achievements)
}

// Stats is GET /stats.
func (h *Handler) Stats(c *gin.Context) {
	stats, err := h.service.Stats(c.Request.Context(), playerID(c))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, stats)
}
