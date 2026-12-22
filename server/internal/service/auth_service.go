package service

import (
	"context"
	"errors"
	"strings"

	"server/internal/apperror"
	"server/internal/auth"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
	"server/internal/repository"
)

// Authenticate resolves a session token to its keeper. Any failure is
// UNAUTHORIZED.
func (s *Service) Authenticate(ctx context.Context, token string) (*model.Player, error) {
	playerID, err := s.tokens.Parse(token)
	if err != nil {
		return nil, apperror.ErrUnauthorized
	}
	player, err := s.repo.PlayerByID(ctx, playerID)
	if errors.Is(err, apperror.ErrNotFound) {
		return nil, apperror.With(apperror.ErrUnauthorized, "This keeper no longer exists. Sign in again.")
	}
	if err != nil {
		return nil, err
	}
	if player.IsHouse {
		return nil, apperror.ErrUnauthorized
	}
	return player, nil
}

// SignInGuest creates a guest keeper with a starter world.
func (s *Service) SignInGuest(ctx context.Context) (*dto.AuthResult, error) {
	placeholder, err := auth.NewNonce()
	if err != nil {
		return nil, err
	}
	var player *model.Player
	err = s.repo.Transaction(ctx, func(tx *repository.Repository) error {
		var err error
		player, err = s.createKeeper(ctx, tx, model.GuestWalletPrefix+placeholder, true)
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.session(ctx, player, true)
}

// WalletChallenge stores a single-use nonce for a wallet and returns the
// message the wallet has to sign. origin is the request's Origin header.
func (s *Service) WalletChallenge(ctx context.Context, walletAddress, origin string) (*dto.WalletChallenge, error) {
	walletAddress = strings.TrimSpace(walletAddress)
	if !auth.ValidWallet(walletAddress) {
		return nil, apperror.With(apperror.ErrValidation, "That is not a wallet address. It must be 0x followed by 40 hex characters.")
	}
	nonce, err := auth.NewNonce()
	if err != nil {
		return nil, err
	}
	now := s.Now()
	challenge := &model.AuthNonce{
		WalletAddress: auth.NormalizeWallet(walletAddress),
		Nonce:         nonce,
		Message:       auth.ChallengeMessage(walletAddress, s.signInURI(origin), s.settings.Chain.ChainID, nonce, now),
		IssuedAt:      now,
		ExpiresAt:     now.Add(game.NonceLifetime),
	}
	if err := s.repo.DeleteExpiredNonces(ctx, now); err != nil {
		return nil, err
	}
	if err := s.repo.SaveNonce(ctx, challenge); err != nil {
		return nil, err
	}
	return &dto.WalletChallenge{
		Message:   challenge.Message,
		Nonce:     challenge.Nonce,
		ExpiresAt: dto.Stamp(challenge.ExpiresAt),
	}, nil
}

// signInURI is the site named in the sign-in message: the calling origin when
// it is an allowed one, otherwise the first configured frontend.
func (s *Service) signInURI(origin string) string {
	origin = strings.TrimRight(strings.TrimSpace(origin), "/")
	first := ""
	for _, allowed := range s.settings.FrontendOrigins {
		if origin != "" && (allowed == "*" || allowed == origin) {
			return origin
		}
		if first == "" && allowed != "*" {
			first = allowed
		}
	}
	if first == "" {
		return "http://localhost:4000"
	}
	return first
}

// VerifyWallet checks a signed challenge and opens a session.
//
//   - A wallet that already has a keeper signs that keeper in.
//   - Otherwise, when guestToken is a valid guest session, that guest is
//     promoted to the wallet and keeps all progress.
//   - Otherwise a new keeper is created.
func (s *Service) VerifyWallet(ctx context.Context, walletAddress, signature, guestToken string) (*dto.AuthResult, error) {
	walletAddress = strings.TrimSpace(walletAddress)
	if !auth.ValidWallet(walletAddress) {
		return nil, apperror.With(apperror.ErrValidation, "That is not a wallet address. It must be 0x followed by 40 hex characters.")
	}
	wallet := auth.NormalizeWallet(walletAddress)
	now := s.Now()

	challenge, err := s.repo.NonceByWallet(ctx, wallet)
	if errors.Is(err, apperror.ErrNotFound) {
		return nil, apperror.ErrNonceExpired
	}
	if err != nil {
		return nil, err
	}
	if now.After(challenge.ExpiresAt) {
		return nil, apperror.ErrNonceExpired
	}
	if err := auth.VerifyPersonalSign(wallet, challenge.Message, signature); err != nil {
		return nil, apperror.ErrInvalidSignature
	}

	guestID := uint(0)
	if guestToken != "" {
		if id, err := s.tokens.Parse(guestToken); err == nil {
			guestID = id
		}
	}

	var player *model.Player
	created := false
	err = s.repo.Transaction(ctx, func(tx *repository.Repository) error {
		// Burning the nonce first makes the signature single-use even when
		// two requests race.
		burned, err := tx.BurnNonce(ctx, wallet, challenge.Nonce)
		if err != nil {
			return err
		}
		if !burned {
			return apperror.ErrNonceExpired
		}

		existing, err := tx.PlayerByWallet(ctx, wallet)
		if err == nil {
			player = existing
			return nil
		}
		if !errors.Is(err, apperror.ErrNotFound) {
			return err
		}

		if guestID != 0 {
			locked, err := tx.LockPlayers(ctx, guestID)
			if err != nil {
				return err
			}
			if guest := locked[guestID]; guest != nil && guest.IsGuest {
				guest.WalletAddress = wallet
				guest.IsGuest = false
				if guest.DisplayName == guestName {
					guest.DisplayName = walletName
				}
				player = guest
				return tx.SavePlayer(ctx, guest)
			}
		}

		player, err = s.createKeeper(ctx, tx, wallet, false)
		created = err == nil
		return err
	})
	if err != nil {
		return nil, err
	}
	// The wallet may hold fish this keeper does not have yet, or have sent
	// some away. Never a reason to refuse the sign-in.
	s.syncAtSignIn(ctx, player)
	return s.session(ctx, player, created)
}

// session issues a token for the keeper and loads the snapshot.
func (s *Service) session(ctx context.Context, player *model.Player, created bool) (*dto.AuthResult, error) {
	lifetime := s.settings.WalletSession
	if player.IsGuest {
		lifetime = game.GuestSession
	}
	token, expiresAt, err := s.tokens.Issue(player.ID, player.IsGuest, lifetime)
	if err != nil {
		return nil, err
	}
	snapshot, err := s.Bootstrap(ctx, player.ID)
	if err != nil {
		return nil, err
	}
	return &dto.AuthResult{
		Token:     token,
		ExpiresAt: dto.Stamp(expiresAt),
		Created:   created,
		Snapshot:  *snapshot,
	}, nil
}

// ChainConfig reports the network fish are minted on and whether minting is
// switched on.
func (s *Service) ChainConfig() dto.ChainConfig {
	chain := s.settings.Chain
	result := dto.ChainConfig{
		Enabled:         s.ChainEnabled(),
		ChainID:         chain.ChainID,
		ChainName:       chain.Name,
		CurrencySymbol:  chain.CurrencySymbol,
		RPCURL:          chain.PublicRPCURL,
		ExplorerURL:     chain.ExplorerURL,
		ContractAddress: chain.ContractAddress,
	}
	if result.Enabled {
		// The address in the form vouchers and fish carry it.
		result.ContractAddress = s.contractHex()
	}
	return result
}

// ChainEnabled reports whether the server can mint: it was given a voucher
// signer and a chain reader that fit together. Setting the three variables
// is not enough: a minter key or contract address that cannot be parsed
// leaves minting off. Blockchain features answer CHAIN_DISABLED when it is
// false.
func (s *Service) ChainEnabled() bool { return s.signer != nil && s.chain != nil }

// Catalog returns the public reference data.
func (s *Service) Catalog() dto.Catalog { return dto.NewCatalog() }
