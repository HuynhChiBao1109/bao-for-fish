package validator

import (
	"errors"

	playground "github.com/go-playground/validator/v10"
)

type FieldError struct {
	Field string `json:"field"`
	Rule  string `json:"rule"`
}

func Details(err error) any {
	var validationErrors playground.ValidationErrors
	if !errors.As(err, &validationErrors) {
		return nil
	}

	details := make([]FieldError, 0, len(validationErrors))
	for _, fieldError := range validationErrors {
		details = append(details, FieldError{
			Field: fieldError.Field(),
			Rule:  fieldError.Tag(),
		})
	}
	return details
}
