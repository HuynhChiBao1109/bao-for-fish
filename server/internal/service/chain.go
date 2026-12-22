package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/chain"
	"server/internal/game"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
)

// The blockchain side of the game: the fish stay in the database and are
// looked after off-chain, and a keeper can mint one as an ERC-721 token.
//
//   - mint_service.go      the voucher the minter key signs, and the check
//     of the mint transaction
//   - chain_sync.go        bringing the database back in line with who owns
//     which token
//   - metadata_service.go  what wallets and marketplaces show for a token
//
// One rule holds everywhere: the chain is never asked anything inside a
// database transaction. A node can take seconds to answer, and a transaction
// holds the keeper's row lock. Every flow first reads the chain, then opens
// one transaction and checks the database state again before it writes.

// VoucherSigner signs mint vouchers with the minter key. *chain.Signer is the
// real one.
type VoucherSigner interface {
	// Address is the minter: the account that needs MINTER_ROLE.
	Address() common.Address
	ChainID() *big.Int
	Contract() common.Address
	Sign(voucher chain.Voucher) ([]byte, error)
}

// ChainReader is what the game reads from the BaoFish contract.
// *chain.HTTPReader is the real one; tests use a fake.
type ChainReader interface {
	Contract() common.Address
	ChainID(ctx context.Context) (*big.Int, error)
	OwnerOf(ctx context.Context, tokenID *big.Int) (owner common.Address, exists bool, err error)
	TokensOf(ctx context.Context, owner common.Address) ([]*big.Int, error)
	GenesOf(ctx context.Context, tokenID *big.Int) (*big.Int, error)
	HasMinterRole(ctx context.Context, account common.Address) (bool, error)
	Receipt(ctx context.Context, txHash common.Hash) (receipt chain.Receipt, found bool, err error)
}

const (
	// ConfirmBudget is the longest POST /fish/:id/mint/confirm spends
	// talking to the chain.
	ConfirmBudget = 10 * time.Second
	// SyncBudget is the longest POST /chain/sync spends reading the chain.
	// When it runs out nothing has been changed.
	SyncBudget = 20 * time.Second
	// signInSyncBudget is what a wallet sign-in may spend on the same check.
	signInSyncBudget = 3 * time.Second

	// defaultReceiptWait is how long a confirm waits for the transaction to
	// reach a block before it answers TX_NOT_CONFIRMED.
	defaultReceiptWait = 4 * time.Second
	receiptPoll        = 500 * time.Millisecond

	// releaseMargin is how long after its voucher expired a "pending" fish
	// stays pending. The deadline is judged by the chain's clock, which can
	// run behind the server's; freeing the fish too early would let a keeper
	// sell it for pearls and still mint it with the old voucher.
	releaseMargin = 10 * time.Minute

	custodyWallet = model.HouseWalletPrefix + "bao-custody"
	custodyName   = "Bao's Holding Tank"
)

// chainMismatch explains why a signer and a reader cannot work together
// ("" when they can).
func chainMismatch(signer VoucherSigner, reader ChainReader, chainID int64) string {
	switch {
	case signer.Contract() != reader.Contract():
		return "the voucher signer and the chain reader are set up for different contracts"
	case signer.ChainID() == nil || !signer.ChainID().IsInt64() || signer.ChainID().Int64() != chainID:
		return fmt.Sprintf("the voucher signer is set up for chain %v, the game for chain %d", signer.ChainID(), chainID)
	default:
		return ""
	}
}

// requireChain answers CHAIN_DISABLED when the server cannot mint.
func (s *Service) requireChain() error {
	if !s.ChainEnabled() {
		return apperror.With(apperror.ErrChainDisabled,
			"Minting is switched off on this server, so fish cannot be minted or checked on-chain here.")
	}
	return nil
}

// contractHex is the contract address in EIP-55 form, the way it is stored
// on a fish and sent to clients.
func (s *Service) contractHex() string { return s.chain.Contract().Hex() }

// onThisContract reports whether a pending or minted fish belongs to the
// contract and chain this server is set up for. A fish minted before the
// operator changed CONTRACT_ADDRESS does not, and the chain cannot be asked
// about it here.
func (s *Service) onThisContract(fish *model.Fish) bool {
	return strings.EqualFold(fish.ContractAddress, s.contractHex()) && fish.ChainID == s.settings.Chain.ChainID
}

// tokenOf is the token id of a fish: its database id.
func tokenOf(fish *model.Fish) *big.Int { return new(big.Int).SetUint64(uint64(fish.ID)) }

// chainStatus reads the status column; rows from before it existed are off-chain.
func chainStatus(fish *model.Fish) string {
	if fish.ChainStatus == "" {
		return game.ChainOffchain
	}
	return fish.ChainStatus
}

// markMinted writes the facts of a verified mint onto the fish. The token id
// is always the fish id; txHash is "" when the mint was found by a sync and
// its transaction is not known.
func (s *Service) markMinted(fish *model.Fish, txHash string, now time.Time) {
	fish.ChainStatus = game.ChainMinted
	fish.ChainTokenID = tokenOf(fish).String()
	fish.ContractAddress = s.contractHex()
	fish.ChainID = s.settings.Chain.ChainID
	fish.MintTxHash = txHash
	fish.MintedAt = &now
	fish.MintDeadline = nil
}

// chainUnavailable turns a failed chain read into CHAIN_UNAVAILABLE. The
// cause is logged, not returned: it is of no use to a keeper. Errors of
// package chain never contain the RPC URL.
func chainUnavailable(action string, err error) error {
	slog.Warn("chain read failed", "action", action, "error", err)
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return apperror.With(apperror.ErrChainUnavailable,
			"The blockchain took too long to answer, so nothing was changed. Try again in a moment.")
	}
	return apperror.ErrChainUnavailable
}

// CheckChainSetup asks the node whether the server is set up to mint on it:
// the node serves the configured chain, and the minter key holds MINTER_ROLE
// on the contract. It returns one sentence per problem, none when all is
// well, and an error when the node could not be asked. It is a startup
// diagnostic: nothing depends on its answer.
func (s *Service) CheckChainSetup(ctx context.Context) ([]string, error) {
	if !s.ChainEnabled() {
		return nil, nil
	}
	var problems []string
	want := s.settings.Chain.ChainID
	got, err := s.chain.ChainID(ctx)
	if err != nil {
		return nil, fmt.Errorf("read the chain id: %w", err)
	}
	if !got.IsInt64() || got.Int64() != want {
		// On another chain the contract is not the game's contract, so the
		// role cannot be checked either.
		return []string{fmt.Sprintf(
			"BLOCKCHAIN_RPC serves chain %s but CHAIN_ID is %d: vouchers signed for chain %d will be refused, and ownership is read from the wrong chain",
			got, want, want)}, nil
	}
	isMinter, err := s.chain.HasMinterRole(ctx, s.signer.Address())
	if err != nil {
		return nil, fmt.Errorf("read the minter role (is CONTRACT_ADDRESS a BaoFish contract on chain %d?): %w", want, err)
	}
	if !isMinter {
		problems = append(problems, fmt.Sprintf(
			"the minter key's address %s does not hold MINTER_ROLE on %s: every mint will be refused with InvalidSigner until an admin grants it the role",
			chain.AddressHex(s.signer.Address()), s.contractHex()))
	}
	return problems, nil
}

// ---------------------------------------------------------------------------
// Custody
// ---------------------------------------------------------------------------

// custodian returns the id of the system keeper that holds minted fish whose
// token belongs to a wallet that has not joined the game, and the id of its
// tank. It is a house keeper: nobody can sign in as it and its world is never
// simulated, so a fish in custody does not get hungry, grow, fall sick or
// lose health while it waits. Must be called outside a transaction.
func (s *Service) custodian(ctx context.Context) (playerID, tankID uint, err error) {
	if id := s.custodianID.Load(); id != 0 {
		if tank, err := s.repo.TankByPlayer(ctx, uint(id)); err == nil {
			return uint(id), tank.ID, nil
		}
	}
	create := func() error {
		return s.repo.Transaction(ctx, func(tx *repository.Repository) error {
			keeper, err := tx.PlayerByWallet(ctx, custodyWallet)
			if errors.Is(err, apperror.ErrNotFound) {
				keeper = &model.Player{
					WalletAddress: custodyWallet, DisplayName: custodyName, Pearls: 0, Level: 1,
					IsHouse: true, WorldVersion: model.CurrentWorldVersion,
				}
				err = tx.CreatePlayer(ctx, keeper)
			}
			if err != nil {
				return err
			}
			tank, err := tx.TankByPlayer(ctx, keeper.ID)
			if errors.Is(err, apperror.ErrNotFound) {
				tank = s.newTank(keeper, s.Now())
				tank.Name, tank.Tier = custodyName, game.TierReef
				err = tx.CreateTank(ctx, tank)
			}
			if err != nil {
				return err
			}
			playerID, tankID = keeper.ID, tank.ID
			return nil
		})
	}
	// Two requests can both find no custodian and both try to create it; the
	// unique wallet index lets one win, and the other finds it on a second look.
	if err = create(); err != nil {
		if err = create(); err != nil {
			return 0, 0, err
		}
	}
	s.custodianID.Store(uint64(playerID))
	return playerID, tankID, nil
}

// closeListing takes a fish that is changing hands, or has just been found
// minted, off the pearl market. Its listing is cancelled, not sold.
func closeListing(ctx context.Context, tx *repository.Repository, fish *model.Fish, now time.Time) error {
	if fish.ListingID != nil {
		listing, err := tx.LockListing(ctx, *fish.ListingID)
		if err != nil && !errors.Is(err, apperror.ErrNotFound) {
			return err
		}
		if err == nil && listing.Status == model.ListingOpen {
			listing.Status, listing.ClosedAt = model.ListingCancelled, &now
			if err := tx.SaveListing(ctx, listing); err != nil {
				return err
			}
		}
	}
	fish.ListingID = nil
	if fish.Location == sim.LocationMarket {
		fish.Location = sim.LocationTank
	}
	return nil
}

// shortWallet abbreviates an address for a sentence: 0x7099…79c8.
func shortWallet(address common.Address) string {
	text := chain.AddressHex(address)
	return text[:6] + "…" + text[len(text)-4:]
}
