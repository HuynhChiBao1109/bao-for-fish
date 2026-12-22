package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"
)

const (
	houseWallet     = model.HouseWalletPrefix + "bao-hatchery"
	maxListingsPage = 200
)

// ListingQuery filters and sorts GET /market/listings.
type ListingQuery struct {
	Rarity      string
	SpeciesCode string
	Sort        string
	Mine        bool
}

var listingSorts = map[string]bool{"": true, "newest": true, "price_asc": true, "price_desc": true, "rarity": true}

// Listings returns the open listings: other keepers', your own and the ones
// stocked by Bao's Hatchery.
func (s *Service) Listings(ctx context.Context, playerID uint, query ListingQuery) ([]dto.Listing, error) {
	if query.Rarity != "" && !game.ValidRarity(query.Rarity) {
		return nil, apperror.Withf(apperror.ErrValidation, "%q is not a rarity. Use common, rare, epic or legendary.", query.Rarity)
	}
	if !listingSorts[query.Sort] {
		return nil, apperror.Withf(apperror.ErrValidation, "%q is not a sort order. Use newest, price_asc, price_desc or rarity.", query.Sort)
	}
	if query.SpeciesCode != "" {
		if _, ok := game.SpeciesByCode(query.SpeciesCode); !ok {
			return nil, apperror.Withf(apperror.ErrValidation, "%q is not a species code.", query.SpeciesCode)
		}
	}
	if err := s.EnsureHouseStock(ctx); err != nil {
		return nil, err
	}

	result := []dto.Listing{}
	err := s.View(ctx, playerID, func(w *World) error {
		filter := repository.ListingFilter{Rarity: query.Rarity, SpeciesCode: query.SpeciesCode, Sort: query.Sort, Limit: maxListingsPage}
		if query.Mine {
			filter.SellerID = w.Player.ID
		}
		listings, err := w.tx.OpenListings(ctx, filter)
		if err != nil {
			return err
		}
		fishIDs := make([]uint, 0, len(listings))
		sellerIDs := make([]uint, 0, len(listings))
		for _, listing := range listings {
			fishIDs = append(fishIDs, listing.FishID)
			sellerIDs = append(sellerIDs, listing.SellerID)
		}
		fish, err := w.tx.FishByIDs(ctx, fishIDs)
		if err != nil {
			return err
		}
		sellers, err := w.tx.PlayersByIDs(ctx, sellerIDs)
		if err != nil {
			return err
		}

		// Listed fish are looked after by the market: their water is clean.
		options := dto.FishOptions{Now: w.Now, TankWaterScore: 100, DefaultChainID: s.settings.Chain.ChainID}
		for _, listing := range listings {
			listed, seller := fish[listing.FishID], sellers[listing.SellerID]
			if listed == nil || seller == nil {
				continue
			}
			result = append(result, dto.Listing{
				ID:            listing.ID,
				Fish:          dto.NewFish(listed, options),
				PricePearls:   listing.PricePearls,
				SellerID:      seller.ID,
				SellerName:    seller.DisplayName,
				SellerIsHouse: seller.IsHouse,
				Mine:          seller.ID == w.Player.ID,
				CreatedAt:     dto.Stamp(listing.CreatedAt),
			})
		}
		if query.Sort == "rarity" {
			sort.SliceStable(result, func(i, j int) bool {
				left, right := game.RarityRank(result[i].Fish.Rarity), game.RarityRank(result[j].Fish.Rarity)
				if left != right {
					return left > right
				}
				return result[i].PricePearls < result[j].PricePearls
			})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// CreateListing puts one of the keeper's off-chain fish up for sale.
func (s *Service) CreateListing(ctx context.Context, playerID, fishID uint, pricePearls int) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.FishByID(fishID)
		if err != nil {
			return err
		}
		if fish.Location == sim.LocationMarket {
			return apperror.Withf(apperror.ErrFishBusy, "%s is already listed on the market.", fish.Name)
		}
		if fish.ChainStatus != "" && fish.ChainStatus != game.ChainOffchain {
			return apperror.Withf(apperror.ErrFishOnChain,
				"%s is minted or being minted, so it cannot be sold for pearls. Trade it as an NFT instead.", fish.Name)
		}
		if len(w.Fish)-gamestate.CountAt(w.Fish, sim.LocationMarket) <= 1 {
			return apperror.Withf(apperror.ErrLastFish,
				"%s is your last fish, and a keeper needs at least one. Hatch or adopt another fish first.", fish.Name)
		}
		if pricePearls < game.MarketMinPrice || pricePearls > game.MarketMaxPrice {
			return apperror.Withf(apperror.ErrPriceOutOfRange,
				"The price must be between %d and %d pearls.", game.MarketMinPrice, game.MarketMaxPrice)
		}

		listing := &model.Listing{FishID: fish.ID, SellerID: w.Player.ID, PricePearls: pricePearls, Status: model.ListingOpen}
		if err := w.tx.CreateListing(w.ctx, listing); err != nil {
			return err
		}
		fish.Location = sim.LocationMarket
		fish.ListingID = &listing.ID

		w.About(fish, nil)
		w.Say("%s is on the market for %s.", fish.Name, pearls(pricePearls))
		w.Log("listing", fmt.Sprintf("You listed %s for %s.", fish.Name, pearls(pricePearls)), fish, 0, 0)
		return nil
	})
}

// CancelListing takes the keeper's fish back off the market. It returns to
// the display tank, or to quarantine when the tank is full.
func (s *Service) CancelListing(ctx context.Context, playerID, listingID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		listing, err := w.tx.LockListing(w.ctx, listingID)
		if errors.Is(err, apperror.ErrNotFound) || (err == nil && listing.SellerID != w.Player.ID) {
			return apperror.With(apperror.ErrNotFound, "That listing does not exist, or it is not yours.")
		}
		if err != nil {
			return err
		}
		if listing.Status != model.ListingOpen {
			return apperror.With(apperror.ErrListingClosed, "This listing is already closed. Refresh the market.")
		}
		fish, err := w.FishByID(listing.FishID)
		if err != nil {
			return err
		}

		switch {
		case w.TankHasRoom():
			fish.Location = sim.LocationTank
		case gamestate.CountAt(w.Fish, sim.LocationQuarantine) < game.QuarantineCapacity:
			fish.Location = sim.LocationQuarantine
			w.Warn("The display tank is full, so %s went to the quarantine tank.", fish.Name)
		default:
			return apperror.Withf(apperror.ErrTankFull,
				"The display tank and quarantine are both full, so %s has nowhere to go. Make room first.", fish.Name)
		}
		fish.ListingID = nil

		now := w.Now
		listing.Status, listing.ClosedAt = model.ListingCancelled, &now
		if err := w.tx.SaveListing(w.ctx, listing); err != nil {
			return err
		}
		w.About(fish, nil)
		w.Say("%s is off the market and back with you.", fish.Name)
		w.Log("listing", fmt.Sprintf("You took %s off the market.", fish.Name), fish, 0, 0)
		return nil
	})
}

// BuyListing adopts a listed fish. The seller receives the price minus the
// market fee.
func (s *Service) BuyListing(ctx context.Context, playerID, listingID uint) (*dto.Mutation, error) {
	// Read the seller first so both keepers can be locked in id order.
	peek, err := s.repo.ListingByID(ctx, listingID)
	if errors.Is(err, apperror.ErrNotFound) {
		return nil, apperror.With(apperror.ErrNotFound, "That listing does not exist.")
	}
	if err != nil {
		return nil, err
	}

	return s.mutateLocking(ctx, playerID, []uint{peek.SellerID}, func(w *World) error {
		listing, err := w.tx.LockListing(w.ctx, listingID)
		if err != nil {
			return err
		}
		if listing.SellerID == w.Player.ID {
			return apperror.ErrOwnListing
		}
		fish, err := w.tx.FishByID(w.ctx, listing.FishID)
		if err != nil && !errors.Is(err, apperror.ErrNotFound) {
			return err
		}
		if listing.Status != model.ListingOpen || fish == nil || fish.OwnerID != listing.SellerID || fish.Location != sim.LocationMarket {
			return apperror.With(apperror.ErrListingClosed, "Someone else adopted this fish, or the seller took it back. Refresh the market.")
		}
		price := listing.PricePearls
		if w.Player.Pearls < price {
			return apperror.Withf(apperror.ErrInsufficientPearls, "%s costs %s and you have %s.", fish.Name, pearls(price), pearls(w.Player.Pearls))
		}
		if !w.TankHasRoom() {
			return apperror.Withf(apperror.ErrTankFull,
				"The display tank is full (%d of %d fish). Move or sell a fish, or buy a larger tank, then adopt %s.", w.Population(), w.Capacity(), fish.Name)
		}
		seller, err := w.tx.PlayerByID(w.ctx, listing.SellerID)
		if err != nil {
			return err
		}

		if err := w.Spend(price); err != nil {
			return err
		}
		fee := price * game.MarketFeePercent / 100
		if err := s.creditSeller(w, seller, fish, price, price-fee); err != nil {
			return err
		}

		fish.OwnerID, fish.AquariumID = w.Player.ID, w.Tank.ID
		fish.Location, fish.ListingID = sim.LocationTank, nil
		fish.Bond = game.NewOwnerBond
		w.Fish = append(w.Fish, fish)

		now := w.Now
		buyerID := w.Player.ID
		listing.Status, listing.BuyerID, listing.ClosedAt = model.ListingSold, &buyerID, &now
		if err := w.tx.SaveListing(w.ctx, listing); err != nil {
			return err
		}

		w.Stats.FishBought++
		w.About(fish, nil)
		w.Say("%s is yours and is exploring the tank.", fish.Name)
		w.Log("adoption", fmt.Sprintf("You adopted %s from %s for %s.", fish.Name, seller.DisplayName, pearls(price)), fish, -price, 0)
		return nil
	})
}

// creditSeller pays the seller of a fish and updates their record. The
// seller's row is locked by the surrounding transaction.
func (s *Service) creditSeller(w *World, seller *model.Player, fish *model.Fish, price, net int) error {
	stats, err := w.tx.Stats(w.ctx, seller.ID)
	if err != nil {
		return err
	}
	seller.Pearls += net
	stats.FishSold++
	stats.PearlsEarned += net

	if !seller.IsHouse {
		entries := []*model.JournalEntry{journalEntry(seller.ID, w.Now, "sale",
			fmt.Sprintf("%s adopted %s for %s. You received %s after the %d%% market fee.",
				w.Player.DisplayName, fish.Name, pearls(price), pearls(net), game.MarketFeePercent),
			fish, net, 0)}

		records, err := w.tx.Achievements(w.ctx, seller.ID)
		if err != nil {
			return err
		}
		unlocked := make(map[string]*model.PlayerAchievement, len(records))
		for _, record := range records {
			unlocked[record.Code] = record
		}
		remaining, err := w.tx.FishByOwner(w.ctx, seller.ID)
		if err != nil {
			return err
		}
		kept := remaining[:0]
		for _, other := range remaining {
			if other.ID != fish.ID {
				kept = append(kept, other)
			}
		}
		_, rewards, err := grantAchievements(w.ctx, w.tx, w.Now, seller, stats, kept, unlocked)
		if err != nil {
			return err
		}
		if err := w.tx.AddJournal(w.ctx, append(entries, rewards...)); err != nil {
			return err
		}
	}
	if err := w.tx.SaveStats(w.ctx, stats); err != nil {
		return err
	}
	return w.tx.SavePlayer(w.ctx, seller)
}

// EnsureHouseStock keeps Bao's Hatchery stocked so the market is never
// empty. It is cheap when the stock is full, and safe to call concurrently.
// No two fish on the house's live listings share a name.
func (s *Service) EnsureHouseStock(ctx context.Context) error {
	if id := s.houseID.Load(); id != 0 {
		open, err := s.repo.CountOpenListings(ctx, uint(id))
		if err != nil {
			return err
		}
		if open >= game.HouseStock {
			return nil
		}
	}
	return s.repo.Transaction(ctx, func(tx *repository.Repository) error {
		house, tank, err := s.houseKeeper(ctx, tx)
		if err != nil {
			return err
		}
		open, err := tx.CountOpenListings(ctx, house.ID)
		if err != nil {
			return err
		}
		taken, err := s.houseNames(ctx, tx, house)
		if err != nil {
			return err
		}
		now := s.Now()
		for i := int(open); i < game.HouseStock; i++ {
			if err := s.stockHouseFish(ctx, tx, house, tank, now, taken); err != nil {
				return err
			}
		}
		s.houseID.Store(uint64(house.ID))
		return nil
	})
}

// houseNames returns the names on the house's live listings, as name keys.
// Listings stocked before names were kept apart may repeat one; every repeat
// after the first gets a free name here, so the shelf is put right the first
// time the server looks at it.
func (s *Service) houseNames(ctx context.Context, tx *repository.Repository, house *model.Player) (map[string]bool, error) {
	fish, err := tx.FishByOwner(ctx, house.ID)
	if err != nil {
		return nil, err
	}
	taken := make(map[string]bool, game.HouseStock)
	var repeats []*model.Fish
	for _, listed := range fish {
		if listed.Location != sim.LocationMarket {
			continue
		}
		if key := game.NameKey(listed.Name); taken[key] {
			repeats = append(repeats, listed)
		} else {
			taken[key] = true
		}
	}
	for _, listed := range repeats {
		listed.Name = game.FreeName(gamestate.GenesOf(listed), taken)
		if err := tx.SaveFish(ctx, listed); err != nil {
			return nil, err
		}
	}
	return taken, nil
}

// houseKeeper returns the system keeper and its tank, creating them on first
// use, with the keeper's row locked.
func (s *Service) houseKeeper(ctx context.Context, tx *repository.Repository) (*model.Player, *model.Tank, error) {
	house, err := tx.PlayerByWallet(ctx, houseWallet)
	if errors.Is(err, apperror.ErrNotFound) {
		house = &model.Player{
			WalletAddress: houseWallet, DisplayName: houseName, Pearls: 1, Level: 1,
			IsHouse: true, WorldVersion: model.CurrentWorldVersion,
		}
		err = tx.CreatePlayer(ctx, house)
	}
	if err != nil {
		return nil, nil, err
	}
	locked, err := tx.LockPlayers(ctx, house.ID)
	if err != nil {
		return nil, nil, err
	}
	if locked[house.ID] != nil {
		house = locked[house.ID]
	}

	tank, err := tx.TankByPlayer(ctx, house.ID)
	if errors.Is(err, apperror.ErrNotFound) {
		tank = s.newTank(house, s.Now())
		tank.Name, tank.Tier = houseName, game.TierReef
		err = tx.CreateTank(ctx, tank)
	}
	if err != nil {
		return nil, nil, err
	}
	return house, tank, nil
}

// stockHouseFish creates one fish owned by the house and lists it, under a
// name that is not in taken.
func (s *Service) stockHouseFish(ctx context.Context, tx *repository.Repository, house *model.Player, tank *model.Tank, now time.Time, taken map[string]bool) error {
	speciesCode, rarity := game.HousePool.Roll(s.rng)
	species := game.MustSpecies(speciesCode)
	genes := game.RandomGenes(s.rng)

	spec := fishSpec{
		Name: game.FreeName(genes, taken), SpeciesCode: speciesCode, Rarity: rarity, Genes: genes,
		Stage: sim.StageAdult, Fullness: 85, Happiness: 85, Health: 100, Bond: game.NewOwnerBond,
		Location: sim.LocationMarket,
	}
	if s.rng.Float64() < 0.3 {
		spec.Stage = sim.StageJuvenile
		spec.Growth = float64(20 + s.rng.IntN(60))
		spec.BornAt = now.Add(-time.Duration(30+s.rng.IntN(60)) * time.Hour)
		spec.XP = s.rng.IntN(80)
	} else {
		spec.BornAt = now.AddDate(0, 0, -(20 + s.rng.IntN(40)))
		spec.XP = s.rng.IntN(5)*sim.XPPerLevel + s.rng.IntN(sim.XPPerLevel)
	}

	fish := s.newFish(house.ID, tank.ID, spec)
	if err := tx.CreateFish(ctx, fish); err != nil {
		return err
	}
	listing := &model.Listing{
		FishID: fish.ID, SellerID: house.ID, Status: model.ListingOpen,
		PricePearls: game.HousePrice(species.Rarity, rarity, spec.Stage, s.rng),
	}
	if err := tx.CreateListing(ctx, listing); err != nil {
		return err
	}
	fish.ListingID = &listing.ID
	return tx.SaveFish(ctx, fish)
}
