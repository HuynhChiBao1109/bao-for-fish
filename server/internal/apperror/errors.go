// Package apperror defines the errors the game can answer with. Each sentinel
// carries its API code, HTTP status and a default message; services attach a
// more specific message with With or Withf.
package apperror

import (
	"errors"
	"fmt"
	"net/http"
)

// Error is a sentinel game error. Compare with errors.Is.
type Error struct {
	Code    string
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func define(code string, status int, message string) *Error {
	return &Error{Code: code, Status: status, Message: message}
}

var (
	ErrUnauthorized = define("UNAUTHORIZED", http.StatusUnauthorized,
		"You are not signed in. Sign in again to continue.")
	ErrWalletRequired = define("WALLET_REQUIRED", http.StatusForbidden,
		"This needs a wallet. Connect a wallet to your keeper first.")
	ErrInvalidSignature = define("INVALID_SIGNATURE", http.StatusUnauthorized,
		"The signature does not match this wallet. Sign the message with the wallet you entered.")
	ErrNonceExpired = define("NONCE_EXPIRED", http.StatusUnauthorized,
		"The sign-in message has expired or was already used. Request a new one and sign it.")
	ErrValidation = define("VALIDATION_ERROR", http.StatusBadRequest,
		"The request is not valid. Check the values and try again.")
	ErrNotFound = define("NOT_FOUND", http.StatusNotFound,
		"That does not exist, or it is not yours.")
	ErrInsufficientPearls = define("INSUFFICIENT_PEARLS", http.StatusConflict,
		"You do not have enough pearls. Finish daily tasks or sell a fish to earn more.")
	ErrOutOfStock = define("OUT_OF_STOCK", http.StatusConflict,
		"You have none of that left. Buy more in Supplies.")
	ErrTankFull = define("TANK_FULL", http.StatusConflict,
		"The display tank is full. Move or sell a fish, or buy a larger tank.")
	ErrQuarantineFull = define("QUARANTINE_FULL", http.StatusConflict,
		"The quarantine tank holds 2 fish and is full. Move a recovered fish back first.")
	ErrHatcheryFull = define("HATCHERY_FULL", http.StatusConflict,
		"The hatchery holds 4 eggs and is full. Hatch an egg first.")
	ErrFishNotSick = define("FISH_NOT_SICK", http.StatusConflict,
		"This fish is not sick, so it needs no medicine.")
	ErrMedicineMismatch = define("MEDICINE_MISMATCH", http.StatusConflict,
		"That medicine does not treat this disease. Nothing was used.")
	ErrFishBusy = define("FISH_BUSY", http.StatusConflict,
		"This fish is listed on the market. Cancel the listing to care for it.")
	ErrNothingToFeed = define("NOTHING_TO_FEED", http.StatusConflict,
		"No fish in the display tank is hungry right now.")
	ErrWaterChangeTooSoon = define("WATER_CHANGE_TOO_SOON", http.StatusConflict,
		"The water was changed less than 30 minutes ago. Let the tank settle first.")
	ErrFilterAlreadyClean = define("FILTER_ALREADY_CLEAN", http.StatusConflict,
		"The filter is still clean. Rinse it once its condition drops to 85 or lower.")
	ErrItemAlreadyOwned = define("ITEM_ALREADY_OWNED", http.StatusConflict,
		"You already own this.")
	ErrItemLocked = define("ITEM_LOCKED", http.StatusConflict,
		"You cannot use this yet.")
	ErrEggNotReady = define("EGG_NOT_READY", http.StatusConflict,
		"This egg is still incubating.")
	ErrCannotBreed = define("CANNOT_BREED", http.StatusConflict,
		"These two fish cannot breed right now.")
	ErrListingClosed = define("LISTING_CLOSED", http.StatusConflict,
		"This listing is no longer open. Refresh the market.")
	ErrOwnListing = define("OWN_LISTING", http.StatusConflict,
		"This is your own listing. Cancel it to take the fish back.")
	ErrPriceOutOfRange = define("PRICE_OUT_OF_RANGE", http.StatusBadRequest,
		"The price is outside the allowed range.")
	ErrFishOnChain = define("FISH_ON_CHAIN", http.StatusConflict,
		"This fish is minted or being minted, so it cannot be sold for pearls. Trade it as an NFT instead.")
	ErrLastFish = define("LAST_FISH", http.StatusConflict,
		"You cannot sell your last fish. Hatch or adopt another one first.")
	ErrNothingToClaim = define("NOTHING_TO_CLAIM", http.StatusConflict,
		"There are no finished tasks to claim yet.")
	ErrChainDisabled = define("CHAIN_DISABLED", http.StatusServiceUnavailable,
		"Minting is switched off on this server.")
	ErrChainUnavailable = define("CHAIN_UNAVAILABLE", http.StatusBadGateway,
		"The blockchain could not be reached, so nothing was changed. Try again in a moment.")
	ErrAlreadyMinted = define("ALREADY_MINTED", http.StatusConflict,
		"This fish is already an NFT.")
	ErrTxNotConfirmed = define("TX_NOT_CONFIRMED", http.StatusConflict,
		"The transaction is not in a block yet. Wait a few seconds and check again.")
	ErrTxFailed = define("TX_FAILED", http.StatusConflict,
		"The transaction was mined but the contract refused it, so nothing was minted. Start the mint again.")
	ErrMintMismatch = define("MINT_MISMATCH", http.StatusConflict,
		"That transaction did not mint this fish to your wallet.")
	ErrTooManyTokens = define("TOO_MANY_TOKENS", http.StatusConflict,
		"This wallet holds more fish NFTs than the game can check in one go.")
	ErrInternal = define("INTERNAL_ERROR", http.StatusInternalServerError,
		"Something went wrong on the server. Try again in a moment.")
)

// detailed is a sentinel with a message written for one situation.
type detailed struct {
	base    *Error
	message string
	details any
}

func (d *detailed) Error() string { return d.base.Code + ": " + d.message }
func (d *detailed) Unwrap() error { return d.base }

// With returns the sentinel with a more specific message.
func With(base *Error, message string) error {
	return &detailed{base: base, message: message}
}

// Withf is With with formatting.
func Withf(base *Error, format string, args ...any) error {
	return &detailed{base: base, message: fmt.Sprintf(format, args...)}
}

// WithDetails returns the sentinel with a message and machine-readable details.
func WithDetails(base *Error, message string, details any) error {
	return &detailed{base: base, message: message, details: details}
}

// Describe turns any error into what the API answers: status, code, message
// and optional details. Unknown errors become INTERNAL_ERROR and ok is false,
// so the caller knows to log them.
func Describe(err error) (status int, code, message string, details any, ok bool) {
	var specific *detailed
	if errors.As(err, &specific) {
		return specific.base.Status, specific.base.Code, specific.message, specific.details, true
	}
	var base *Error
	if errors.As(err, &base) {
		return base.Status, base.Code, base.Message, nil, true
	}
	return ErrInternal.Status, ErrInternal.Code, ErrInternal.Message, nil, false
}
