package repository

import (
	"context"

	"server/internal/model"

	"gorm.io/gorm/clause"
)

// ListingFilter narrows the open listings.
type ListingFilter struct {
	Rarity      string
	SpeciesCode string
	// SellerID, when set, returns only that keeper's listings.
	SellerID uint
	// Sort is "newest", "price_asc" or "price_desc". Any other value sorts
	// newest first; sorting by rarity is done by the caller.
	Sort  string
	Limit int
}

func (r *Repository) CreateListing(ctx context.Context, listing *model.Listing) error {
	return r.db.WithContext(ctx).Create(listing).Error
}

func (r *Repository) SaveListing(ctx context.Context, listing *model.Listing) error {
	return r.db.WithContext(ctx).Save(listing).Error
}

func (r *Repository) ListingByID(ctx context.Context, id uint) (*model.Listing, error) {
	var listing model.Listing
	if err := r.db.WithContext(ctx).First(&listing, id).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &listing, nil
}

// LockListing reads a listing and locks its row for the transaction.
func (r *Repository) LockListing(ctx context.Context, id uint) (*model.Listing, error) {
	var listing model.Listing
	if err := r.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"}).First(&listing, id).Error; err != nil {
		return nil, mapNotFound(err)
	}
	return &listing, nil
}

// OpenListings returns the open listings that match the filter.
func (r *Repository) OpenListings(ctx context.Context, filter ListingFilter) ([]*model.Listing, error) {
	query := r.db.WithContext(ctx).Where("status = ?", model.ListingOpen)
	if filter.SellerID != 0 {
		query = query.Where("seller_id = ?", filter.SellerID)
	}
	if filter.Rarity != "" || filter.SpeciesCode != "" {
		fish := r.db.WithContext(ctx).Model(&model.Fish{}).Select("id")
		if filter.Rarity != "" {
			fish = fish.Where("rarity = ?", filter.Rarity)
		}
		if filter.SpeciesCode != "" {
			fish = fish.Where("species_code = ?", filter.SpeciesCode)
		}
		query = query.Where("fish_id IN (?)", fish)
	}
	switch filter.Sort {
	case "price_asc":
		query = query.Order("price_pearls ASC, id DESC")
	case "price_desc":
		query = query.Order("price_pearls DESC, id DESC")
	default:
		query = query.Order("id DESC")
	}
	if filter.Limit > 0 {
		query = query.Limit(filter.Limit)
	}
	var listings []*model.Listing
	err := query.Find(&listings).Error
	return listings, err
}

// CountOpenListings counts a seller's open listings.
func (r *Repository) CountOpenListings(ctx context.Context, sellerID uint) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&model.Listing{}).
		Where("seller_id = ? AND status = ?", sellerID, model.ListingOpen).
		Count(&count).Error
	return count, err
}
