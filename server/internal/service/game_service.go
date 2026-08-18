package service

import (
	"context"
	"regexp"
	"strings"

	"server/internal/apperror"
	"server/internal/model"
	"server/internal/repository"
)

var walletPattern = regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)

const demoWalletAddress = "0x000000000000000000000000000000000000ba04"

type GameService struct {
	repository *repository.GameRepository
}

type ConnectResult struct {
	Snapshot *model.GameSnapshot `json:"snapshot"`
	Created  bool                `json:"created"`
}

type UpdateAquariumInput struct {
	Name           *string `json:"name" binding:"omitempty,min=2,max=100"`
	LightTheme     *string `json:"light_theme" binding:"omitempty,max=32"`
	PlantTheme     *string `json:"plant_theme" binding:"omitempty,max=32"`
	ToyTheme       *string `json:"toy_theme" binding:"omitempty,max=32"`
	BubblesEnabled *bool   `json:"bubbles_enabled"`
}

func New(repository *repository.GameRepository) *GameService {
	return &GameService{repository: repository}
}

func (s *GameService) Connect(ctx context.Context, walletAddress, displayName string) (*ConnectResult, error) {
	walletAddress = strings.TrimSpace(walletAddress)
	if !walletPattern.MatchString(walletAddress) {
		return nil, apperror.ErrUnauthorized
	}

	player, created, err := s.repository.ConnectPlayer(ctx, walletAddress, strings.TrimSpace(displayName))
	if err != nil {
		return nil, err
	}
	snapshot, err := s.repository.Snapshot(ctx, player.ID)
	if err != nil {
		return nil, err
	}
	return &ConnectResult{Snapshot: snapshot, Created: created}, nil
}

// DemoSnapshot returns a backend-backed sample world without requiring a
// browser wallet. It uses an isolated player so demo reads never expose or
// overwrite a connected wallet's real data.
func (s *GameService) DemoSnapshot(ctx context.Context) (*model.GameSnapshot, error) {
	player, _, err := s.repository.ConnectDemoPlayer(ctx, demoWalletAddress, "Alex")
	if err != nil {
		return nil, err
	}
	return s.repository.Snapshot(ctx, player.ID)
}

func (s *GameService) Snapshot(ctx context.Context, playerID uint) (*model.GameSnapshot, error) {
	return s.repository.Snapshot(ctx, playerID)
}

func (s *GameService) Fish(ctx context.Context, playerID uint) ([]model.FishNFT, error) {
	return s.repository.Fish(ctx, playerID)
}

func (s *GameService) FishByID(ctx context.Context, playerID, fishID uint) (*model.FishNFT, error) {
	return s.repository.FishByID(ctx, playerID, fishID)
}

func (s *GameService) CareForFish(ctx context.Context, playerID, fishID uint, action string) (*model.FishNFT, error) {
	action = strings.ToLower(strings.TrimSpace(action))
	if action != "feed" && action != "clean" && action != "play" {
		return nil, apperror.ErrInvalidAction
	}
	return s.repository.CareForFish(ctx, playerID, fishID, action)
}

func (s *GameService) UpdateAquarium(ctx context.Context, playerID, aquariumID uint, input UpdateAquariumInput) (*model.Aquarium, error) {
	if input.Name != nil && strings.TrimSpace(*input.Name) == "" {
		return nil, apperror.ErrInvalidDecoration
	}
	return s.repository.UpdateAquarium(ctx, playerID, aquariumID, repository.AquariumSettings{
		Name: input.Name, LightTheme: input.LightTheme, PlantTheme: input.PlantTheme,
		ToyTheme: input.ToyTheme, BubblesEnabled: input.BubblesEnabled,
	})
}

func (s *GameService) Catalog(ctx context.Context, playerID uint) ([]model.CatalogItem, error) {
	return s.repository.Catalog(ctx, playerID)
}

func (s *GameService) PurchaseDecoration(ctx context.Context, playerID uint, code string) (*model.PlayerDecoration, error) {
	return s.repository.PurchaseDecoration(ctx, playerID, strings.ToLower(strings.TrimSpace(code)))
}

func (s *GameService) DailyTasks(ctx context.Context, playerID uint) ([]model.DailyTask, error) {
	return s.repository.DailyTasks(ctx, playerID)
}

func (s *GameService) ClaimDailyRewards(ctx context.Context, playerID uint) ([]model.DailyTask, int, error) {
	return s.repository.ClaimDailyRewards(ctx, playerID)
}
