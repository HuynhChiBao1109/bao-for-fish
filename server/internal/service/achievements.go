package service

import (
	"context"
	"fmt"
	"time"

	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
	"server/internal/repository"
)

// progressOf builds the record achievements are measured against.
func progressOf(player *model.Player, stats *model.PlayerStats, fish []*model.Fish) game.Progress {
	species := map[string]bool{}
	for _, f := range fish {
		species[f.SpeciesCode] = true
	}
	return game.Progress{
		Feedings:      stats.Feedings,
		WaterChanges:  stats.WaterChanges,
		PristineTests: stats.PristineTests,
		EggsHatched:   stats.EggsHatched,
		SpeciesOwned:  len(species),
		Treatments:    stats.Treatments,
		BestStreak:    player.BestStreakDays,
		FishSold:      stats.FishSold,
		FishMinted:    stats.FishMinted,
	}
}

// grantAchievements unlocks every achievement whose target is met, pays its
// pearls and writes the logbook entries. It works on any keeper whose row is
// locked, not only the one acting, and returns the titles unlocked.
func grantAchievements(
	ctx context.Context, tx *repository.Repository, now time.Time,
	player *model.Player, stats *model.PlayerStats, fish []*model.Fish,
	unlocked map[string]*model.PlayerAchievement,
) (titles []string, entries []*model.JournalEntry, err error) {
	progress := progressOf(player, stats, fish)
	for _, achievement := range game.Achievements {
		if unlocked[achievement.Code] != nil || achievement.Measure(progress) < achievement.Target {
			continue
		}
		record := &model.PlayerAchievement{PlayerID: player.ID, Code: achievement.Code, UnlockedAt: now}
		if err := tx.CreateAchievement(ctx, record); err != nil {
			return nil, nil, err
		}
		unlocked[achievement.Code] = record
		player.Pearls += achievement.RewardPearls
		stats.PearlsEarned += achievement.RewardPearls
		titles = append(titles, achievement.Title)
		entries = append(entries, journalEntry(player.ID, now, "achievement",
			fmt.Sprintf("Achievement unlocked: %s. You earned %s.", achievement.Title, pearls(achievement.RewardPearls)),
			nil, achievement.RewardPearls, 0))
	}
	return titles, entries, nil
}

// unlockAchievements runs after every action of the acting keeper.
func (w *World) unlockAchievements() error {
	titles, entries, err := grantAchievements(w.ctx, w.tx, w.Now, w.Player, w.Stats, w.Fish, w.unlocked)
	if err != nil {
		return err
	}
	w.out.unlocked = append(w.out.unlocked, titles...)
	w.journal = append(w.journal, entries...)
	return nil
}

// RecordMint counts a fish as minted: it updates the lifetime stats and
// writes the logbook entry. The "first mint" achievement is paid
// automatically when the surrounding Mutate call ends. The blockchain code
// calls this once it has verified the mint transaction.
func (w *World) RecordMint(fish *model.Fish) {
	w.Stats.FishMinted++
	w.Log("mint", fmt.Sprintf("%s was minted as an NFT.", fish.Name), fish, 0, 0)
	w.About(fish, nil)
}

// Achievements lists every achievement with the keeper's progress.
func (s *Service) Achievements(ctx context.Context, playerID uint) ([]dto.Achievement, error) {
	result := make([]dto.Achievement, 0, len(game.Achievements))
	err := s.View(ctx, playerID, func(w *World) error {
		progress := progressOf(w.Player, w.Stats, w.Fish)
		for _, achievement := range game.Achievements {
			item := dto.Achievement{
				Code:         achievement.Code,
				Title:        achievement.Title,
				Description:  achievement.Description,
				RewardPearls: achievement.RewardPearls,
				Target:       achievement.Target,
				Progress:     min(achievement.Target, achievement.Measure(progress)),
			}
			if record := w.unlocked[achievement.Code]; record != nil {
				item.Unlocked = true
				item.Progress = achievement.Target
				item.UnlockedAt = dto.StampPtr(&record.UnlockedAt)
			}
			result = append(result, item)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
