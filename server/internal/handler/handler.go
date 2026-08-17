package handler

import (
	"errors"
	"net/http"
	"strconv"

	"server/internal/apperror"
	"server/internal/middleware"
	"server/internal/service"
	"server/pkg/response"
	requestvalidator "server/pkg/validator"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Handler struct {
	service *service.GameService
	db      *gorm.DB
}

type connectWalletRequest struct {
	WalletAddress string `json:"wallet_address" binding:"required"`
	DisplayName   string `json:"display_name" binding:"omitempty,min=2,max=80"`
}

type careRequest struct {
	Action string `json:"action" binding:"required,oneof=feed clean play"`
}

func New(service *service.GameService, db *gorm.DB) *Handler {
	return &Handler{service: service, db: db}
}

func (h *Handler) Health(c *gin.Context) {
	sqlDB, err := h.db.DB()
	if err != nil || sqlDB.PingContext(c.Request.Context()) != nil {
		response.Fail(c, http.StatusServiceUnavailable, "DATABASE_UNAVAILABLE", "Database is not ready.", nil)
		return
	}
	response.OK(c, gin.H{"status": "ok", "service": "bao-for-fish-api"})
}

func (h *Handler) ConnectWallet(c *gin.Context) {
	var request connectWalletRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		response.Fail(c, http.StatusBadRequest, "VALIDATION_ERROR", "Dữ liệu kết nối ví không hợp lệ.", requestvalidator.Details(err))
		return
	}

	result, err := h.service.Connect(c.Request.Context(), request.WalletAddress, request.DisplayName)
	if err != nil {
		handleError(c, err)
		return
	}
	if result.Created {
		response.Created(c, result)
		return
	}
	response.OK(c, result)
}

func (h *Handler) Bootstrap(c *gin.Context) {
	result, err := h.service.Snapshot(c.Request.Context(), playerID(c))
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) ListFish(c *gin.Context) {
	result, err := h.service.Fish(c.Request.Context(), playerID(c))
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) Fish(c *gin.Context) {
	fishID, ok := uintParam(c, "fishID")
	if !ok {
		return
	}
	result, err := h.service.FishByID(c.Request.Context(), playerID(c), fishID)
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) CareForFish(c *gin.Context) {
	fishID, ok := uintParam(c, "fishID")
	if !ok {
		return
	}
	var request careRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		response.Fail(c, http.StatusBadRequest, "VALIDATION_ERROR", "Hành động chăm cá không hợp lệ.", requestvalidator.Details(err))
		return
	}
	result, err := h.service.CareForFish(c.Request.Context(), playerID(c), fishID, request.Action)
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) UpdateAquarium(c *gin.Context) {
	aquariumID, ok := uintParam(c, "aquariumID")
	if !ok {
		return
	}
	var request service.UpdateAquariumInput
	if err := c.ShouldBindJSON(&request); err != nil {
		response.Fail(c, http.StatusBadRequest, "VALIDATION_ERROR", "Thiết kế bể cá không hợp lệ.", requestvalidator.Details(err))
		return
	}
	result, err := h.service.UpdateAquarium(c.Request.Context(), playerID(c), aquariumID, request)
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) Catalog(c *gin.Context) {
	result, err := h.service.Catalog(c.Request.Context(), playerID(c))
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) PurchaseDecoration(c *gin.Context) {
	result, err := h.service.PurchaseDecoration(c.Request.Context(), playerID(c), c.Param("code"))
	if err != nil {
		handleError(c, err)
		return
	}
	response.Created(c, result)
}

func (h *Handler) DailyTasks(c *gin.Context) {
	result, err := h.service.DailyTasks(c.Request.Context(), playerID(c))
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, result)
}

func (h *Handler) ClaimDailyRewards(c *gin.Context) {
	tasks, reward, err := h.service.ClaimDailyRewards(c.Request.Context(), playerID(c))
	if err != nil {
		handleError(c, err)
		return
	}
	response.OK(c, gin.H{"claimed_tasks": tasks, "reward_pearls": reward})
}

func playerID(c *gin.Context) uint {
	value, _ := c.Get(middleware.PlayerIDKey)
	result, _ := value.(uint)
	return result
}

func uintParam(c *gin.Context, name string) (uint, bool) {
	parsed, err := strconv.ParseUint(c.Param(name), 10, 64)
	if err != nil || parsed == 0 {
		response.Fail(c, http.StatusBadRequest, "INVALID_ID", "ID không hợp lệ.", nil)
		return 0, false
	}
	return uint(parsed), true
}

func handleError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, apperror.ErrUnauthorized):
		response.Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Ví chưa được xác thực.", nil)
	case errors.Is(err, apperror.ErrForbidden):
		response.Fail(c, http.StatusForbidden, "FORBIDDEN", "Bạn không có quyền với tài nguyên này.", nil)
	case errors.Is(err, apperror.ErrNotFound):
		response.Fail(c, http.StatusNotFound, "NOT_FOUND", "Không tìm thấy dữ liệu yêu cầu.", nil)
	case errors.Is(err, apperror.ErrInvalidAction):
		response.Fail(c, http.StatusBadRequest, "INVALID_CARE_ACTION", "Chỉ hỗ trợ feed, clean hoặc play.", nil)
	case errors.Is(err, apperror.ErrInvalidDecoration):
		response.Fail(c, http.StatusBadRequest, "INVALID_DECORATION", "Phụ kiện không hợp lệ.", nil)
	case errors.Is(err, apperror.ErrDecorationMissing):
		response.Fail(c, http.StatusConflict, "DECORATION_NOT_OWNED", "Bạn chưa sở hữu phụ kiện này.", nil)
	case errors.Is(err, apperror.ErrDecorationOwned):
		response.Fail(c, http.StatusConflict, "DECORATION_ALREADY_OWNED", "Bạn đã sở hữu phụ kiện này.", nil)
	case errors.Is(err, apperror.ErrInsufficientPearls):
		response.Fail(c, http.StatusConflict, "INSUFFICIENT_PEARLS", "Bạn không đủ ngọc trai.", nil)
	case errors.Is(err, apperror.ErrNothingToClaim):
		response.Fail(c, http.StatusConflict, "NOTHING_TO_CLAIM", "Chưa có nhiệm vụ hoàn thành để nhận thưởng.", nil)
	default:
		response.Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Đã có lỗi xảy ra.", nil)
	}
}
