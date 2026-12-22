package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/sim"
)

// pairing is two fish checked for breeding.
type pairing struct {
	mother  *model.Fish
	father  *model.Fish
	reasons []string
}

// pair checks whether two of the keeper's fish can breed and lists every
// reason they cannot, one plain sentence each.
func (w *World) pair(parentAID, parentBID uint) (*pairing, error) {
	a, err := w.FishByID(parentAID)
	if err != nil {
		return nil, err
	}
	b, err := w.FishByID(parentBID)
	if err != nil {
		return nil, err
	}
	result := &pairing{mother: a, father: b}
	if a.Sex == game.SexMale {
		result.mother, result.father = b, a
	}
	blocked := func(format string, args ...any) {
		result.reasons = append(result.reasons, fmt.Sprintf(format, args...))
	}

	if a.ID == b.ID {
		blocked("A fish cannot breed with itself. Pick two different fish.")
		return result, nil
	}
	if a.Sex == b.Sex {
		blocked("%s and %s are both %s. Pick one male and one female.", a.Name, b.Name, a.Sex)
	}
	if isParentOf(a, b) {
		blocked("%s is %s's parent. A parent and its child cannot breed.", a.Name, b.Name)
	} else if isParentOf(b, a) {
		blocked("%s is %s's parent. A parent and its child cannot breed.", b.Name, a.Name)
	}
	for _, fish := range []*model.Fish{a, b} {
		if fish.Stage != sim.StageAdult {
			blocked("%s is still %s. Only adults can breed.", fish.Name, withArticle(fish.Stage))
		}
		switch fish.Location {
		case sim.LocationQuarantine:
			blocked("%s is in quarantine. Both fish must be in the display tank.", fish.Name)
		case sim.LocationMarket:
			blocked("%s is listed on the market. Both fish must be in the display tank.", fish.Name)
		}
		if fish.Disease != "" {
			blocked("%s has %s. Cure it before breeding.", fish.Name, game.DiseaseLabel(fish.Disease))
		}
		if health := dto.Shown(fish.Health); health < game.BreedingMinHealth {
			blocked("%s's health is %d and breeding needs at least %d.", fish.Name, health, game.BreedingMinHealth)
		}
		if fullness := dto.Shown(fish.Fullness); fullness < game.BreedingMinFullness {
			blocked("%s is too hungry: its fullness is %d and breeding needs at least %d.", fish.Name, fullness, game.BreedingMinFullness)
		}
		if fish.BreedReadyAt != nil && fish.BreedReadyAt.After(w.Now) {
			blocked("%s bred recently and can breed again in %s.", fish.Name, duration(fish.BreedReadyAt.Sub(w.Now)))
		}
	}
	if w.Player.Pearls < game.BreedingFeePearls {
		blocked("Breeding costs %s and you have %s.", pearls(game.BreedingFeePearls), pearls(w.Player.Pearls))
	}
	if len(w.Eggs) >= game.HatcheryCapacity {
		blocked("The hatchery holds %d eggs and is full. Hatch an egg first.", game.HatcheryCapacity)
	}
	return result, nil
}

func isParentOf(parent, child *model.Fish) bool {
	return (child.MotherID != nil && *child.MotherID == parent.ID) ||
		(child.FatherID != nil && *child.FatherID == parent.ID)
}

// PreviewBreeding explains whether two fish can breed and what could hatch.
func (s *Service) PreviewBreeding(ctx context.Context, playerID, parentAID, parentBID uint) (*dto.BreedPreview, error) {
	var preview *dto.BreedPreview
	err := s.View(ctx, playerID, func(w *World) error {
		pairing, err := w.pair(parentAID, parentBID)
		if err != nil {
			return err
		}
		preview = &dto.BreedPreview{
			CanBreed:          len(pairing.reasons) == 0,
			Reasons:           pairing.reasons,
			FeePearls:         game.BreedingFeePearls,
			IncubationMinutes: int(game.BreedingIncubation / time.Minute),
			SpeciesOdds:       []dto.SpeciesOdds{},
			RarityOdds:        []dto.RarityOdds{},
		}
		if preview.Reasons == nil {
			preview.Reasons = []string{}
		}
		for _, odds := range game.BreedingSpeciesOdds(pairing.mother.SpeciesCode, pairing.father.SpeciesCode) {
			preview.SpeciesOdds = append(preview.SpeciesOdds, dto.SpeciesOdds{
				SpeciesCode: odds.Key, SpeciesName: game.MustSpecies(odds.Key).Name, Chance: odds.Chance,
			})
		}
		for _, odds := range game.BreedingRarityOdds(pairing.mother.Rarity, pairing.father.Rarity) {
			preview.RarityOdds = append(preview.RarityOdds, dto.RarityOdds{Rarity: odds.Key, Chance: odds.Chance})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return preview, nil
}

// Breed pairs two fish: it charges the fee, starts both cooldowns and lays
// an egg whose genes are a crossover of the parents'.
func (s *Service) Breed(ctx context.Context, playerID, parentAID, parentBID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		pairing, err := w.pair(parentAID, parentBID)
		if err != nil {
			return err
		}
		if len(pairing.reasons) > 0 {
			return apperror.WithDetails(apperror.ErrCannotBreed, pairing.reasons[0], pairing.reasons)
		}
		mother, father := pairing.mother, pairing.father
		if err := w.Spend(game.BreedingFeePearls); err != nil {
			return err
		}

		ready := w.Now.Add(game.BreedingCooldownHours * time.Hour)
		mother.BreedReadyAt, father.BreedReadyAt = &ready, &ready

		speciesCode, rarity := game.RollBreeding(mother.SpeciesCode, father.SpeciesCode, mother.Rarity, father.Rarity, w.svc.rng)
		genes := game.CrossGenes(gamestate.GenesOf(mother), gamestate.GenesOf(father), w.svc.rng)
		motherID, fatherID := mother.ID, father.ID
		egg := &model.Egg{
			PlayerID:    w.Player.ID,
			SpeciesCode: speciesCode,
			Rarity:      rarity,
			Source:      model.EggFromBreeding,
			MotherID:    &motherID,
			FatherID:    &fatherID,
			Genes:       genes.Hex(),
			Generation:  max(mother.Generation, father.Generation) + 1,
			LaidAt:      w.Now,
			HatchAt:     w.Now.Add(game.BreedingIncubation),
		}
		if err := w.tx.CreateEgg(w.ctx, egg); err != nil {
			return err
		}
		w.Eggs = append(w.Eggs, egg)

		w.GrantKeeperXP(game.BreedKeeperXP)
		w.Stats.FishBred++
		w.About(nil, egg)
		species := game.MustSpecies(speciesCode)
		w.Say("%s and %s laid %s egg; it hatches in %s.", mother.Name, father.Name, withArticle(species.Name), duration(game.BreedingIncubation))
		w.Log("breed", fmt.Sprintf("%s and %s laid %s egg.", mother.Name, father.Name, withArticle(species.Name)), nil, -game.BreedingFeePearls, game.BreedKeeperXP)
		return nil
	})
}

// HatchEgg hatches a ready egg into a fry in the display tank. An empty name
// lets the hatchery pick one: the name the egg's genes point at on its list,
// or the next one on the list that none of the keeper's fish already has.
func (s *Service) HatchEgg(ctx context.Context, playerID, eggID uint, name string) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		var egg *model.Egg
		position := -1
		for i, candidate := range w.Eggs {
			if candidate.ID == eggID {
				egg, position = candidate, i
			}
		}
		if egg == nil {
			return apperror.With(apperror.ErrNotFound, "That egg does not exist, is not yours, or has already hatched.")
		}
		if w.Now.Before(egg.HatchAt) {
			return apperror.Withf(apperror.ErrEggNotReady, "This egg is still incubating. It will be ready in %s.", duration(egg.HatchAt.Sub(w.Now)))
		}
		if !w.TankHasRoom() {
			return apperror.Withf(apperror.ErrTankFull,
				"The display tank is full (%d of %d fish), so the fry has nowhere to go. Move or sell a fish, or buy a larger tank.", w.Population(), w.Capacity())
		}

		genes, ok := game.ParseGenes(egg.Genes)
		if !ok {
			genes = game.RandomGenes(w.svc.rng)
		}
		if strings.TrimSpace(name) == "" {
			taken := make(map[string]bool, len(w.Fish))
			for _, fish := range w.Fish {
				taken[game.NameKey(fish.Name)] = true
			}
			name = game.FreeName(genes, taken)
		}
		name, err := cleanName(name, 1, 24, "A fish name")
		if err != nil {
			return err
		}

		fry := w.svc.newFish(w.Player.ID, w.Tank.ID, fishSpec{
			Name: name, SpeciesCode: egg.SpeciesCode, Rarity: egg.Rarity, Genes: genes,
			Stage: sim.StageFry, Level: 1,
			Fullness: game.HatchlingFullness, Happiness: game.HatchlingHappiness, Health: 100,
			Bond: game.NewOwnerBond, BornAt: w.Now, Generation: egg.Generation,
			MotherID: egg.MotherID, FatherID: egg.FatherID,
		})
		if err := w.tx.CreateFish(w.ctx, fry); err != nil {
			return err
		}
		w.Fish = append(w.Fish, fry)

		now := w.Now
		egg.HatchedAt = &now
		egg.HatchedFishID = &fry.ID
		if err := w.tx.SaveEgg(w.ctx, egg); err != nil {
			return err
		}
		w.Eggs = append(w.Eggs[:position], w.Eggs[position+1:]...)

		w.GrantKeeperXP(game.HatchKeeperXP)
		w.Stats.EggsHatched++
		w.About(fry, egg)
		w.Say("%s hatched: %s %s fry.", fry.Name, withArticle(fry.Rarity), fry.SpeciesName)
		w.Log("hatch", fmt.Sprintf("%s hatched: %s %s fry.", fry.Name, withArticle(fry.Rarity), fry.SpeciesName), fry, 0, game.HatchKeeperXP)
		return nil
	})
}
