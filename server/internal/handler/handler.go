// Package handler turns HTTP requests into service calls and service results
// into the response envelope. It holds no game rules.
package handler

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/middleware"
	"server/internal/repository"
	"server/internal/service"
	"server/pkg/response"
	requestvalidator "server/pkg/validator"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	service *service.Service
	repo    *repository.Repository
}

func New(service *service.Service, repo *repository.Repository) *Handler {
	return &Handler{service: service, repo: repo}
}

// Service exposes the game service to handlers added by other packages.
func (h *Handler) Service() *service.Service { return h.service }

// Health reports whether the API and its database answer.
func (h *Handler) Health(c *gin.Context) {
	if err := h.repo.Ping(c.Request.Context()); err != nil {
		response.Fail(c, http.StatusServiceUnavailable, "DATABASE_UNAVAILABLE", "The database is not answering. Try again in a moment.", nil)
		return
	}
	response.OK(c, gin.H{"status": "ok", "service": "bao-for-fish-api"})
}

// NotFound answers unknown routes in the envelope.
func (h *Handler) NotFound(c *gin.Context) {
	response.Error(c, apperror.Withf(apperror.ErrNotFound, "There is no %s %s in this API.", c.Request.Method, c.Request.URL.Path))
}

// respond writes a mutation or an error.
func respond(c *gin.Context, result *dto.Mutation, err error) {
	if err != nil {
		response.Error(c, err)
		return
	}
	response.OK(c, result)
}

// bindJSON reads a required JSON body. hint tells the caller what to send.
func bindJSON(c *gin.Context, target any, hint string) bool {
	if err := c.ShouldBindJSON(target); err != nil {
		response.Error(c, apperror.WithDetails(apperror.ErrValidation, hint, requestvalidator.Details(err)))
		return false
	}
	return true
}

// bindOptionalJSON reads a JSON body that may be missing altogether.
func bindOptionalJSON(c *gin.Context, target any, hint string) bool {
	if c.Request.Body == nil || c.Request.ContentLength == 0 {
		return true
	}
	if err := c.ShouldBindJSON(target); err != nil && !errors.Is(err, io.EOF) {
		response.Error(c, apperror.WithDetails(apperror.ErrValidation, hint, requestvalidator.Details(err)))
		return false
	}
	return true
}

// idParam reads a positive integer path parameter.
func idParam(c *gin.Context, name string) (uint, bool) {
	parsed, err := strconv.ParseUint(c.Param(name), 10, 32)
	if err != nil || parsed == 0 {
		response.Error(c, apperror.With(apperror.ErrValidation, "The id in the URL must be a positive whole number."))
		return 0, false
	}
	return uint(parsed), true
}

// uintQuery reads an optional non-negative integer query parameter. A
// missing parameter is 0.
func uintQuery(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Query(name))
	if raw == "" {
		return 0, true
	}
	parsed, err := strconv.ParseUint(raw, 10, 32)
	if err != nil {
		response.Error(c, apperror.Withf(apperror.ErrValidation, "%s must be a whole number, not %q.", name, raw))
		return 0, false
	}
	return uint(parsed), true
}

// boolQuery reads an optional true/false query parameter.
func boolQuery(c *gin.Context, name string) (bool, bool) {
	raw := strings.TrimSpace(c.Query(name))
	if raw == "" {
		return false, true
	}
	parsed, err := strconv.ParseBool(raw)
	if err != nil {
		response.Error(c, apperror.Withf(apperror.ErrValidation, "%s must be true or false, not %q.", name, raw))
		return false, false
	}
	return parsed, true
}

func playerID(c *gin.Context) uint {
	return middleware.PlayerID(c)
}
