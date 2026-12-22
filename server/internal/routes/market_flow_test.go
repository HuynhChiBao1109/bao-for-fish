package route

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"server/internal/dto"
	"server/internal/model"
)

func (h *harness) listings(token, query string) []dto.Listing {
	h.t.Helper()
	var listings []dto.Listing
	reply := h.ok(http.MethodGet, "/market/listings"+query, token, nil, &listings)
	if listings == nil {
		h.t.Fatalf("listings must be an array, got %s", reply.Raw)
	}
	return listings
}

func TestHouseKeepsTheMarketStocked(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"pearls": 5000})

	stock := h.listings(guest.Token, "")
	if len(stock) != 8 {
		t.Fatalf("market has %d listings, want 8 from the house", len(stock))
	}
	for _, listing := range stock {
		if !listing.SellerIsHouse || listing.SellerName != "Bao's Hatchery" || listing.Mine {
			t.Fatalf("listing = %+v, want a house listing", listing)
		}
		if listing.PricePearls < 10 || listing.PricePearls > 5000 || listing.PricePearls%5 != 0 {
			t.Fatalf("price = %d, want a round price inside the market limits", listing.PricePearls)
		}
		fish := listing.Fish
		if fish.Location != "market" || fish.ListingID == nil || *fish.ListingID != listing.ID || fish.Chain.Status != "offchain" || fish.Name == "" {
			t.Fatalf("listed fish = %+v", fish)
		}
	}
	// Looking again does not add stock.
	if again := h.listings(guest.Token, ""); len(again) != 8 || again[0].ID != stock[0].ID {
		t.Fatalf("second look: %d listings", len(again))
	}

	// Filters and sorting.
	cheapFirst := h.listings(guest.Token, "?sort=price_asc")
	for i := 1; i < len(cheapFirst); i++ {
		if cheapFirst[i].PricePearls < cheapFirst[i-1].PricePearls {
			t.Fatal("sort=price_asc must sort by rising price")
		}
	}
	dearFirst := h.listings(guest.Token, "?sort=price_desc")
	if dearFirst[0].PricePearls != cheapFirst[len(cheapFirst)-1].PricePearls {
		t.Fatal("sort=price_desc must start with the dearest fish")
	}
	rank := map[string]int{"common": 0, "rare": 1, "epic": 2, "legendary": 3}
	byRarity := h.listings(guest.Token, "?sort=rarity")
	for i := 1; i < len(byRarity); i++ {
		if rank[byRarity[i].Fish.Rarity] > rank[byRarity[i-1].Fish.Rarity] {
			t.Fatal("sort=rarity must start with the rarest fish")
		}
	}
	common := h.listings(guest.Token, "?rarity=common")
	for _, listing := range common {
		if listing.Fish.Rarity != "common" {
			t.Fatalf("rarity filter let a %s fish through", listing.Fish.Rarity)
		}
	}
	species := stock[0].Fish.SpeciesCode
	for _, listing := range h.listings(guest.Token, "?species_code="+species) {
		if listing.Fish.SpeciesCode != species {
			t.Fatalf("species filter let a %s through", listing.Fish.SpeciesCode)
		}
	}
	if mine := h.listings(guest.Token, "?mine=true"); len(mine) != 0 {
		t.Fatalf("mine = %+v, want none", mine)
	}
	h.fail(http.MethodGet, "/market/listings?sort=cheapest", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/market/listings?rarity=shiny", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/market/listings?species_code=shark", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodGet, "/market/listings?mine=perhaps", guest.Token, nil, http.StatusBadRequest, "VALIDATION_ERROR")

	// Adopt the cheapest one.
	pick := cheapFirst[0]
	bought := h.act(http.MethodPost, "/market/listings/"+itoa(pick.ID)+"/buy", guest.Token, nil)
	if bought.Outcome.PearlsDelta != -pick.PricePearls || bought.Outcome.FishID == nil || *bought.Outcome.FishID != pick.Fish.ID {
		t.Fatalf("outcome = %+v, want %d pearls spent on fish %d", bought.Outcome, pick.PricePearls, pick.Fish.ID)
	}
	adopted := fishByID(t, bought.Snapshot, pick.Fish.ID)
	if adopted.Location != "tank" || adopted.ListingID != nil || adopted.Bond != 5 || adopted.Genes != pick.Fish.Genes {
		t.Fatalf("adopted fish = %+v", adopted)
	}
	if bought.Snapshot.Tank.Population != 3 || bought.Snapshot.Player.Pearls != 5000-pick.PricePearls {
		t.Fatalf("after adopting: population %d, pearls %d", bought.Snapshot.Tank.Population, bought.Snapshot.Player.Pearls)
	}
	h.fail(http.MethodPost, "/market/listings/"+itoa(pick.ID)+"/buy", guest.Token, nil, http.StatusConflict, "LISTING_CLOSED")

	// The house restocks.
	restocked := h.listings(guest.Token, "")
	if len(restocked) != 8 {
		t.Fatalf("market has %d listings after a sale, want 8 again", len(restocked))
	}
	for _, listing := range restocked {
		if listing.ID == pick.ID {
			t.Fatal("a sold listing is still on the market")
		}
	}

	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=adoption&limit=1", guest.Token, nil, &journal)
	if len(journal) != 1 || journal[0].PearlsDelta != -pick.PricePearls || !strings.Contains(journal[0].Summary, "Bao's Hatchery") {
		t.Fatalf("adoption journal = %+v", journal)
	}
	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	if stats.FishBought != 1 || stats.FishOwned != 3 || stats.PearlsSpent != pick.PricePearls {
		t.Fatalf("stats = %+v", stats)
	}

	// The house keeper is not someone you can sign in as.
	house := restocked[0].SellerID
	token, _, err := h.tokens.Issue(house, false, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	h.fail(http.MethodGet, "/bootstrap", token, nil, http.StatusUnauthorized, "UNAUTHORIZED")
}

func TestListAndBuyBetweenTwoKeepers(t *testing.T) {
	h := newHarness(t)
	seller, buyer := h.guest(), h.guest()
	h.act(http.MethodPatch, "/player", seller.Token, map[string]string{"display_name": "Marina"})
	h.act(http.MethodPatch, "/player", buyer.Token, map[string]string{"display_name": "Kai"})
	pip, fern := fishNamed(t, seller.Snapshot, "Pip"), fishNamed(t, seller.Snapshot, "Fern")

	// Price limits.
	for _, price := range []int{9, 5001} {
		refused := h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID, "price_pearls": price}, http.StatusBadRequest, "PRICE_OUT_OF_RANGE")
		if !strings.Contains(refused.Message, "between 10 and 5000") {
			t.Fatalf("message = %q", refused.Message)
		}
	}
	h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": 9999, "price_pearls": 50}, http.StatusNotFound, "NOT_FOUND")
	h.fail(http.MethodPost, "/market/listings", buyer.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 50}, http.StatusNotFound, "NOT_FOUND")

	listed := h.act(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 200})
	onSale := fishByID(t, listed.Snapshot, pip.ID)
	if onSale.Location != "market" || onSale.ListingID == nil || listed.Snapshot.Tank.Population != 1 {
		t.Fatalf("listed fish = %+v, population %d", onSale, listed.Snapshot.Tank.Population)
	}
	if listed.Outcome.Message != "Pip is on the market for 200 pearls." {
		t.Fatalf("message = %q", listed.Outcome.Message)
	}
	listingID := *onSale.ListingID
	buyPath := "/market/listings/" + itoa(listingID) + "/buy"

	// A listed fish is out of reach, and the last fish at home stays.
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/feed", seller.Token, map[string]string{"food_code": "flakes"}, http.StatusConflict, "FISH_BUSY")
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", seller.Token, nil, http.StatusConflict, "FISH_BUSY")
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/move", seller.Token, map[string]string{"location": "quarantine"}, http.StatusConflict, "FISH_BUSY")
	h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 60}, http.StatusConflict, "FISH_BUSY")
	h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": fern.ID, "price_pearls": 60}, http.StatusConflict, "LAST_FISH")

	// Both keepers see it; only one of them as their own.
	mine := h.listings(seller.Token, "?mine=true")
	if len(mine) != 1 || !mine[0].Mine || mine[0].SellerName != "Marina" || mine[0].SellerIsHouse || mine[0].PricePearls != 200 || mine[0].Fish.ID != pip.ID {
		t.Fatalf("seller's listings = %+v", mine)
	}
	seen := false
	for _, listing := range h.listings(buyer.Token, "") {
		if listing.ID == listingID {
			seen = !listing.Mine && listing.SellerID == seller.ID
		}
	}
	if !seen {
		t.Fatal("the buyer must see the listing, and not as their own")
	}

	// A listed fish does not change while it waits.
	h.clock.Advance(10 * time.Hour)
	if waiting := fishByID(t, h.bootstrap(seller.Token), pip.ID); waiting.Fullness != pip.Fullness || waiting.Happiness != pip.Happiness {
		t.Fatalf("a listed fish changed: %+v", waiting)
	}

	h.fail(http.MethodPost, buyPath, seller.Token, nil, http.StatusConflict, "OWN_LISTING")
	short := h.fail(http.MethodPost, buyPath, buyer.Token, nil, http.StatusConflict, "INSUFFICIENT_PEARLS")
	if !strings.Contains(short.Message, "200 pearls") || !strings.Contains(short.Message, "150 pearls") {
		t.Fatalf("message = %q", short.Message)
	}
	h.fail(http.MethodPost, "/market/listings/9999/buy", buyer.Token, nil, http.StatusNotFound, "NOT_FOUND")

	h.setPlayer(buyer.ID, map[string]any{"pearls": 500})
	bought := h.act(http.MethodPost, buyPath, buyer.Token, nil)
	if bought.Outcome.PearlsDelta != -200 || bought.Snapshot.Player.Pearls != 300 || bought.Outcome.Message != "Pip is yours and is exploring the tank." {
		t.Fatalf("outcome = %+v", bought.Outcome)
	}
	adopted := fishByID(t, bought.Snapshot, pip.ID)
	if adopted.Location != "tank" || adopted.ListingID != nil || adopted.Bond != 5 || bought.Snapshot.Tank.Population != 3 {
		t.Fatalf("adopted fish = %+v", adopted)
	}

	// The seller gets the price minus the 5% fee, and the first-sale achievement.
	after := h.bootstrap(seller.Token)
	if after.Player.Pearls != 150+190+15 || len(after.Fish) != 1 || after.Fish[0].ID != fern.ID {
		t.Fatalf("seller after the sale: %d pearls, fish %+v", after.Player.Pearls, after.Fish)
	}
	var sale []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=sale", seller.Token, nil, &sale)
	if len(sale) != 1 || sale[0].PearlsDelta != 190 || sale[0].Summary != "Kai adopted Pip for 200 pearls. You received 190 pearls after the 5% market fee." {
		t.Fatalf("sale journal = %+v", sale)
	}
	var adoption []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=adoption&limit=1", buyer.Token, nil, &adoption)
	if len(adoption) != 1 || adoption[0].PearlsDelta != -200 || adoption[0].Summary != "You adopted Pip from Marina for 200 pearls." {
		t.Fatalf("adoption journal = %+v", adoption)
	}
	var achievements []dto.Achievement
	h.ok(http.MethodGet, "/achievements", seller.Token, nil, &achievements)
	for _, achievement := range achievements {
		if achievement.Code == "first_sale" && (!achievement.Unlocked || achievement.UnlockedAt == nil) {
			t.Fatalf("first_sale = %+v, want unlocked", achievement)
		}
	}
	var sellerStats, buyerStats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", seller.Token, nil, &sellerStats)
	h.ok(http.MethodGet, "/stats", buyer.Token, nil, &buyerStats)
	if sellerStats.FishSold != 1 || sellerStats.PearlsEarned != 205 || buyerStats.FishBought != 1 || buyerStats.PearlsSpent != 200 {
		t.Fatalf("seller %+v, buyer %+v", sellerStats, buyerStats)
	}

	// The listing is closed for everyone.
	h.fail(http.MethodPost, buyPath, buyer.Token, nil, http.StatusConflict, "LISTING_CLOSED")
	h.fail(http.MethodDelete, "/market/listings/"+itoa(listingID), seller.Token, nil, http.StatusConflict, "LISTING_CLOSED")
	if mine := h.listings(seller.Token, "?mine=true"); len(mine) != 0 {
		t.Fatalf("seller still has listings: %+v", mine)
	}
}

func TestCancelListing(t *testing.T) {
	h := newHarness(t)
	guest, stranger := h.guest(), h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")

	listed := h.act(http.MethodPost, "/market/listings", guest.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 75})
	listingID := *fishByID(t, listed.Snapshot, pip.ID).ListingID
	path := "/market/listings/" + itoa(listingID)

	h.fail(http.MethodDelete, path, stranger.Token, nil, http.StatusNotFound, "NOT_FOUND")
	h.fail(http.MethodDelete, "/market/listings/9999", guest.Token, nil, http.StatusNotFound, "NOT_FOUND")

	cancelled := h.act(http.MethodDelete, path, guest.Token, nil)
	back := fishByID(t, cancelled.Snapshot, pip.ID)
	if back.Location != "tank" || back.ListingID != nil || cancelled.Snapshot.Tank.Population != 2 {
		t.Fatalf("after cancelling: %+v", back)
	}
	h.fail(http.MethodDelete, path, guest.Token, nil, http.StatusConflict, "LISTING_CLOSED")
	h.fail(http.MethodPost, path+"/buy", stranger.Token, nil, http.StatusConflict, "LISTING_CLOSED")

	// With a full tank the fish comes back to quarantine.
	relisted := h.act(http.MethodPost, "/market/listings", guest.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 75})
	for i := 0; i < 7; i++ {
		h.addFish(pip.ID, "Extra"+itoa(uint(i)), map[string]any{"location": "tank"})
	}
	returned := h.act(http.MethodDelete, "/market/listings/"+itoa(*fishByID(t, relisted.Snapshot, pip.ID).ListingID), guest.Token, nil)
	if fishByID(t, returned.Snapshot, pip.ID).Location != "quarantine" || !hasText(returned.Outcome.Warnings, "quarantine tank") {
		t.Fatalf("outcome = %+v", returned.Outcome)
	}
}

func TestMarketRules(t *testing.T) {
	h := newHarness(t)
	seller, buyer := h.guest(), h.guest()
	pip := fishNamed(t, seller.Snapshot, "Pip")

	// A fish that is minted, or being minted, cannot be sold for pearls.
	for _, status := range []string{"pending", "minted"} {
		h.setFish(pip.ID, map[string]any{"chain_status": status})
		h.fail(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 100}, http.StatusConflict, "FISH_ON_CHAIN")
	}
	h.setFish(pip.ID, map[string]any{
		"chain_status": "minted", "chain_token_id": "7", "contract_address": "0x00000000000000000000000000000000000000aa",
		"chain_id": 80002, "mint_tx_hash": "0xabc", "minted_at": testStart,
	})
	minted := fishByID(t, h.bootstrap(seller.Token), pip.ID).Chain
	mintedAt := dto.Stamp(testStart)
	if minted.Status != "minted" || minted.TokenID != "7" || minted.ContractAddress != "0x00000000000000000000000000000000000000aa" ||
		minted.ChainID != 80002 || minted.MintTxHash != "0xabc" || minted.MintedAt == nil || *minted.MintedAt != mintedAt {
		t.Fatalf("chain = %+v", minted)
	}
	h.setFish(pip.ID, map[string]any{"chain_status": "offchain"})

	// The buyer needs room in the tank.
	listed := h.act(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 20})
	buyPath := "/market/listings/" + itoa(*fishByID(t, listed.Snapshot, pip.ID).ListingID) + "/buy"
	theirs := fishNamed(t, buyer.Snapshot, "Pip")
	var extras []uint
	for i := 0; i < 6; i++ {
		extras = append(extras, h.addFish(theirs.ID, "Extra"+itoa(uint(i)), nil))
	}
	h.fail(http.MethodPost, buyPath, buyer.Token, nil, http.StatusConflict, "TANK_FULL")
	h.act(http.MethodPost, "/fish/"+itoa(extras[0])+"/move", buyer.Token, map[string]string{"location": "quarantine"})

	// A 20 pearl sale: the 5% fee is 1 pearl.
	h.act(http.MethodPost, buyPath, buyer.Token, nil)
	if got := h.bootstrap(seller.Token).Player.Pearls; got != 150+19+15 {
		t.Fatalf("seller has %d pearls, want 150 + 19 + 15 for the first sale", got)
	}
}

// houseNames returns the fish names on the house's live listings and fails
// the test when two of them are the same.
func (h *harness) houseNames(token, when string) []string {
	h.t.Helper()
	names := []string{}
	seen := map[string]bool{}
	for _, listing := range h.listings(token, "") {
		if !listing.SellerIsHouse {
			continue
		}
		key := strings.ToLower(listing.Fish.Name)
		if seen[key] {
			h.t.Fatalf("%s: two house listings are called %s: %v", when, listing.Fish.Name, append(names, listing.Fish.Name))
		}
		seen[key] = true
		names = append(names, listing.Fish.Name)
	}
	if len(names) != 8 {
		h.t.Fatalf("%s: the house has %d listings, want 8", when, len(names))
	}
	return names
}

// The house had "Wasabi" twice and "Boba" twice among its 8 listings. A name
// that is on a live house listing is not given to new stock.
func TestHouseListingNamesDoNotRepeat(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"pearls": 1000000})
	h.houseNames(guest.Token, "first stock")

	// Adopt 60 fish, one after the other; the house restocks each time. With
	// 30 names for 8 places, names would repeat within a few rounds if nothing
	// kept them apart.
	for round := 1; round <= 60; round++ {
		pick := h.listings(guest.Token, "?sort=price_asc")[0]
		bought := h.act(http.MethodPost, "/market/listings/"+itoa(pick.ID)+"/buy", guest.Token, nil)
		// Make room for the next one: the adopted fish leaves the story.
		if err := h.db.Delete(&model.Fish{}, *bought.Outcome.FishID).Error; err != nil {
			t.Fatal(err)
		}
		names := h.houseNames(guest.Token, "after sale "+itoa(uint(round)))
		for _, name := range names {
			if name == "" {
				t.Fatalf("after sale %d: a house fish has no name: %v", round, names)
			}
		}
	}
}

// Stock from before the rule may hold repeats. The house puts its shelf right
// the next time it restocks, and leaves the names that did not repeat alone.
func TestHouseRenamesRepeatsAlreadyOnItsShelf(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"pearls": 5000})
	stock := h.listings(guest.Token, "")

	// Two pairs of repeats, as on the page.
	pairs := [][2]dto.Fish{{stock[0].Fish, stock[1].Fish}, {stock[2].Fish, stock[3].Fish}}
	for _, pair := range pairs {
		h.setFish(pair[1].ID, map[string]any{"name": pair[0].Name})
	}

	// A sale makes the house restock.
	h.act(http.MethodPost, "/market/listings/"+itoa(stock[7].ID)+"/buy", guest.Token, nil)
	h.houseNames(guest.Token, "after the restock")

	after := map[uint]string{}
	for _, listing := range h.listings(guest.Token, "") {
		after[listing.Fish.ID] = listing.Fish.Name
	}
	for _, index := range []int{4, 5, 6} {
		if kept := stock[index].Fish; after[kept.ID] != kept.Name {
			t.Fatalf("fish %d was called %s and is now %s; only the repeats may change", kept.ID, kept.Name, after[kept.ID])
		}
	}
	// Of each pair the older fish keeps the name and the other gets a new one.
	for _, pair := range pairs {
		older, younger := pair[0], pair[1]
		if younger.ID < older.ID {
			older, younger = younger, older
		}
		if after[older.ID] != pair[0].Name || after[younger.ID] == "" || after[younger.ID] == pair[0].Name {
			t.Fatalf("the pair called %s is now %q (fish %d) and %q (fish %d)", pair[0].Name, after[older.ID], older.ID, after[younger.ID], younger.ID)
		}
	}
}

// The market fee is 5% of the price in whole pearls, rounded down: the
// integer division price × 5 / 100, which is what the client shows a seller.
func TestMarketFeeIsRoundedDown(t *testing.T) {
	h := newHarness(t)
	seller, buyer := h.guest(), h.guest()
	h.setPlayer(buyer.ID, map[string]any{"pearls": 5000})
	pip := fishNamed(t, seller.Snapshot, "Pip")

	for _, sale := range []struct{ price, fee int }{{10, 0}, {19, 0}, {20, 1}, {39, 1}, {199, 9}, {1999, 99}} {
		fish := h.addFish(pip.ID, "Lot"+itoa(uint(sale.price)), nil)
		before := h.bootstrap(seller.Token).Player.Pearls
		listed := h.act(http.MethodPost, "/market/listings", seller.Token, map[string]any{"fish_id": fish, "price_pearls": sale.price})
		bought := h.act(http.MethodPost, "/market/listings/"+itoa(*fishByID(t, listed.Snapshot, fish).ListingID)+"/buy", buyer.Token, nil)
		if bought.Outcome.PearlsDelta != -sale.price {
			t.Fatalf("price %d: the buyer paid %d", sale.price, -bought.Outcome.PearlsDelta)
		}
		// Keep the buyer's tank from filling up, and the first-sale reward out of the sums.
		if err := h.db.Delete(&model.Fish{}, fish).Error; err != nil {
			t.Fatal(err)
		}
		var journal []dto.JournalEntry
		h.ok(http.MethodGet, "/journal?kind=sale&limit=1", seller.Token, nil, &journal)
		if len(journal) != 1 || journal[0].PearlsDelta != sale.price-sale.fee {
			t.Fatalf("price %d: the seller received %+v, want %d (a fee of %d)", sale.price, journal, sale.price-sale.fee, sale.fee)
		}
		reward := 0
		if sale.price == 10 {
			reward = 15 // "Open for Business", paid with the first sale
		}
		if got := h.bootstrap(seller.Token).Player.Pearls - before; got != sale.price-sale.fee+reward {
			t.Fatalf("price %d: the seller's pearls rose by %d, want %d", sale.price, got, sale.price-sale.fee+reward)
		}
	}
}
