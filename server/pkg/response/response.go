package response

import (
	"log/slog"

	"server/internal/apperror"

	"github.com/gin-gonic/gin"
)

type Envelope struct {
	Success bool      `json:"success"`
	Data    any       `json:"data,omitempty"`
	Error   *APIError `json:"error,omitempty"`
}

type APIError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Details any    `json:"details,omitempty"`
}

func OK(c *gin.Context, data any) {
	c.JSON(200, Envelope{Success: true, Data: data})
}

func Created(c *gin.Context, data any) {
	c.JSON(201, Envelope{Success: true, Data: data})
}

func Fail(c *gin.Context, status int, code, message string, details any) {
	c.AbortWithStatusJSON(status, Envelope{
		Success: false,
		Error:   &APIError{Code: code, Message: message, Details: details},
	})
}

// Error answers with the code, status and message of a game error. Anything
// that is not a game error is logged and answered as INTERNAL_ERROR, so
// internals never leak to the client.
func Error(c *gin.Context, err error) {
	status, code, message, details, known := apperror.Describe(err)
	if !known {
		slog.Error("request failed", "method", c.Request.Method, "path", c.FullPath(), "error", err)
	}
	Fail(c, status, code, message, details)
}
