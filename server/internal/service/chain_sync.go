package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"math/big"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/chain"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
)

// SyncChain brings the keeper's fish in line with the tokens the keeper's
// wallet holds. A minted fish can be sent to another wallet or sold on an NFT
// marketplace, and the game is not told: the chain has to be read.
//
//  1. Every token in the wallet: its fish is marked minted if the game
//     missed the mint, and moves into this keeper's tank if the database
//     still gives it to someone else.
//  2. Every minted fish of the keeper whose token is not in the wallet: it
//     goes to the tank of the token's owner, or into custody when that
//     wallet has no keeper yet.
//  3. Every pending fish whose voucher expired long enough ago: back to
//     off-chain when the token was never minted, otherwise as 1 or 2.
//
// Anything that does not add up (a token without a fish, other genes, a
// token that vanished) is left alone and reported in outcome.warnings: those
// are signs of a contract and a database that do not belong together, and
// guessing would move fish between keepers for no reason.
//
// The chain is read first, within SyncBudget; when the node is too slow the
// answer is CHAIN_UNAVAILABLE and nothing has been changed. The changes are
// then applied in one transaction that checks every fish again.
func (s *Service) SyncChain(ctx context.Context, playerID uint) (*dto.Mutation, error) {
	return s.syncChain(ctx, playerID, SyncBudget)
}

func (s *Service) syncChain(ctx context.Context, playerID uint, budget time.Duration) (*dto.Mutation, error) {
	if err := s.requireChain(); err != nil {
		return nil, err
	}
	player, err := s.repo.PlayerByID(ctx, playerID)
	if errors.Is(err, apperror.ErrNotFound) {
		return nil, apperror.ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	if !player.HasWallet() {
		return nil, apperror.ErrWalletRequired
	}
	wallet, err := chain.ParseAddress(player.WalletAddress)
	if err != nil {
		return nil, fmt.Errorf("keeper %d has an unusable wallet address: %w", player.ID, err)
	}

	chainCtx, cancel := context.WithTimeout(ctx, budget)
	plan, err := s.planSync(ctx, chainCtx, player, wallet)
	cancel()
	if err != nil {
		return nil, err
	}

	others := make([]uint, 0, len(plan.locks))
	for id := range plan.locks {
		others = append(others, id)
	}
	return s.mutateLocking(ctx, playerID, others, func(w *World) error {
		return s.applySync(w, plan)
	})
}

// syncAtSignIn runs the same check when a wallet signs in, so a keeper finds
// the fish their wallet received without pressing anything. It is best
// effort inside a small time budget: a slow or broken node must never keep a
// keeper out of the game.
func (s *Service) syncAtSignIn(ctx context.Context, player *model.Player) {
	if !s.ChainEnabled() || player == nil || !player.HasWallet() {
		return
	}
	if _, err := s.syncChain(ctx, player.ID, s.signInBudget); err != nil {
		slog.Warn("on-chain ownership was not checked at sign-in", "player_id", player.ID, "error", err)
	}
}

// syncPlan is what the chain says should change for one keeper. It is worked
// out before any transaction opens and applied by applySync.
type syncPlan struct {
	wallet common.Address
	// held is how many tokens the wallet holds.
	held int
	// arrivals are fish whose token is in the wallet and that are not yet a
	// minted fish of this keeper.
	arrivals []uint
	// departures are fish of this keeper whose token is in another wallet.
	departures []syncDeparture
	// releases are pending fish that were never minted and can no longer be.
	releases []uint
	warnings []string
	// locks are the other keepers whose rows applySync works on.
	locks                    map[uint]bool
	custodianID, custodyTank uint
}

type syncDeparture struct {
	fishID   uint
	newOwner common.Address
	// receiverID is the keeper that wallet belongs to; 0 sends the fish
	// into custody.
	receiverID uint
}

func (p *syncPlan) warn(format string, args ...any) {
	p.warnings = append(p.warnings, fmt.Sprintf(format, args...))
}

// planSync reads the chain and the database and decides what to change. ctx
// is for the database, chainCtx (with the time budget) for the chain.
func (s *Service) planSync(ctx, chainCtx context.Context, player *model.Player, wallet common.Address) (*syncPlan, error) {
	plan := &syncPlan{wallet: wallet, locks: map[uint]bool{}}

	tokens, err := s.walletTokens(chainCtx, wallet)
	if err != nil {
		return nil, err
	}
	plan.held = len(tokens)

	mine, err := s.repo.FishByOwner(ctx, player.ID)
	if err != nil {
		return nil, err
	}
	owned := make(map[uint]*model.Fish, len(mine))
	for _, fish := range mine {
		owned[fish.ID] = fish
	}
	now := s.Now()

	// 1. The tokens in the wallet.
	inWallet := make(map[uint]bool, len(tokens))
	for _, token := range tokens {
		id, ok := fishIDOf(token)
		if !ok {
			plan.warn("Token #%s in your wallet is not a fish of this game, so it was left alone.", token)
			continue
		}
		inWallet[id] = true
		fish := owned[id]
		if fish != nil && chainStatus(fish) == game.ChainMinted && s.onThisContract(fish) {
			continue // the database already agrees
		}
		if fish == nil {
			fish, err = s.repo.FishByID(ctx, id)
			if errors.Is(err, apperror.ErrNotFound) {
				plan.warn("Token #%d is in your wallet, but this game has no fish with that id, so it was left alone.", id)
				continue
			}
			if err != nil {
				return nil, err
			}
		}
		same, err := s.sameGenes(chainCtx, fish)
		if err != nil {
			return nil, err
		}
		if !same {
			plan.warn("Token #%d is in your wallet, but it carries other genes than fish #%d of this game, so it was left alone. The contract and this game's records do not belong together.", id, id)
			continue
		}
		if fish.OwnerID != player.ID {
			plan.locks[fish.OwnerID] = true
		}
		plan.arrivals = append(plan.arrivals, id)
	}

	// 2 and 3. The keeper's fish whose token is not in the wallet.
	for _, fish := range mine {
		if inWallet[fish.ID] {
			continue
		}
		pending := false
		switch chainStatus(fish) {
		case game.ChainMinted:
			if !s.onThisContract(fish) {
				plan.warn("%s was minted on another contract (%s), so its owner cannot be checked here.", fish.Name, fish.ContractAddress)
				continue
			}
		case game.ChainPending:
			if !mintExpired(fish, now) {
				continue // its voucher may still be used
			}
			pending = true
		default:
			continue
		}

		owner, exists, err := s.chain.OwnerOf(chainCtx, tokenOf(fish))
		if err != nil {
			return nil, chainUnavailable("token owner", err)
		}
		if !exists {
			if pending {
				plan.releases = append(plan.releases, fish.ID)
			} else {
				plan.warn("%s is recorded as minted, but token #%d does not exist on the contract, so nothing was changed. A local test chain forgets its tokens when it restarts.", fish.Name, fish.ID)
			}
			continue
		}
		if owner == wallet && !pending {
			continue // the token came back between the two reads
		}
		same, err := s.sameGenes(chainCtx, fish)
		if err != nil {
			return nil, err
		}
		switch {
		case !same && pending:
			// The id is taken by a token that is not this fish: a contract
			// and a database that do not belong together. Its vouchers have
			// expired and the id can never be minted on this contract, so
			// the fish goes back to off-chain instead of staying pending
			// (and shut out of the market) for good.
			plan.releases = append(plan.releases, fish.ID)
			plan.warn("Token #%d already exists on the contract with other genes, so %s cannot be minted there. The contract and this game's records do not belong together.", fish.ID, fish.Name)
		case !same:
			plan.warn("Token #%d on the contract carries other genes than %s, so nothing was changed. The contract and this game's records do not belong together.", fish.ID, fish.Name)
		case owner == wallet:
			plan.arrivals = append(plan.arrivals, fish.ID) // minted, and the game was not told
		default:
			plan.departures = append(plan.departures, syncDeparture{fishID: fish.ID, newOwner: owner})
		}
	}

	// Who receives the fish that left: the keeper with that wallet, or custody.
	for i := range plan.departures {
		departure := &plan.departures[i]
		receiver, err := s.repo.PlayerByWallet(ctx, chain.AddressHex(departure.newOwner))
		if err != nil && !errors.Is(err, apperror.ErrNotFound) {
			return nil, err
		}
		if err == nil && receiver.HasWallet() {
			departure.receiverID = receiver.ID
			plan.locks[receiver.ID] = true
		}
	}
	if len(plan.departures) > 0 {
		if plan.custodianID, plan.custodyTank, err = s.custodian(ctx); err != nil {
			return nil, err
		}
		plan.locks[plan.custodianID] = true
	}
	delete(plan.locks, player.ID)
	return plan, nil
}

// walletTokens lists the wallet's tokens. Listing is one call per token, so
// a transfer can land in the middle; the reader notices and the list is read
// again.
func (s *Service) walletTokens(ctx context.Context, wallet common.Address) ([]*big.Int, error) {
	for attempt := 0; attempt < 3; attempt++ {
		tokens, err := s.chain.TokensOf(ctx, wallet)
		switch {
		case err == nil:
			return tokens, nil
		case errors.Is(err, chain.ErrTooManyTokens):
			return nil, apperror.Withf(apperror.ErrTooManyTokens,
				"This wallet holds more than %d fish NFTs, which is more than the game can check in one go. Nothing was changed.", chain.DefaultMaxTokens)
		case !errors.Is(err, chain.ErrTokensChanged):
			return nil, chainUnavailable("wallet tokens", err)
		}
	}
	return nil, apperror.With(apperror.ErrChainUnavailable,
		"The tokens in your wallet kept moving while they were being read, so nothing was changed. Try again in a moment.")
}

// sameGenes reports whether the token with the fish's id carries the fish's
// genes: the proof that the token is this fish and not one minted for
// another database.
func (s *Service) sameGenes(ctx context.Context, fish *model.Fish) (bool, error) {
	onChain, err := s.chain.GenesOf(ctx, tokenOf(fish))
	if err != nil {
		return false, chainUnavailable("token genes", err)
	}
	genes, err := chain.ParseGenes(fish.Genes)
	return err == nil && onChain.Cmp(genes) == 0, nil
}

// fishIDOf turns a token id into a fish id. Ids that cannot be a row of the
// fish table are refused.
func fishIDOf(token *big.Int) (uint, bool) {
	if token == nil || token.Sign() <= 0 || !token.IsInt64() || token.Int64() > math.MaxUint32 {
		return 0, false
	}
	return uint(token.Int64()), true
}

// mintExpired reports whether the vouchers of a pending fish are safely out
// of date: past the deadline by the margin. A pending fish always has a
// deadline; one without is treated as expired.
func mintExpired(fish *model.Fish, now time.Time) bool {
	return fish.MintDeadline == nil || now.After(fish.MintDeadline.Add(releaseMargin))
}

// applySync applies a plan inside the keeper's transaction. Time has passed
// since the plan was made, so every fish is looked at again and anything
// that no longer fits is skipped: the next check sorts it out.
func (s *Service) applySync(w *World, plan *syncPlan) error {
	if err := w.RequireWallet(); err != nil {
		return err
	}
	for _, warning := range plan.warnings {
		w.Warn("%s", warning)
	}
	var arrived, left, minted, released []*model.Fish

	for _, id := range plan.arrivals {
		if mine, err := w.FishByID(id); err == nil {
			if chainStatus(mine) == game.ChainMinted && s.onThisContract(mine) {
				continue
			}
			// Minted by this keeper while the game was not looking: a closed
			// tab or a lost connection before the confirmation.
			if err := closeListing(w.ctx, w.tx, mine, w.Now); err != nil {
				return err
			}
			s.markMinted(mine, "", w.Now)
			w.RecordMint(mine)
			minted = append(minted, mine)
			continue
		}

		fish, err := w.tx.FishByID(w.ctx, id)
		if errors.Is(err, apperror.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		if !plan.locks[fish.OwnerID] {
			w.Warn("Fish #%d changed hands while the chain was being read. Check again in a moment.", id)
			continue
		}
		if err := s.receiveFish(w, fish, plan.wallet); err != nil {
			return err
		}
		arrived = append(arrived, fish)
	}

	for _, departure := range plan.departures {
		mine, err := w.FishByID(departure.fishID)
		if err != nil || chainStatus(mine) == game.ChainOffchain {
			continue // already moved by the other keeper's check, or no longer on-chain
		}
		if chainStatus(mine) == game.ChainPending {
			// Minted with the voucher and sent on before the game was told.
			s.markMinted(mine, "", w.Now)
			w.RecordMint(mine)
		}
		if err := closeListing(w.ctx, w.tx, mine, w.Now); err != nil {
			return err
		}
		if err := s.sendFish(w, mine, departure, plan); err != nil {
			return err
		}
		left = append(left, mine)
	}

	for _, id := range plan.releases {
		mine, err := w.FishByID(id)
		if err != nil || chainStatus(mine) != game.ChainPending || !mintExpired(mine, w.Now) {
			continue // a new voucher was issued in the meantime
		}
		mine.ChainStatus = game.ChainOffchain
		mine.ChainTokenID, mine.ContractAddress, mine.ChainID = "", "", 0
		mine.MintTxHash, mine.MintedAt, mine.MintDeadline = "", nil, nil
		w.Log("mint", fmt.Sprintf("%s was not minted before the mint permit ran out, so it is an off-chain fish again.", mine.Name), mine, 0, 0)
		released = append(released, mine)
	}

	if len(arrived) > 0 && w.Population() > w.Capacity() {
		w.Warn("Your display tank now holds %d fish and is built for %d. The chain decides who owns a fish, so none was turned away: move some to quarantine or fit a larger tank.",
			w.Population(), w.Capacity())
	}

	// The outcome names a fish only when the check was about exactly one
	// fish that is still the keeper's.
	w.out.fishID = nil
	if staying := append(append(append([]*model.Fish{}, arrived...), minted...), released...); len(staying) == 1 && len(left) == 0 {
		w.About(staying[0], nil)
	}

	var parts []string
	if len(arrived) > 0 {
		parts = append(parts, nameList(arrived)+" arrived in your tank")
	}
	if len(left) > 0 {
		parts = append(parts, nameList(left)+" left your tank")
	}
	if len(minted) > 0 {
		parts = append(parts, nameList(minted)+" "+isAre(len(minted))+" now recorded as minted")
	}
	if len(released) > 0 {
		parts = append(parts, nameList(released)+" "+isAre(len(released))+" off-chain again")
	}
	switch {
	case len(parts) > 0:
		w.Say("On-chain check: %s.", strings.Join(parts, "; "))
	case len(plan.warnings) > 0:
		w.Say("Nothing was changed, but some fish and tokens could not be matched.")
	default:
		w.Say("Nothing changed: your tank already matches your wallet (%s).", plural(plan.held, "fish NFT", "fish NFTs"))
	}
	return nil
}

// receiveFish moves a fish whose token is in the acting keeper's wallet out
// of its previous keeper's hands and into the acting keeper's display tank.
// The previous keeper's row is locked by the surrounding transaction.
func (s *Service) receiveFish(w *World, fish *model.Fish, wallet common.Address) error {
	previous, err := w.tx.PlayerByID(w.ctx, fish.OwnerID)
	if err != nil && !errors.Is(err, apperror.ErrNotFound) {
		return err
	}
	// System keepers (custody, the hatchery) have no logbook and no stats.
	informed := err == nil && !previous.IsHouse

	wasMinted := chainStatus(fish) == game.ChainMinted && s.onThisContract(fish)
	if err := closeListing(w.ctx, w.tx, fish, w.Now); err != nil {
		return err
	}
	var entries []*model.JournalEntry
	if !wasMinted {
		// The previous keeper minted it and sent it on before the game was told.
		s.markMinted(fish, "", w.Now)
		if informed {
			stats, err := w.tx.Stats(w.ctx, previous.ID)
			if err != nil {
				return err
			}
			stats.FishMinted++
			if err := w.tx.SaveStats(w.ctx, stats); err != nil {
				return err
			}
			entries = append(entries, journalEntry(previous.ID, w.Now, "mint",
				fmt.Sprintf("%s was minted as an NFT.", fish.Name), fish, 0, 0))
		}
	}
	if informed {
		entries = append(entries, journalEntry(previous.ID, w.Now, "transfer",
			fmt.Sprintf("%s left your tank: its NFT (token #%d) now belongs to %s (wallet %s).",
				fish.Name, fish.ID, w.Player.DisplayName, shortWallet(wallet)), fish, 0, 0))
		if err := w.tx.AddJournal(w.ctx, entries); err != nil {
			return err
		}
	}

	fish.OwnerID, fish.AquariumID = w.Player.ID, w.Tank.ID
	fish.Location, fish.Bond = sim.LocationTank, game.NewOwnerBond
	w.Fish = append(w.Fish, fish)
	w.Log("transfer", fmt.Sprintf("%s arrived in your tank: its NFT (token #%d) is in your wallet.", fish.Name, fish.ID), fish, 0, 0)
	return nil
}

// sendFish moves a fish whose token left the acting keeper's wallet to the
// keeper who owns that wallet, or into custody when nobody does.
func (s *Service) sendFish(w *World, fish *model.Fish, departure syncDeparture, plan *syncPlan) error {
	w.removeFish(fish.ID)

	if departure.receiverID != 0 && plan.locks[departure.receiverID] {
		// The receiver's world is loaded and brought up to now first, so the
		// fish is not made to live through hours it never spent in that tank.
		other, err := s.loadWorld(w.ctx, w.tx, departure.receiverID)
		if err != nil && !errors.Is(err, apperror.ErrUnauthorized) {
			return err
		}
		if err == nil {
			fish.OwnerID, fish.AquariumID = other.Player.ID, other.Tank.ID
			fish.Location, fish.Bond = sim.LocationTank, game.NewOwnerBond
			other.Fish = append(other.Fish, fish)
			other.Log("transfer", fmt.Sprintf("%s arrived in your tank: %s sent its NFT (token #%d) to your wallet.",
				fish.Name, w.Player.DisplayName, fish.ID), fish, 0, 0)
			other.dirty = true
			if err := other.unlockAchievements(); err != nil {
				return err
			}
			if err := other.save(); err != nil {
				return err
			}
			w.Log("transfer", fmt.Sprintf("%s left your tank: its NFT (token #%d) now belongs to %s (wallet %s).",
				fish.Name, fish.ID, other.Player.DisplayName, shortWallet(departure.newOwner)), fish, 0, 0)
			return nil
		}
	}

	fish.OwnerID, fish.AquariumID = plan.custodianID, plan.custodyTank
	fish.Location = sim.LocationTank
	if err := w.tx.SaveFish(w.ctx, fish); err != nil {
		return err
	}
	w.Log("transfer", fmt.Sprintf("%s left your tank: its NFT (token #%d) now belongs to wallet %s. The fish waits in %s until that keeper joins the game.",
		fish.Name, fish.ID, shortWallet(departure.newOwner), custodyName), fish, 0, 0)
	return nil
}

func isAre(count int) string {
	if count == 1 {
		return "is"
	}
	return "are"
}
