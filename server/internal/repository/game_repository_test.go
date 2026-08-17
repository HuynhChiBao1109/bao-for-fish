package repository_test

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"server/internal/apperror"
	"server/internal/database"
	"server/internal/repository"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

const testWallet = "0x1111111111111111111111111111111111111111"

func TestCareDecorateAndClaimDailyRewards(t *testing.T) {
	repo := testRepository(t, true)
	ctx := context.Background()

	player, created, err := repo.ConnectPlayer(ctx, testWallet, "Alex")
	if err != nil {
		t.Fatalf("connect player: %v", err)
	}
	if !created {
		t.Fatal("expected a newly created player")
	}
	if player.WalletAddress != testWallet {
		t.Fatalf("expected wallet %s, got %s", testWallet, player.WalletAddress)
	}

	snapshot, err := repo.Snapshot(ctx, player.ID)
	if err != nil {
		t.Fatalf("load snapshot: %v", err)
	}
	if len(snapshot.Aquarium.Fish) != 4 {
		t.Fatalf("expected 4 demo fish, got %d", len(snapshot.Aquarium.Fish))
	}

	fish := snapshot.Aquarium.Fish[0]
	for _, action := range []string{"feed", "play", "clean"} {
		updated, careErr := repo.CareForFish(ctx, player.ID, fish.ID, action)
		if careErr != nil {
			t.Fatalf("care action %s: %v", action, careErr)
		}
		fish = *updated
	}
	if fish.XP <= snapshot.Aquarium.Fish[0].XP {
		t.Fatal("expected care actions to increase fish XP")
	}

	moon, coral, castle := "moon", "coral", "castle"
	updatedAquarium, err := repo.UpdateAquarium(ctx, player.ID, snapshot.Aquarium.ID, repository.AquariumSettings{
		LightTheme: &moon, PlantTheme: &coral, ToyTheme: &castle,
	})
	if err != nil {
		t.Fatalf("update aquarium: %v", err)
	}
	if updatedAquarium.LightTheme != moon || updatedAquarium.PlantTheme != coral || updatedAquarium.ToyTheme != castle {
		t.Fatalf("unexpected aquarium settings: %+v", updatedAquarium)
	}

	tasks, err := repo.DailyTasks(ctx, player.ID)
	if err != nil {
		t.Fatalf("daily tasks: %v", err)
	}
	for _, task := range tasks {
		if !task.Completed {
			t.Fatalf("task %s should be completed", task.Code)
		}
	}

	claimed, reward, err := repo.ClaimDailyRewards(ctx, player.ID)
	if err != nil {
		t.Fatalf("claim rewards: %v", err)
	}
	if len(claimed) != 3 || reward != 12 {
		t.Fatalf("expected 3 claimed tasks and 12 pearls, got %d and %d", len(claimed), reward)
	}
	if _, _, err := repo.ClaimDailyRewards(ctx, player.ID); !errors.Is(err, apperror.ErrNothingToClaim) {
		t.Fatalf("expected double claim protection, got %v", err)
	}
}

func TestDecorationRequiresOwnershipAndPurchaseIsAtomic(t *testing.T) {
	repo := testRepository(t, false)
	ctx := context.Background()
	player, _, err := repo.ConnectPlayer(ctx, testWallet, "Alex")
	if err != nil {
		t.Fatalf("connect player: %v", err)
	}
	snapshot, err := repo.Snapshot(ctx, player.ID)
	if err != nil {
		t.Fatalf("load snapshot: %v", err)
	}

	sunset := "sunset"
	_, err = repo.UpdateAquarium(ctx, player.ID, snapshot.Aquarium.ID, repository.AquariumSettings{LightTheme: &sunset})
	if !errors.Is(err, apperror.ErrDecorationMissing) {
		t.Fatalf("expected missing decoration error, got %v", err)
	}

	purchased, err := repo.PurchaseDecoration(ctx, player.ID, sunset)
	if err != nil {
		t.Fatalf("purchase decoration: %v", err)
	}
	if purchased.Decoration.Code != sunset {
		t.Fatalf("expected purchased sunset decoration, got %s", purchased.Decoration.Code)
	}
	if _, err := repo.PurchaseDecoration(ctx, player.ID, sunset); !errors.Is(err, apperror.ErrDecorationOwned) {
		t.Fatalf("expected duplicate purchase protection, got %v", err)
	}

	updated, err := repo.UpdateAquarium(ctx, player.ID, snapshot.Aquarium.ID, repository.AquariumSettings{LightTheme: &sunset})
	if err != nil {
		t.Fatalf("apply purchased decoration: %v", err)
	}
	if updated.LightTheme != sunset {
		t.Fatalf("expected sunset theme, got %s", updated.LightTheme)
	}

	after, err := repo.Snapshot(ctx, player.ID)
	if err != nil {
		t.Fatalf("load updated snapshot: %v", err)
	}
	if after.Player.Pearls != 104 {
		t.Fatalf("expected 104 pearls after a 24 pearl purchase, got %d", after.Player.Pearls)
	}
}

func testRepository(t *testing.T, seedDemoData bool) *repository.GameRepository {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := database.Migrate(db); err != nil {
		t.Fatalf("migrate sqlite: %v", err)
	}

	repo := repository.New(db, "0x2222222222222222222222222222222222222222", seedDemoData)
	if err := repo.SeedCatalog(context.Background()); err != nil {
		t.Fatalf("seed catalog: %v", err)
	}
	return repo
}
