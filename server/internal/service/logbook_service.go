package service

import (
	"context"
	"fmt"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/repository"
)

// JournalQuery pages through the logbook. Zero values mean "no filter" and
// the default limit of 40.
type JournalQuery struct {
	Limit    int
	BeforeID uint
	FishID   uint
	Kind     string
}

const (
	defaultJournalLimit = 40
	maxJournalLimit     = 100
)

var journalKinds = map[string]bool{
	"feed": true, "play": true, "treat": true, "move": true, "water_change": true, "filter_clean": true,
	"water_test": true, "disease": true, "recovery": true, "growth": true, "level_up": true, "breed": true,
	"hatch": true, "purchase": true, "listing": true, "sale": true, "adoption": true, "mint": true,
	"transfer": true, "reward": true, "achievement": true,
}

// Journal returns logbook entries, newest first.
func (s *Service) Journal(ctx context.Context, playerID uint, query JournalQuery) ([]dto.JournalEntry, error) {
	if query.Limit == 0 {
		query.Limit = defaultJournalLimit
	}
	if query.Limit < 1 || query.Limit > maxJournalLimit {
		return nil, apperror.Withf(apperror.ErrValidation, "limit must be between 1 and %d.", maxJournalLimit)
	}
	if query.Kind != "" && !journalKinds[query.Kind] {
		return nil, apperror.Withf(apperror.ErrValidation, "%q is not a logbook entry kind.", query.Kind)
	}

	result := []dto.JournalEntry{}
	err := s.View(ctx, playerID, func(w *World) error {
		// Save first, so entries written by this request's tick are included.
		if err := w.save(); err != nil {
			return err
		}
		entries, err := w.tx.Journal(ctx, playerID, repository.JournalQuery{
			Limit: query.Limit, BeforeID: query.BeforeID, FishID: query.FishID, Kind: query.Kind,
		})
		if err != nil {
			return err
		}
		for _, entry := range entries {
			result = append(result, dto.NewJournalEntry(entry))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// ClaimDailyTasks pays out every finished task the keeper has not collected.
func (s *Service) ClaimDailyTasks(ctx context.Context, playerID uint) (*dto.Mutation, error) {
	return s.Mutate(ctx, playerID, func(w *World) error {
		tasks := w.claimableTasks()
		if len(tasks) == 0 {
			return apperror.ErrNothingToClaim
		}
		reward := 0
		for _, task := range tasks {
			task.Claimed = true
			w.tasksDirty[task] = true
			reward += task.RewardPearls
		}
		w.earlierTasks = nil
		w.Earn(reward)
		w.Say("You collected %s for %s.", pearls(reward), plural(len(tasks), "daily task", "daily tasks"))
		w.Log("reward", fmt.Sprintf("You collected %s for %s.", pearls(reward), plural(len(tasks), "daily task", "daily tasks")), nil, reward, 0)
		return nil
	})
}

// Stats returns the keeper's lifetime statistics.
func (s *Service) Stats(ctx context.Context, playerID uint) (*dto.KeeperStats, error) {
	var stats *dto.KeeperStats
	err := s.View(ctx, playerID, func(w *World) error {
		progress := progressOf(w.Player, w.Stats, w.Fish)
		stats = &dto.KeeperStats{
			DaysKeeping:      int(w.Now.Sub(w.Player.CreatedAt).Hours()/24) + 1,
			StreakDays:       w.Player.StreakDays,
			BestStreakDays:   w.Player.BestStreakDays,
			FishOwned:        len(w.Fish),
			SpeciesCollected: progress.SpeciesOwned,
			SpeciesTotal:     len(game.SpeciesList),
			Feedings:         w.Stats.Feedings,
			WaterChanges:     w.Stats.WaterChanges,
			WaterTests:       w.Stats.WaterTests,
			Treatments:       w.Stats.Treatments,
			EggsHatched:      w.Stats.EggsHatched,
			FishSold:         w.Stats.FishSold,
			FishBought:       w.Stats.FishBought,
			FishMinted:       w.Stats.FishMinted,
			PearlsEarned:     w.Stats.PearlsEarned,
			PearlsSpent:      w.Stats.PearlsSpent,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return stats, nil
}
