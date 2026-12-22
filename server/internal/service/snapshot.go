package service

import (
	"context"

	"server/internal/dto"
	"server/internal/game"
)

// Bootstrap returns the full snapshot of a keeper.
func (s *Service) Bootstrap(ctx context.Context, playerID uint) (*dto.GameSnapshot, error) {
	var snapshot dto.GameSnapshot
	err := s.View(ctx, playerID, func(w *World) error {
		snapshot = w.Snapshot()
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &snapshot, nil
}

// Snapshot is everything the app shell needs, built from the loaded world.
func (w *World) Snapshot() dto.GameSnapshot {
	snapshot := dto.GameSnapshot{
		Player:     dto.NewPlayer(w.Player),
		Tank:       dto.NewTank(w.Tank, w.Fish),
		Fish:       dto.NewFishList(w.Fish, w.fishOptions()),
		Eggs:       make([]dto.Egg, 0, len(w.Eggs)),
		Inventory:  w.inventoryEntries(),
		DailyTasks: make([]dto.DailyTask, 0, len(w.Tasks)),
		Agenda:     w.agenda(),
		ServerTime: dto.Stamp(w.Now),
	}
	for _, egg := range w.Eggs {
		snapshot.Eggs = append(snapshot.Eggs, dto.NewEgg(egg, w.Now))
	}
	for _, task := range w.Tasks {
		snapshot.DailyTasks = append(snapshot.DailyTasks, dto.NewDailyTask(task))
	}
	return snapshot
}

// owned is how many units of a catalog item the keeper has. Consumables and
// decor come from the inventory; equipment is read off the tank, which is
// the truth for what is installed. Eggs go straight to the hatchery and are
// never "owned".
func (w *World) owned(item game.Item) int {
	switch item.Category {
	case game.CategoryEquipment:
		if w.installed(item) {
			return 1
		}
		return 0
	case game.CategoryEgg:
		return 0
	default:
		return w.Quantity(item.Code)
	}
}

// installed reports whether the tank already has this equipment level or better.
func (w *World) installed(item game.Item) bool {
	return w.equipmentLevel(item.EquipmentKind) >= item.EquipmentLevel
}

// equipmentLevel is the tank's current level of one equipment kind.
func (w *World) equipmentLevel(kind string) int {
	switch kind {
	case game.EquipFilter:
		return w.Tank.FilterLevel
	case game.EquipHeater:
		return w.Tank.HeaterLevel
	case game.EquipAirPump:
		return w.Tank.AirPumpLevel
	case game.EquipTank:
		return game.TierIndex(w.Tank.Tier)
	default:
		return 0
	}
}

// inventoryEntries lists what the keeper owns in shop order.
func (w *World) inventoryEntries() []dto.InventoryEntry {
	entries := make([]dto.InventoryEntry, 0, len(w.inventory))
	for _, item := range game.Items {
		if quantity := w.owned(item); quantity > 0 {
			entries = append(entries, dto.InventoryEntry{Item: dto.NewItem(item), Quantity: quantity})
		}
	}
	return entries
}

// foodPortions adds up every portion of food in the inventory.
func (w *World) foodPortions() int {
	total := 0
	for _, item := range game.Items {
		if item.Category == game.CategoryFood {
			total += w.Quantity(item.Code)
		}
	}
	return total
}
