package handler

import (
	"server/internal/service"
	"server/pkg/response"

	"github.com/gin-gonic/gin"
)

type feedRequest struct {
	FoodCode string `json:"food_code" binding:"required"`
}

type treatRequest struct {
	MedicineCode string `json:"medicine_code" binding:"required"`
}

type moveRequest struct {
	Location string `json:"location" binding:"required,oneof=tank quarantine"`
}

type renameFishRequest struct {
	Name string `json:"name" binding:"required"`
}

// FeedFish is POST /fish/:id/feed.
func (h *Handler) FeedFish(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request feedRequest
	if !bindJSON(c, &request, "Send the food to use as food_code.") {
		return
	}
	result, err := h.service.FeedFish(c.Request.Context(), playerID(c), fishID, request.FoodCode)
	respond(c, result, err)
}

// PlayWithFish is POST /fish/:id/play.
func (h *Handler) PlayWithFish(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	result, err := h.service.PlayWithFish(c.Request.Context(), playerID(c), fishID)
	respond(c, result, err)
}

// TreatFish is POST /fish/:id/treat.
func (h *Handler) TreatFish(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request treatRequest
	if !bindJSON(c, &request, "Send the medicine to use as medicine_code.") {
		return
	}
	result, err := h.service.TreatFish(c.Request.Context(), playerID(c), fishID, request.MedicineCode)
	respond(c, result, err)
}

// MoveFish is POST /fish/:id/move.
func (h *Handler) MoveFish(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request moveRequest
	if !bindJSON(c, &request, "Send location as \"tank\" or \"quarantine\".") {
		return
	}
	result, err := h.service.MoveFish(c.Request.Context(), playerID(c), fishID, request.Location)
	respond(c, result, err)
}

// RenameFish is PATCH /fish/:id.
func (h *Handler) RenameFish(c *gin.Context) {
	fishID, ok := idParam(c, "id")
	if !ok {
		return
	}
	var request renameFishRequest
	if !bindJSON(c, &request, "Send the new fish name as name (1 to 24 characters).") {
		return
	}
	result, err := h.service.RenameFish(c.Request.Context(), playerID(c), fishID, request.Name)
	respond(c, result, err)
}

// FeedAll is POST /tank/feed-all.
func (h *Handler) FeedAll(c *gin.Context) {
	var request feedRequest
	if !bindJSON(c, &request, "Send the food to use as food_code.") {
		return
	}
	result, err := h.service.FeedAll(c.Request.Context(), playerID(c), request.FoodCode)
	respond(c, result, err)
}

type tankRequest struct {
	Name              *string  `json:"name"`
	LightTheme        *string  `json:"light_theme"`
	PlantTheme        *string  `json:"plant_theme"`
	ToyTheme          *string  `json:"toy_theme"`
	BubblesEnabled    *bool    `json:"bubbles_enabled"`
	LightOn           *bool    `json:"light_on"`
	TargetTemperature *float64 `json:"target_temperature"`
}

type waterChangeRequest struct {
	Percent int `json:"percent" binding:"required,oneof=25 50"`
}

// UpdateTank is PATCH /tank.
func (h *Handler) UpdateTank(c *gin.Context) {
	var request tankRequest
	if !bindJSON(c, &request, "Send the tank settings to change, for example light_on or target_temperature.") {
		return
	}
	result, err := h.service.UpdateTank(c.Request.Context(), playerID(c), service.TankSettings{
		Name: request.Name, LightTheme: request.LightTheme, PlantTheme: request.PlantTheme, ToyTheme: request.ToyTheme,
		BubblesEnabled: request.BubblesEnabled, LightOn: request.LightOn, TargetTemperature: request.TargetTemperature,
	})
	respond(c, result, err)
}

// ChangeWater is POST /tank/water-change.
func (h *Handler) ChangeWater(c *gin.Context) {
	var request waterChangeRequest
	if !bindJSON(c, &request, "Send percent as 25 or 50.") {
		return
	}
	result, err := h.service.ChangeWater(c.Request.Context(), playerID(c), request.Percent)
	respond(c, result, err)
}

// CleanFilter is POST /tank/clean-filter.
func (h *Handler) CleanFilter(c *gin.Context) {
	result, err := h.service.CleanFilter(c.Request.Context(), playerID(c))
	respond(c, result, err)
}

// TestWater is POST /tank/test-water.
func (h *Handler) TestWater(c *gin.Context) {
	result, err := h.service.TestWater(c.Request.Context(), playerID(c))
	respond(c, result, err)
}

// WaterReadings is GET /tank/readings?hours=.
func (h *Handler) WaterReadings(c *gin.Context) {
	hours, ok := uintQuery(c, "hours")
	if !ok {
		return
	}
	readings, err := h.service.WaterReadings(c.Request.Context(), playerID(c), int(hours))
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, readings)
}
