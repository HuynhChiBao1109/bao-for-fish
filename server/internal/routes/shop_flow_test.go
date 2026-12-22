package route

import (
	"net/http"
	"strings"
	"testing"

	"server/internal/dto"
)

func shopItem(t *testing.T, items []dto.ShopItem, code string) dto.ShopItem {
	t.Helper()
	for _, item := range items {
		if item.Item.Code == code {
			return item
		}
	}
	t.Fatalf("no shop item %s", code)
	return dto.ShopItem{}
}

func TestShopListing(t *testing.T) {
	h := newHarness(t)
	guest := h.guest() // 150 pearls

	var items []dto.ShopItem
	h.ok(http.MethodGet, "/shop", guest.Token, nil, &items)

	byCategory := map[string]int{}
	for _, item := range items {
		byCategory[item.Item.Category]++
		if !item.Available && item.LockedReason == "" {
			t.Fatalf("%s is unavailable without a reason", item.Item.Code)
		}
		if item.Available && item.LockedReason != "" {
			t.Fatalf("%s is available but has the reason %q", item.Item.Code, item.LockedReason)
		}
	}
	want := map[string]int{"food": 4, "medicine": 3, "equipment": 8, "light": 3, "plant": 3, "toy": 3, "egg": 3}
	for category, count := range want {
		if byCategory[category] != count {
			t.Fatalf("shop has %d %s items, want %d (%v)", byCategory[category], category, count, byCategory)
		}
	}

	flakes := shopItem(t, items, "flakes")
	if !flakes.Available || flakes.OwnedQuantity != 20 || flakes.Item.PackSize != 20 || flakes.Item.Nutrition != 25 || !flakes.Item.Consumable {
		t.Fatalf("flakes = %+v", flakes)
	}
	if remedy := shopItem(t, items, "ich_remedy"); remedy.Item.Cures != "ich" || remedy.Item.PackSize != 2 {
		t.Fatalf("ich_remedy = %+v", remedy)
	}
	for code, reason := range map[string]string{
		"aqua":       "You already own Aqua Glow.",
		"filter_3":   "Upgrades are bought in order. Buy the Canister Filter first.",
		"heater_2":   "Upgrades are bought in order. Buy the Preset Heater first.",
		"tank_reef":  "Upgrades are bought in order. Buy the Large Tank first.",
		"tank_large": "You need 110 pearls more.",
		"royal_egg":  "You need 170 pearls more.",
	} {
		item := shopItem(t, items, code)
		if item.Available || item.LockedReason != reason {
			t.Fatalf("%s: available %v, reason %q; want locked with %q", code, item.Available, item.LockedReason, reason)
		}
	}
	if egg := shopItem(t, items, "mystery_egg"); !egg.Available || egg.Item.IncubationMinutes != 30 || egg.OwnedQuantity != 0 {
		t.Fatalf("mystery_egg = %+v", egg)
	}
	if tank := shopItem(t, items, "tank_large"); tank.Item.EquipmentKind != "tank" || tank.Item.TankTier != "large" {
		t.Fatalf("tank_large = %+v", tank)
	}
}

func TestPurchaseEveryCategory(t *testing.T) {
	h := newHarness(t)
	guest := h.guest()
	h.setPlayer(guest.ID, map[string]any{"pearls": 3000})
	buy := func(code string, body any) dto.Mutation {
		t.Helper()
		return h.act(http.MethodPost, "/shop/"+code+"/purchase", guest.Token, body)
	}
	refuse := func(code string, body any, status int, errorCode string) *apiError {
		t.Helper()
		return h.fail(http.MethodPost, "/shop/"+code+"/purchase", guest.Token, body, status, errorCode)
	}

	// Food: packs go to the inventory.
	food := buy("flakes", map[string]int{"quantity": 2})
	if quantity(food.Snapshot, "flakes") != 60 || food.Outcome.PearlsDelta != -12 || food.Snapshot.Player.Pearls != 2988 {
		t.Fatalf("after 2 tins of flakes: %d portions, outcome %+v", quantity(food.Snapshot, "flakes"), food.Outcome)
	}
	if food.Outcome.Message != "You bought Daily Flakes: 40 portions added to your supplies." {
		t.Fatalf("message = %q", food.Outcome.Message)
	}

	// Medicine: no body means one pack.
	medicine := buy("epsom_salt", nil)
	if quantity(medicine.Snapshot, "epsom_salt") != 2 || medicine.Outcome.PearlsDelta != -12 {
		t.Fatalf("epsom_salt: %d doses, outcome %+v", quantity(medicine.Snapshot, "epsom_salt"), medicine.Outcome)
	}

	// Decor: owned once.
	for _, code := range []string{"moon", "coral", "castle"} {
		if got := buy(code, map[string]int{}); quantity(got.Snapshot, code) != 1 {
			t.Fatalf("%s is not owned after buying it", code)
		}
	}
	refuse("moon", nil, http.StatusConflict, "ITEM_ALREADY_OWNED")
	refuse("kelp", nil, http.StatusConflict, "ITEM_ALREADY_OWNED")
	refuse("sunset", map[string]int{"quantity": 2}, http.StatusBadRequest, "VALIDATION_ERROR")

	// Equipment: bought in order and fitted at once.
	refuse("filter_3", nil, http.StatusConflict, "ITEM_LOCKED")
	h.setTank(guest.ID, map[string]any{"filter_condition": 50})
	filter := buy("filter_2", nil)
	if e := filter.Snapshot.Tank.Equipment; e.FilterLevel != 2 || e.FilterCondition != 100 {
		t.Fatalf("after filter_2: %+v, want level 2 and a clean filter", e)
	}
	if filter.Outcome.Message != "The Canister Filter is installed." || quantity(filter.Snapshot, "filter_2") != 1 {
		t.Fatalf("outcome = %+v, inventory %+v", filter.Outcome, filter.Snapshot.Inventory)
	}
	refuse("filter_2", nil, http.StatusConflict, "ITEM_ALREADY_OWNED")
	if got := buy("filter_3", nil); got.Snapshot.Tank.Equipment.FilterLevel != 3 {
		t.Fatalf("filter level = %d, want 3", got.Snapshot.Tank.Equipment.FilterLevel)
	}
	refuse("heater_2", nil, http.StatusConflict, "ITEM_LOCKED")
	buy("heater_1", nil)
	if got := buy("heater_2", nil); got.Snapshot.Tank.Equipment.HeaterLevel != 2 {
		t.Fatalf("heater level = %d, want 2", got.Snapshot.Tank.Equipment.HeaterLevel)
	}
	buy("air_pump_1", nil)
	if got := buy("air_pump_2", nil); got.Snapshot.Tank.Equipment.AirPumpLevel != 2 {
		t.Fatalf("air pump level = %d, want 2", got.Snapshot.Tank.Equipment.AirPumpLevel)
	}
	refuse("tank_reef", nil, http.StatusConflict, "ITEM_LOCKED")
	large := buy("tank_large", nil)
	if tank := large.Snapshot.Tank; tank.Tier != "large" || tank.VolumeLiters != 120 || tank.Capacity != 14 || tank.Population != 2 {
		t.Fatalf("after tank_large: %+v", tank)
	}
	reef := buy("tank_reef", nil)
	if tank := reef.Snapshot.Tank; tank.Tier != "reef" || tank.VolumeLiters != 240 || tank.Capacity != 24 {
		t.Fatalf("after tank_reef: %+v", tank)
	}
	refuse("tank_large", nil, http.StatusConflict, "ITEM_ALREADY_OWNED")

	// Eggs: straight into the hatchery, at most four at once (the welcome egg is one).
	eggs := buy("mystery_egg", map[string]int{"quantity": 2})
	if len(eggs.Snapshot.Eggs) != 3 || eggs.Outcome.EggID == nil || eggs.Outcome.PearlsDelta != -80 {
		t.Fatalf("after 2 mystery eggs: %d eggs, outcome %+v", len(eggs.Snapshot.Eggs), eggs.Outcome)
	}
	bought := eggs.Snapshot.Eggs[2]
	if bought.Source != "shop" || bought.Rarity != nil || bought.Ready || bought.SecondsRemaining != 1800 || bought.SpeciesName == "" {
		t.Fatalf("shop egg = %+v", bought)
	}
	full := refuse("rare_egg", map[string]int{"quantity": 2}, http.StatusConflict, "HATCHERY_FULL")
	if !strings.Contains(full.Message, "1 more egg") {
		t.Fatalf("message = %q, want the free room", full.Message)
	}
	rare := buy("rare_egg", nil)
	if len(rare.Snapshot.Eggs) != 4 || rare.Snapshot.Eggs[3].SecondsRemaining != 3600 {
		t.Fatalf("after rare_egg: %+v", rare.Snapshot.Eggs)
	}
	refuse("royal_egg", nil, http.StatusConflict, "HATCHERY_FULL")

	// Bad requests.
	refuse("unicorn", nil, http.StatusNotFound, "NOT_FOUND")
	refuse("flakes", map[string]int{"quantity": 0}, http.StatusBadRequest, "VALIDATION_ERROR")
	refuse("flakes", map[string]int{"quantity": 21}, http.StatusBadRequest, "VALIDATION_ERROR")
	refuse("flakes", `{"quantity":"many"}`, http.StatusBadRequest, "VALIDATION_ERROR")

	// Not enough pearls.
	h.setPlayer(guest.ID, map[string]any{"pearls": 5})
	short := refuse("flakes", nil, http.StatusConflict, "INSUFFICIENT_PEARLS")
	if !strings.Contains(short.Message, "6 pearls") || !strings.Contains(short.Message, "5 pearls") {
		t.Fatalf("message = %q, want the price and the balance", short.Message)
	}

	// Every purchase is in the logbook with what it cost.
	var journal []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=purchase&limit=100", guest.Token, nil, &journal)
	spent := 0
	for _, entry := range journal {
		spent -= entry.PearlsDelta
	}
	var stats dto.KeeperStats
	h.ok(http.MethodGet, "/stats", guest.Token, nil, &stats)
	// 12 + 12 + 36 + 28 + 32 + 80 + 180 + 45 + 110 + 35 + 90 + 260 + 620 + 80 + 120.
	if len(journal) != 15 || spent != 1740 || stats.PearlsSpent != spent {
		t.Fatalf("%d purchases worth %d pearls in the logbook, stats say %d spent", len(journal), spent, stats.PearlsSpent)
	}

	// The shop reflects what is installed.
	var items []dto.ShopItem
	h.ok(http.MethodGet, "/shop", guest.Token, nil, &items)
	for _, code := range []string{"filter_2", "filter_3", "heater_1", "heater_2", "air_pump_1", "air_pump_2", "tank_large", "tank_reef"} {
		if item := shopItem(t, items, code); item.Available || item.OwnedQuantity != 1 {
			t.Fatalf("%s = %+v, want owned and unavailable", code, item)
		}
	}
}
