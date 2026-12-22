package service

import (
	"fmt"
	"sort"
	"strings"

	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/sim"
)

const (
	severityInfo   = "info"
	severityWarn   = "warn"
	severityUrgent = "urgent"

	routeTank     = "tank"
	routeFish     = "fish"
	routeWater    = "water"
	routeHatchery = "hatchery"
	routeSupplies = "supplies"
	routeLogbook  = "logbook"
)

// Agenda thresholds, judged on the whole numbers the keeper sees.
const (
	agendaStarving     = 15
	agendaHungry       = 35
	agendaWeakHealth   = 40
	agendaFilterWarn   = 50
	agendaFilterUrgent = 25
	agendaTestAfter    = 24 // hours
)

// agenda lists what needs the keeper's attention, most urgent first.
func (w *World) agenda() []dto.AgendaItem {
	items := make([]dto.AgendaItem, 0, 8)
	items = append(items, w.fishAgenda()...)
	items = append(items, w.waterAgenda()...)
	items = append(items, w.equipmentAgenda()...)
	items = append(items, w.choreAgenda()...)

	rank := map[string]int{severityUrgent: 0, severityWarn: 1, severityInfo: 2}
	sort.SliceStable(items, func(i, j int) bool { return rank[items[i].Severity] < rank[items[j].Severity] })
	return items
}

func fishRef(fish *model.Fish) *uint {
	id := fish.ID
	return &id
}

// fishAgenda covers hungry and sick fish.
func (w *World) fishAgenda() []dto.AgendaItem {
	var items []dto.AgendaItem
	quarantineFree := game.QuarantineCapacity - gamestate.CountAt(w.Fish, sim.LocationQuarantine)

	for _, fish := range w.Fish {
		if fish.Location == sim.LocationMarket {
			continue
		}
		fullness := dto.Shown(fish.Fullness)
		switch {
		case fullness < agendaStarving:
			items = append(items, dto.AgendaItem{
				ID: fmt.Sprintf("feed:%d", fish.ID), Kind: "feed", Severity: severityUrgent,
				Title:  fmt.Sprintf("%s is starving", fish.Name),
				Detail: fmt.Sprintf("%s's fullness is %d. Feed it now; its health falls every hour it stays under %d.", fish.Name, fullness, agendaStarving),
				FishID: fishRef(fish), Route: routeFish,
			})
		case fullness < agendaHungry:
			items = append(items, dto.AgendaItem{
				ID: fmt.Sprintf("feed:%d", fish.ID), Kind: "feed", Severity: severityWarn,
				Title:  fmt.Sprintf("%s is hungry", fish.Name),
				Detail: fmt.Sprintf("%s's fullness is %d. A portion of food puts that right.", fish.Name, fullness),
				FishID: fishRef(fish), Route: routeFish,
			})
		}

		if fish.Disease == "" {
			continue
		}
		disease, _ := game.DiseaseByCode(fish.Disease)
		label := game.DiseaseLabel(fish.Disease)
		severity := severityWarn
		if dto.Shown(fish.Health) < agendaWeakHealth {
			severity = severityUrgent
		}
		treat := dto.AgendaItem{
			ID: fmt.Sprintf("treat:%d", fish.ID), Kind: "treat", Severity: severity,
			Title:  fmt.Sprintf("%s has %s", fish.Name, label),
			FishID: fishRef(fish), Route: routeFish,
		}
		if medicine, ok := game.MedicineFor(fish.Disease); ok {
			if doses := w.Quantity(medicine.Code); doses > 0 {
				treat.Detail = fmt.Sprintf("Give %s a dose of %s. You have %s.", fish.Name, medicine.Name, plural(doses, "dose", "doses"))
			} else {
				treat.Detail = fmt.Sprintf("Buy %s in Supplies, then give %s a dose.", medicine.Name, fish.Name)
				treat.Route = routeSupplies
			}
		}
		items = append(items, treat)

		if disease.Contagious && fish.Location == sim.LocationTank {
			item := dto.AgendaItem{
				ID: fmt.Sprintf("quarantine:%d", fish.ID), Kind: "quarantine", Severity: severityWarn,
				Title:  fmt.Sprintf("Move %s to quarantine", fish.Name),
				FishID: fishRef(fish), Route: routeFish,
			}
			if quarantineFree > 0 {
				item.Detail = fmt.Sprintf("%s spreads to other fish in the tank. Quarantine has %s.", capitalize(label), plural(quarantineFree, "free place", "free places"))
			} else {
				item.Detail = fmt.Sprintf("%s spreads to other fish in the tank, and quarantine is full. Treat %s right away.", capitalize(label), fish.Name)
			}
			items = append(items, item)
		}
	}
	return items
}

// waterAgenda covers water changes, the filter and testing.
func (w *World) waterAgenda() []dto.AgendaItem {
	var items []dto.AgendaItem
	water := gamestate.Water(w.Tank)

	switch {
	case water.Ammonia > sim.RangeFor("ammonia").WarnMax:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityUrgent,
			Title:  "Ammonia is dangerously high",
			Detail: fmt.Sprintf("Ammonia is at %.2f ppm; above 0.5 ppm it burns gills. Change 50%% of the water now, then check the filter.", water.Ammonia),
			Route:  routeWater,
		})
	case water.Nitrite > sim.RangeFor("nitrite").WarnMax:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityUrgent,
			Title:  "Nitrite is dangerously high",
			Detail: fmt.Sprintf("Nitrite is at %.2f ppm; above 0.5 ppm fish cannot take up oxygen. Change 50%% of the water now, then check the filter.", water.Nitrite),
			Route:  routeWater,
		})
	case water.Nitrate > sim.RangeFor("nitrate").WarnMax:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityWarn,
			Title:  "The water needs changing",
			Detail: fmt.Sprintf("Nitrate is at %.0f ppm and the safe limit is 40. Only a water change removes it.", water.Nitrate),
			Route:  routeWater,
		})
	case water.Clarity < sim.RangeFor("clarity").WarnMin:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityWarn,
			Title:  "The water is cloudy",
			Detail: fmt.Sprintf("Clarity is down to %.0f. A water change clears it, and a clean filter keeps it clear.", water.Clarity),
			Route:  routeWater,
		})
	case water.Nitrate > sim.RangeFor("nitrate").IdealMax:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityInfo,
			Title:  "A water change is due",
			Detail: fmt.Sprintf("Nitrate is at %.0f ppm; the ideal is 20 or less. A 25%% change brings it back down.", water.Nitrate),
			Route:  routeWater,
		})
	case water.Clarity < sim.RangeFor("clarity").IdealMin:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityInfo,
			Title:  "A water change is due",
			Detail: fmt.Sprintf("Clarity is at %.0f; the ideal is 80 or more. A 25%% change clears the water.", water.Clarity),
			Route:  routeWater,
		})
	case water.Ammonia > sim.RangeFor("ammonia").IdealMax || water.Nitrite > sim.RangeFor("nitrite").IdealMax:
		items = append(items, dto.AgendaItem{
			ID: "water_change", Kind: "water_change", Severity: severityInfo,
			Title:  "Waste is building up",
			Detail: "Ammonia or nitrite is above 0.25 ppm. A 25% water change and a clean filter bring it back to zero.",
			Route:  routeWater,
		})
	}

	condition := dto.Shown(w.Tank.FilterCondition)
	switch {
	case condition < agendaFilterUrgent:
		items = append(items, dto.AgendaItem{
			ID: "filter", Kind: "filter", Severity: severityUrgent,
			Title:  "The filter is clogged",
			Detail: fmt.Sprintf("Filter condition is %d. It has almost stopped converting waste. Rinse it now.", condition),
			Route:  routeWater,
		})
	case condition < agendaFilterWarn:
		items = append(items, dto.AgendaItem{
			ID: "filter", Kind: "filter", Severity: severityWarn,
			Title:  "The filter needs rinsing",
			Detail: fmt.Sprintf("Filter condition is %d. Below 60 it converts less waste every hour.", condition),
			Route:  routeWater,
		})
	}

	switch {
	case w.Tank.LastTestAt == nil:
		items = append(items, dto.AgendaItem{
			ID: "water_test", Kind: "water_test", Severity: severityInfo,
			Title:  "Test the water",
			Detail: "You have not tested this tank yet. A test records every reading in the water log.",
			Route:  routeWater,
		})
	case w.Now.Sub(*w.Tank.LastTestAt).Hours() >= agendaTestAfter:
		items = append(items, dto.AgendaItem{
			ID: "water_test", Kind: "water_test", Severity: severityInfo,
			Title:  "Test the water",
			Detail: fmt.Sprintf("The last test was %s ago. Test once a day to catch problems early.", ago(w.Now.Sub(*w.Tank.LastTestAt).Hours())),
			Route:  routeWater,
		})
	}
	return items
}

// equipmentAgenda covers temperature, oxygen and stocking. Temperature and
// oxygen are judged on where the water is heading, so a tank that is merely
// warming back up after a water change raises no alarm.
func (w *World) equipmentAgenda() []dto.AgendaItem {
	var items []dto.AgendaItem
	tank := gamestate.TankState(w.Tank)

	if item, ok := w.temperatureAgenda(sim.SettleTemperature(tank)); ok {
		items = append(items, item)
	}

	states := make([]sim.Fish, 0, len(w.Fish))
	for _, fish := range w.Fish {
		states = append(states, gamestate.FishState(fish))
	}
	density := sim.State{Tank: tank, Fish: states}.Density()
	oxygen := sim.SettleOxygen(tank, density)
	oxygenRange := sim.RangeFor("oxygen")
	if oxygen < oxygenRange.IdealMin {
		item := dto.AgendaItem{
			ID: "oxygen", Kind: "oxygen", Severity: severityInfo,
			Title:  "Oxygen could be higher",
			Detail: fmt.Sprintf("Oxygen settles at %.0f%% with this many fish; the ideal is 80%% or more.", oxygen),
			Route:  routeSupplies,
		}
		if oxygen < oxygenRange.WarnMin {
			item.Severity = severityWarn
			item.Title = "Oxygen is low"
			item.Detail = fmt.Sprintf("Oxygen settles at %.0f%% with this many fish; below 70%% they gasp at the surface.", oxygen)
		}
		if next, ok := game.EquipmentItem(game.EquipAirPump, w.Tank.AirPumpLevel+1); ok {
			item.Detail += fmt.Sprintf(" The %s adds 7 points.", next.Name)
		} else {
			item.Detail += " The tank needs fewer fish or a larger tank."
		}
		if !w.Tank.LightOn {
			item.Detail += " Plants only make oxygen while the light is on."
		}
		items = append(items, item)
	}

	if bioload := dto.Shown(gamestate.Bioload(w.Tank, w.Fish)); bioload > 100 {
		items = append(items, dto.AgendaItem{
			ID: "overstocked", Kind: "overstocked", Severity: severityWarn,
			Title:  "The tank is overstocked",
			Detail: fmt.Sprintf("Bioload is %d%%: the fish make more waste than this tank and filter can carry. Upgrade the filter or the tank, or sell a fish.", bioload),
			Route:  routeSupplies,
		})
	}
	return items
}

func (w *World) temperatureAgenda(settle float64) (dto.AgendaItem, bool) {
	// Which fish in the display tank are outside their range at this temperature?
	var tooCold, tooWarm []*model.Fish
	for _, fish := range w.Fish {
		if fish.Location != sim.LocationTank {
			continue
		}
		species := game.MustSpecies(fish.SpeciesCode)
		switch {
		case settle < species.TempMin:
			tooCold = append(tooCold, fish)
		case settle > species.TempMax:
			tooWarm = append(tooWarm, fish)
		}
	}

	band := sim.RangeFor("temperature")
	item := dto.AgendaItem{ID: "temperature", Kind: "temperature", Route: routeWater}
	cold := true
	switch {
	case len(tooCold) > 0:
		species := game.MustSpecies(tooCold[0].SpeciesCode)
		item.Severity = severityWarn
		item.Title = fmt.Sprintf("The water is too cold for %s", fishNames(tooCold))
		item.Detail = fmt.Sprintf("The tank settles at %.1f °C and a %s needs %.0f–%.0f °C. Cold fish catch ich.", settle, species.Name, species.TempMin, species.TempMax)
	case len(tooWarm) > 0:
		species := game.MustSpecies(tooWarm[0].SpeciesCode)
		cold = false
		item.Severity = severityWarn
		item.Title = fmt.Sprintf("The water is too warm for %s", fishNames(tooWarm))
		item.Detail = fmt.Sprintf("The tank settles at %.1f °C and a %s needs %.0f–%.0f °C. Overheated fish catch ich.", settle, species.Name, species.TempMin, species.TempMax)
	case settle < band.IdealMin:
		item.Severity = severityInfo
		item.Title = "The water is on the cool side"
		item.Detail = fmt.Sprintf("The tank settles at %.1f °C; the ideal is %.0f–%.0f °C.", settle, band.IdealMin, band.IdealMax)
	case settle > band.IdealMax:
		cold = false
		item.Severity = severityInfo
		item.Title = "The water is on the warm side"
		item.Detail = fmt.Sprintf("The tank settles at %.1f °C; the ideal is %.0f–%.0f °C.", settle, band.IdealMin, band.IdealMax)
	default:
		return dto.AgendaItem{}, false
	}

	switch {
	case !cold:
		item.Detail += " Lower the heater target."
	case w.Tank.HeaterLevel == 0:
		item.Detail += " Buy a heater in Supplies."
		item.Route = routeSupplies
	case w.Tank.TargetTemperature > sim.HeaterMaxTemperature(w.Tank.HeaterLevel) || settle >= sim.HeaterMaxTemperature(w.Tank.HeaterLevel):
		item.Detail += fmt.Sprintf(" This heater holds at most %.0f °C; a stronger one is in Supplies.", sim.HeaterMaxTemperature(w.Tank.HeaterLevel))
		item.Route = routeSupplies
	default:
		item.Detail += " Raise the heater target."
	}
	return item, true
}

// choreAgenda covers eggs, rewards and supplies.
func (w *World) choreAgenda() []dto.AgendaItem {
	var items []dto.AgendaItem

	for _, egg := range w.Eggs {
		if w.Now.Before(egg.HatchAt) {
			continue
		}
		id := egg.ID
		item := dto.AgendaItem{
			ID: fmt.Sprintf("hatch:%d", egg.ID), Kind: "hatch", Severity: severityInfo,
			Title:  "An egg is ready to hatch",
			Detail: fmt.Sprintf("The %s egg has finished incubating.", game.MustSpecies(egg.SpeciesCode).Name),
			EggID:  &id, Route: routeHatchery,
		}
		if !w.TankHasRoom() {
			item.Detail += " The display tank is full, so make room first."
		}
		items = append(items, item)
	}

	if claimable := w.claimableTasks(); len(claimable) > 0 {
		reward := 0
		for _, task := range claimable {
			reward += task.RewardPearls
		}
		items = append(items, dto.AgendaItem{
			ID: "claim", Kind: "claim", Severity: severityInfo,
			Title:  "Rewards are waiting",
			Detail: fmt.Sprintf("You finished %s worth %s. Claim them in the logbook.", plural(len(claimable), "daily task", "daily tasks"), pearls(reward)),
			Route:  routeLogbook,
		})
	}

	mouths := len(w.Fish) - gamestate.CountAt(w.Fish, sim.LocationMarket)
	portions := w.foodPortions()
	switch {
	case mouths == 0:
	case portions == 0:
		items = append(items, dto.AgendaItem{
			ID: "restock", Kind: "restock", Severity: severityWarn,
			Title:  "You are out of fish food",
			Detail: "Buy food in Supplies before your fish get hungry.",
			Route:  routeSupplies,
		})
	case portions < 2*mouths:
		items = append(items, dto.AgendaItem{
			ID: "restock", Kind: "restock", Severity: severityInfo,
			Title:  "Fish food is running low",
			Detail: fmt.Sprintf("You have %s left for %s.", plural(portions, "portion", "portions"), plural(mouths, "fish", "fish")),
			Route:  routeSupplies,
		})
	}
	return items
}

// fishNames writes "Sunny", "Sunny and Cloud" or "Sunny and 2 other fish".
func fishNames(fish []*model.Fish) string {
	switch len(fish) {
	case 0:
		return ""
	case 1:
		return fish[0].Name
	case 2:
		return fish[0].Name + " and " + fish[1].Name
	default:
		return fmt.Sprintf("%s and %d other fish", fish[0].Name, len(fish)-1)
	}
}

// ago writes a duration in hours as "5 hours" or "2 days".
func ago(hours float64) string {
	if hours >= 48 {
		return plural(int(hours/24), "day", "days")
	}
	if hours >= 24 {
		return "a day"
	}
	return plural(int(hours), "hour", "hours")
}

func capitalize(text string) string {
	if text == "" {
		return text
	}
	return strings.ToUpper(text[:1]) + text[1:]
}
