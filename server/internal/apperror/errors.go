package apperror

import "errors"

var (
	ErrNotFound           = errors.New("resource not found")
	ErrUnauthorized       = errors.New("wallet is not connected")
	ErrForbidden          = errors.New("resource does not belong to player")
	ErrInvalidAction      = errors.New("invalid care action")
	ErrInvalidDecoration  = errors.New("invalid decoration selection")
	ErrDecorationOwned    = errors.New("decoration already owned")
	ErrDecorationMissing  = errors.New("decoration is not owned")
	ErrInsufficientPearls = errors.New("not enough pearls")
	ErrNothingToClaim     = errors.New("no completed rewards to claim")
)
