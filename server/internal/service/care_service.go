package service

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"unicode/utf8"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/sim"
)

// careFish finds a fish the keeper can care for: owned and not on the market.
func (w *World) careFish(id uint) (*model.Fish, error) {
	fish, err := w.FishByID(id)
	if err != nil {
		return nil, err
	}
	if fish.Location == sim.LocationMarket {
		return nil, apperror.Withf(apperror.ErrFishBusy,
			"%s is listed on the market. Cancel the listing to care for it.", fish.Name)
	}
	return fish, nil
}

// foodItem resolves a food code.
func foodItem(code string) (game.Item, error) {
	item, ok := game.ItemByCode(strings.TrimSpace(code))
	if !ok || item.Category != game.CategoryFood {
		return game.Item{}, apperror.Withf(apperror.ErrValidation, "%q is not a food. Pick a food from your supplies.", code)
	}
	return item, nil
}

// feedPortion gives one fish one portion that was already taken from the
// inventory. It reports whether the meal was useful (the fish was not
// already nearly full) and whether the fish was overfed.
func (w *World) feedPortion(fish *model.Fish, food game.Item) (useful, overfed bool) {
	before := dto.Shown(fish.Fullness)
	overfed = float64(before) >= sim.OverfedFullness
	useful = float64(before) < sim.FeedXPFullness

	fish.Fullness = math.Min(100, fish.Fullness+float64(food.Nutrition))
	fish.Happiness = math.Min(100, fish.Happiness+float64(food.HappinessBonus))
	fish.Health = math.Min(100, fish.Health+float64(food.HealthBonus))
	now := w.Now
	fish.LastFedAt = &now

	if overfed {
		w.Warn("%s was already full; the leftovers fouled the water.", fish.Name)
		if fish.Location == sim.LocationTank {
			gamestate.SetWater(w.Tank, sim.Overfeed(gamestate.Water(w.Tank)))
		}
		// One roll per fish and minute keeps retries and tests repeatable.
		if fish.Disease == "" && w.svc.rolls.Roll(fish.ID, w.Now.Unix()/60, sim.SaltBloat) < sim.BloatChance {
			fish.Disease = sim.DiseaseBloat
			fish.DiseaseSince = &now
			w.Warn("%s is bloated from overeating. An Epsom Salt Bath cures it.", fish.Name)
			w.Log("disease", fmt.Sprintf("%s came down with bloat after being overfed.", fish.Name), fish, 0, 0)
		}
	}
	if useful {
		w.GrantFishXP(fish, game.FeedFishXP)
		w.GrantKeeperXP(game.FeedKeeperXP)
		w.Stats.Feedings++
		w.ProgressTask(game.TaskFeed, 1)
	}
	return useful, overfed
}

// FeedFish gives a fish one portion of a food from the inventory.
func (s *Service) FeedFish(ctx context.Context, playerID, fishID uint, foodCode string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.careFish(fishID)
		if err != nil {
			return err
		}
		food, err := foodItem(foodCode)
		if err != nil {
			return err
		}
		if !w.TakeItem(food.Code, 1) {
			return apperror.Withf(apperror.ErrOutOfStock, "You have no %s left. Buy more in Supplies.", food.Name)
		}

		useful, overfed := w.feedPortion(fish, food)
		w.MarkCare()
		w.About(fish, nil)
		xp := 0
		switch {
		case overfed:
			w.Say("%s ate the %s anyway.", fish.Name, food.Name)
		case !useful:
			w.Say("%s nibbled at the %s.", fish.Name, food.Name)
			w.Warn("%s was not hungry, so this meal earned no XP.", fish.Name)
		default:
			w.Say("%s ate a portion of %s.", fish.Name, food.Name)
			xp = game.FeedFishXP
		}
		w.Log("feed", fmt.Sprintf("%s ate a portion of %s.", fish.Name, food.Name), fish, 0, xp)
		return nil
	})
}

// FeedAll gives one portion to every fish in the display tank whose fullness
// is under 70, hungriest first, until the food runs out.
func (s *Service) FeedAll(ctx context.Context, playerID uint, foodCode string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		food, err := foodItem(foodCode)
		if err != nil {
			return err
		}
		var hungry []*model.Fish
		for _, fish := range w.Fish {
			if fish.Location == sim.LocationTank && dto.Shown(fish.Fullness) < game.FeedAllBelow {
				hungry = append(hungry, fish)
			}
		}
		if len(hungry) == 0 {
			return apperror.Withf(apperror.ErrNothingToFeed,
				"No fish in the display tank is hungry: every one is at %d fullness or more.", game.FeedAllBelow)
		}
		if w.Quantity(food.Code) == 0 {
			return apperror.Withf(apperror.ErrOutOfStock, "You have no %s left. Buy more in Supplies.", food.Name)
		}
		sort.SliceStable(hungry, func(i, j int) bool { return hungry[i].Fullness < hungry[j].Fullness })

		var fed []*model.Fish
		for _, fish := range hungry {
			if !w.TakeItem(food.Code, 1) {
				break
			}
			w.feedPortion(fish, food)
			fed = append(fed, fish)
		}
		w.MarkCare()
		if left := len(hungry) - len(fed); left > 0 {
			w.Warn("You ran out of %s; %s still hungry.", food.Name, plural(left, "fish is", "fish are"))
		}
		w.Say("You fed %s a portion of %s each.", plural(len(fed), "fish", "fish"), food.Name)
		w.Log("feed", fmt.Sprintf("You fed %s with %s.", nameList(fed), food.Name), nil, 0, len(fed)*game.FeedFishXP)
		return nil
	})
}

// PlayWithFish raises happiness and bond. XP is only earned when the fish
// has rested for 20 minutes since the last play.
func (s *Service) PlayWithFish(ctx context.Context, playerID, fishID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.careFish(fishID)
		if err != nil {
			return err
		}
		rested := fish.LastPlayedAt == nil || w.Now.Sub(*fish.LastPlayedAt) >= game.PlayRestTime

		fish.Happiness = math.Min(100, fish.Happiness+game.PlayHappiness)
		fish.Bond = min(100, fish.Bond+game.PlayBond)
		w.MarkCare()
		w.About(fish, nil)

		xp := 0
		if rested {
			now := w.Now
			fish.LastPlayedAt = &now
			w.GrantFishXP(fish, game.PlayFishXP)
			w.GrantKeeperXP(game.PlayKeeperXP)
			w.Stats.Plays++
			w.ProgressTask(game.TaskPlay, 1)
			w.Say("%s chased your finger around the tank.", fish.Name)
			xp = game.PlayFishXP
		} else {
			wait := game.PlayRestTime - w.Now.Sub(*fish.LastPlayedAt)
			w.Say("%s played along but is tired; it earns XP again in %s.", fish.Name, duration(wait))
		}
		w.Log("play", fmt.Sprintf("You played with %s.", fish.Name), fish, 0, xp)
		return nil
	})
}

// TreatFish uses one dose of a medicine that cures the fish's disease.
func (s *Service) TreatFish(ctx context.Context, playerID, fishID uint, medicineCode string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.careFish(fishID)
		if err != nil {
			return err
		}
		medicine, ok := game.ItemByCode(strings.TrimSpace(medicineCode))
		if !ok || medicine.Category != game.CategoryMedicine {
			return apperror.Withf(apperror.ErrValidation, "%q is not a medicine. Pick a medicine from your supplies.", medicineCode)
		}
		if fish.Disease == "" {
			return apperror.Withf(apperror.ErrFishNotSick, "%s is not sick, so it needs no medicine.", fish.Name)
		}
		label := game.DiseaseLabel(fish.Disease)
		if medicine.Cures != fish.Disease {
			message := fmt.Sprintf("%s does not treat %s. Nothing was used.", medicine.Name, label)
			if right, ok := game.MedicineFor(fish.Disease); ok {
				message = fmt.Sprintf("%s does not treat %s; %s does. Nothing was used.", medicine.Name, label, right.Name)
			}
			return apperror.With(apperror.ErrMedicineMismatch, message)
		}
		if !w.TakeItem(medicine.Code, 1) {
			return apperror.Withf(apperror.ErrOutOfStock, "You have no %s left. Buy more in Supplies.", medicine.Name)
		}

		fish.Disease, fish.DiseaseSince = "", nil
		fish.Health = math.Min(100, fish.Health+game.TreatHealth)
		w.GrantKeeperXP(game.TreatKeeperXP)
		w.Stats.Treatments++
		w.MarkCare()
		w.About(fish, nil)
		w.Say("%s took the %s and is cured of %s.", fish.Name, medicine.Name, label)
		w.Log("treat", fmt.Sprintf("You gave %s a dose of %s.", fish.Name, medicine.Name), fish, 0, game.TreatKeeperXP)
		w.Log("recovery", fmt.Sprintf("%s recovered from %s.", fish.Name, label), fish, 0, 0)
		return nil
	})
}

// MoveFish moves a fish between the display tank and quarantine.
func (s *Service) MoveFish(ctx context.Context, playerID, fishID uint, location string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.careFish(fishID)
		if err != nil {
			return err
		}
		switch location {
		case sim.LocationTank:
			if fish.Location == sim.LocationTank {
				return apperror.Withf(apperror.ErrValidation, "%s is already in the display tank.", fish.Name)
			}
			if !w.TankHasRoom() {
				return apperror.Withf(apperror.ErrTankFull,
					"The display tank is full (%d of %d fish). Move or sell a fish, or buy a larger tank.", w.Population(), w.Capacity())
			}
			fish.Location = sim.LocationTank
			w.Say("%s is back in the display tank.", fish.Name)
			w.Log("move", fmt.Sprintf("%s moved back to the display tank.", fish.Name), fish, 0, 0)
		case sim.LocationQuarantine:
			if fish.Location == sim.LocationQuarantine {
				return apperror.Withf(apperror.ErrValidation, "%s is already in quarantine.", fish.Name)
			}
			if gamestate.CountAt(w.Fish, sim.LocationQuarantine) >= game.QuarantineCapacity {
				return apperror.Withf(apperror.ErrQuarantineFull,
					"The quarantine tank holds %d fish and is full. Move a recovered fish back first.", game.QuarantineCapacity)
			}
			fish.Location = sim.LocationQuarantine
			w.Say("%s moved to the quarantine tank.", fish.Name)
			w.Log("move", fmt.Sprintf("%s moved to quarantine.", fish.Name), fish, 0, 0)
		default:
			return apperror.With(apperror.ErrValidation, "A fish can move to \"tank\" or \"quarantine\".")
		}
		w.About(fish, nil)
		return nil
	})
}

// RenameFish gives a fish a new name of 1–24 characters.
func (s *Service) RenameFish(ctx context.Context, playerID, fishID uint, name string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		fish, err := w.FishByID(fishID)
		if err != nil {
			return err
		}
		name, err := cleanName(name, 1, 24, "A fish name")
		if err != nil {
			return err
		}
		old := fish.Name
		fish.Name = name
		w.About(fish, nil)
		w.Say("%s is now called %s.", old, name)
		return nil
	})
}

// RenamePlayer gives the keeper a new display name of 2–40 characters.
func (s *Service) RenamePlayer(ctx context.Context, playerID uint, displayName string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		name, err := cleanName(displayName, 2, 40, "A keeper name")
		if err != nil {
			return err
		}
		w.Player.DisplayName = name
		w.Say("You are now known as %s.", name)
		return nil
	})
}

// cleanName trims a name, collapses inner whitespace and checks its length
// in characters.
func cleanName(name string, minLength, maxLength int, what string) (string, error) {
	name = strings.Join(strings.Fields(name), " ")
	if length := utf8.RuneCountInString(name); length < minLength || length > maxLength {
		return "", apperror.Withf(apperror.ErrValidation, "%s must be %d to %d characters long.", what, minLength, maxLength)
	}
	return name, nil
}

// nameList writes "Bao", "Bao and Cloud" or "Bao, Cloud and Moss".
func nameList(fish []*model.Fish) string {
	names := make([]string, 0, len(fish))
	for _, f := range fish {
		names = append(names, f.Name)
	}
	switch len(names) {
	case 0:
		return "no fish"
	case 1:
		return names[0]
	default:
		return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
	}
}

// Relative times are written in whole units that are counted, never rounded
// up, the way the client words its own timestamps and countdowns: 46 hours
// ago is "1 day ago", and 44 minutes 59 seconds to go is "44 minutes".

// elapsed writes how long ago something happened, in one whole unit:
// "less than a minute", "12 minutes", "3 hours", "2 days".
func elapsed(d time.Duration) string {
	switch {
	case d < time.Minute:
		return "less than a minute"
	case d < time.Hour:
		return plural(int(d/time.Minute), "minute", "minutes")
	case d < 24*time.Hour:
		return plural(int(d/time.Hour), "hour", "hours")
	default:
		return plural(int(d/(24*time.Hour)), "day", "days")
	}
}

// duration writes a length of time or a wait in whole minutes:
// "less than a minute", "45 minutes", "2 hours", "2 h 10 min".
func duration(d time.Duration) string {
	total := int(d / time.Minute)
	if total < 1 {
		return "less than a minute"
	}
	if total < 60 {
		return plural(total, "minute", "minutes")
	}
	hours, rest := total/60, total%60
	if rest == 0 {
		return plural(hours, "hour", "hours")
	}
	return fmt.Sprintf("%d h %d min", hours, rest)
}
