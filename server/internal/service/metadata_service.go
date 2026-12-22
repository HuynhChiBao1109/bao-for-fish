package service

import (
	"context"
	"errors"
	"regexp"
	"strconv"

	"server/internal/apperror"
	"server/internal/chain"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
)

// tokenIDPattern is a token id as the contract prints it in tokenURI: plain
// decimal digits without a sign, spaces or leading zeros.
var tokenIDPattern = regexp.MustCompile(`^[1-9][0-9]{0,9}$`)

// TokenMetadata is the ERC-721 metadata of a token: what wallets and
// marketplaces show for it. It is public and served even when minting is
// switched off, because tokens outlive the server's settings.
//
// Only a fish that is pending or minted has metadata. Any other id answers
// NOT_FOUND: an off-chain fish is not an NFT.
func (s *Service) TokenMetadata(ctx context.Context, tokenID string) (*chain.TokenMetadata, error) {
	fish, err := s.tokenFish(ctx, tokenID)
	if err != nil {
		return nil, err
	}
	metadata := chain.Metadata(fish, s.settings.PublicAPIURL, s.frontendURL())
	return &metadata, nil
}

// TokenImage is the token's picture: a static SVG of the fish, drawn from
// its genes with the shapes the game itself uses.
func (s *Service) TokenImage(ctx context.Context, tokenID string) ([]byte, error) {
	fish, err := s.tokenFish(ctx, tokenID)
	if err != nil {
		return nil, err
	}
	return chain.SVG(fish), nil
}

// tokenFish loads the fish behind a token id. The fish is read as it was
// last saved: a public, cacheable page must not run a keeper's simulation.
func (s *Service) tokenFish(ctx context.Context, tokenID string) (chain.Fish, error) {
	notFound := apperror.With(apperror.ErrNotFound, "There is no fish NFT with that token id.")
	if !tokenIDPattern.MatchString(tokenID) {
		return chain.Fish{}, notFound
	}
	id, err := strconv.ParseUint(tokenID, 10, 32)
	if err != nil {
		return chain.Fish{}, notFound
	}
	fish, err := s.repo.FishByID(ctx, uint(id))
	if errors.Is(err, apperror.ErrNotFound) {
		return chain.Fish{}, notFound
	}
	if err != nil {
		return chain.Fish{}, err
	}
	if status := chainStatus(fish); status != game.ChainPending && status != game.ChainMinted {
		return chain.Fish{}, notFound
	}
	return tokenFishOf(fish), nil
}

// tokenFishOf describes a fish row for the metadata and the image.
func tokenFishOf(fish *model.Fish) chain.Fish {
	species := game.MustSpecies(fish.SpeciesCode)
	genes := gamestate.GenesOf(fish)
	look := game.LookOf(genes, species.Body)
	sex := fish.Sex
	if sex == "" {
		sex = genes.Sex()
	}
	return chain.Fish{
		TokenID:     uint64(fish.ID),
		InGame:      true,
		Name:        fish.Name,
		SpeciesName: species.Name,
		Body:        look.Body,
		Pattern:     look.Pattern,
		Fin:         look.Fin,
		Primary:     look.Primary,
		Secondary:   look.Secondary,
		Accent:      look.Accent,
		Shimmer:     look.Shimmer,
		Sex:         sex,
		Generation:  fish.Generation,
		Genes:       genes.Hex(),
		Level:       fish.Level,
		Stage:       fish.Stage,
		Rarity:      fish.Rarity,
	}
}

// frontendURL is the site a token links back to: the first configured
// origin that is a real one ("" when only "*" is configured).
func (s *Service) frontendURL() string {
	for _, origin := range s.settings.FrontendOrigins {
		if origin != "*" {
			return origin
		}
	}
	return ""
}
