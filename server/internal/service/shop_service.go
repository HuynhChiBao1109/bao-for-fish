package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
)

const maxPacksPerPurchase = 20

// purchaseBlock explains why a keeper cannot buy an item right now, apart
// from not having the pearls. A nil result means nothing blocks it.
func (w *World) purchaseBlock(item game.Item, quantity int) error {
	switch item.Category {
	case game.CategoryLight, game.CategoryPlant, game.CategoryToy:
		if w.Quantity(item.Code) > 0 {
			return apperror.Withf(apperror.ErrItemAlreadyOwned, "You already own %s.", item.Name)
		}
	case game.CategoryEquipment:
		current := w.equipmentLevel(item.EquipmentKind)
		switch {
		case item.EquipmentLevel <= current:
			return apperror.Withf(apperror.ErrItemAlreadyOwned, "Your tank already has the %s or better.", item.Name)
		case item.EquipmentLevel > current+1:
			if previous, ok := game.EquipmentItem(item.EquipmentKind, item.EquipmentLevel-1); ok {
				return apperror.Withf(apperror.ErrItemLocked, "Upgrades are bought in order. Buy the %s first.", previous.Name)
			}
			return apperror.With(apperror.ErrItemLocked, "Upgrades are bought in order. Buy the previous level first.")
		}
	case game.CategoryEgg:
		if len(w.Eggs)+quantity > game.HatcheryCapacity {
			free := game.HatcheryCapacity - len(w.Eggs)
			if free <= 0 {
				return apperror.Withf(apperror.ErrHatcheryFull, "The hatchery holds %d eggs and is full. Hatch an egg first.", game.HatcheryCapacity)
			}
			return apperror.Withf(apperror.ErrHatcheryFull, "The hatchery has room for %s only.", plural(free, "more egg", "more eggs"))
		}
	}
	return nil
}

// Shop lists every item with what the keeper owns and whether it can be
// bought right now.
func (s *Service) Shop(ctx context.Context, playerID uint) ([]dto.ShopItem, error) {
	result := make([]dto.ShopItem, 0, len(game.Items))
	err := s.View(ctx, playerID, func(w *World) error {
		for _, item := range game.Items {
			entry := dto.ShopItem{Item: dto.NewItem(item), OwnedQuantity: w.owned(item), Available: true}
			if block := w.purchaseBlock(item, 1); block != nil {
				_, _, entry.LockedReason, _, _ = apperror.Describe(block)
				entry.Available = false
			} else if missing := item.PearlCost - w.Player.Pearls; missing > 0 {
				entry.LockedReason = fmt.Sprintf("You need %s more.", pearls(missing))
				entry.Available = false
			}
			result = append(result, entry)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// Purchase buys `quantity` packs of an item with pearls. Food and medicine
// go to the inventory, decor is owned once, equipment is installed on the
// tank at once and eggs start incubating.
func (s *Service) Purchase(ctx context.Context, playerID uint, code string, quantity int) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		item, ok := game.ItemByCode(strings.ToLower(strings.TrimSpace(code)))
		if !ok {
			return apperror.Withf(apperror.ErrNotFound, "There is no item called %q in Supplies.", code)
		}
		if quantity < 1 || quantity > maxPacksPerPurchase {
			return apperror.Withf(apperror.ErrValidation, "You can buy 1 to %d at a time.", maxPacksPerPurchase)
		}
		if quantity > 1 && !item.Consumable && item.Category != game.CategoryEgg {
			return apperror.Withf(apperror.ErrValidation, "%s is bought once, so the quantity must be 1.", item.Name)
		}
		if err := w.purchaseBlock(item, quantity); err != nil {
			return err
		}
		cost := item.PearlCost * quantity
		if err := w.Spend(cost); err != nil {
			return err
		}

		summary := fmt.Sprintf("You bought %s.", item.Name)
		switch item.Category {
		case game.CategoryFood, game.CategoryMedicine:
			units := item.PackSize * quantity
			w.AddItem(item.Code, units)
			unit := "portions"
			if item.Category == game.CategoryMedicine {
				unit = "doses"
			}
			w.Say("You bought %s: %d %s added to your supplies.", item.Name, units, unit)
			if quantity > 1 {
				summary = fmt.Sprintf("You bought %d packs of %s.", quantity, item.Name)
			}
		case game.CategoryLight, game.CategoryPlant, game.CategoryToy:
			w.AddItem(item.Code, 1)
			w.Say("%s is yours; pick it in the tank's decor settings.", item.Name)
		case game.CategoryEquipment:
			w.install(item)
			w.Say("The %s is installed.", item.Name)
			summary = fmt.Sprintf("You bought and installed the %s.", item.Name)
		case game.CategoryEgg:
			var last *model.Egg
			for i := 0; i < quantity; i++ {
				egg, err := w.incubateShopEgg(item)
				if err != nil {
					return err
				}
				last = egg
			}
			w.About(nil, last)
			if quantity == 1 {
				w.Say("%s is incubating; it hatches in %s.", capitalize(withArticle(item.Name)), duration(time.Duration(item.IncubationMinutes)*time.Minute))
			} else {
				w.Say("%d %ss are incubating; they hatch in %s.", quantity, item.Name, duration(time.Duration(item.IncubationMinutes)*time.Minute))
				summary = fmt.Sprintf("You bought %d %ss.", quantity, item.Name)
			}
		}
		w.Log("purchase", summary, nil, -cost, 0)
		return nil
	})
}

// install applies an equipment item to the tank.
func (w *World) install(item game.Item) {
	switch item.EquipmentKind {
	case game.EquipFilter:
		w.Tank.FilterLevel = item.EquipmentLevel
		w.Tank.FilterCondition = 100 // a new filter starts clean
	case game.EquipHeater:
		w.Tank.HeaterLevel = item.EquipmentLevel
	case game.EquipAirPump:
		w.Tank.AirPumpLevel = item.EquipmentLevel
	case game.EquipTank:
		w.Tank.Tier = item.TankTier
	}
}

// incubateShopEgg rolls what a shop egg holds and puts it in the hatchery.
func (w *World) incubateShopEgg(item game.Item) (*model.Egg, error) {
	pool, ok := game.EggPoolFor(item.Code)
	if !ok {
		return nil, fmt.Errorf("egg item %s has no pool", item.Code)
	}
	speciesCode, rarity := pool.Roll(w.svc.rng)
	egg := &model.Egg{
		PlayerID:     w.Player.ID,
		SpeciesCode:  speciesCode,
		Rarity:       rarity,
		RarityHidden: true,
		Source:       model.EggFromShop,
		Genes:        game.RandomGenes(w.svc.rng).Hex(),
		LaidAt:       w.Now,
		HatchAt:      w.Now.Add(time.Duration(item.IncubationMinutes) * time.Minute),
	}
	if err := w.tx.CreateEgg(w.ctx, egg); err != nil {
		return nil, err
	}
	w.Eggs = append(w.Eggs, egg)
	return egg, nil
}
