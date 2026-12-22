package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"server/internal/apperror"
	"server/internal/chain"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
)

// MintVoucher signs the permission to mint one of the keeper's fish to the
// keeper's wallet and marks the fish "pending". Nothing is sent to the chain:
// the keeper's wallet submits the voucher and pays the gas.
//
// Asking again for a pending fish is fine: every call signs a fresh voucher
// with a later deadline. The earlier vouchers stay valid until their own
// deadlines, which is why the stored deadline only ever moves forward.
func (s *Service) MintVoucher(ctx context.Context, playerID, fishID uint) (*dto.MintVoucherResult, error) {
	if err := s.requireChain(); err != nil {
		return nil, err
	}
	var result *dto.MintVoucherResult
	_, err := s.Mutate(ctx, playerID, func(w *World) error {
		if err := w.RequireWallet(); err != nil {
			return err
		}
		fish, err := w.FishByID(fishID)
		if err != nil {
			return err
		}
		if chainStatus(fish) == game.ChainMinted {
			return apperror.Withf(apperror.ErrAlreadyMinted,
				"%s is already an NFT (token #%d). Check on-chain ownership if your tank looks out of date.", fish.Name, fish.ID)
		}
		if fish.Location == sim.LocationMarket {
			return apperror.Withf(apperror.ErrFishBusy,
				"%s is listed on the market. Cancel the listing, then mint it.", fish.Name)
		}

		// Whole seconds: the contract compares the deadline with a block
		// timestamp, and the stored value must be the signed one.
		deadline := w.Now.Add(s.settings.Chain.VoucherTTL).Truncate(time.Second)
		voucher, err := chain.NewVoucher(w.Player.WalletAddress, uint64(fish.ID), fish.Genes, deadline)
		if err != nil {
			return fmt.Errorf("mint voucher for fish %d: %w", fish.ID, err)
		}
		signature, err := s.signer.Sign(voucher)
		if err != nil {
			return fmt.Errorf("mint voucher for fish %d: %w", fish.ID, err)
		}
		payload, err := voucher.Payload()
		if err != nil {
			return fmt.Errorf("mint voucher for fish %d: %w", fish.ID, err)
		}

		fish.ChainStatus = game.ChainPending
		fish.ChainTokenID = payload.TokenID
		fish.ContractAddress = s.contractHex()
		fish.ChainID = s.settings.Chain.ChainID
		fish.MintTxHash, fish.MintedAt = "", nil
		if fish.MintDeadline == nil || deadline.After(*fish.MintDeadline) {
			fish.MintDeadline = &deadline
		}

		result = &dto.MintVoucherResult{
			Voucher: dto.MintVoucher{
				To: payload.To, TokenID: payload.TokenID, Genes: payload.Genes, Deadline: payload.Deadline,
			},
			Signature:       hexutil.Encode(signature),
			ContractAddress: fish.ContractAddress,
			ChainID:         fish.ChainID,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// ConfirmMint marks a fish as minted once the chain proves it. The client's
// word is not taken for anything: the transaction hash is only a pointer to
// what the server then reads itself.
//
//  1. The transaction is in a block and succeeded.
//  2. Its receipt holds FishMinted(to, tokenId, genes) from the game's own
//     contract, for this fish, to the keeper's wallet.
//  3. ownerOf(tokenId) is the keeper's wallet right now.
//
// When all three hold the fish becomes "minted" whatever the database said
// before. Confirming a fish that is already minted changes nothing and
// answers with the current state.
func (s *Service) ConfirmMint(ctx context.Context, playerID, fishID uint, txHash string) (*dto.Mutation, error) {
	if err := s.requireChain(); err != nil {
		return nil, err
	}
	hash, err := chain.ParseTxHash(strings.TrimSpace(txHash))
	if err != nil {
		return nil, apperror.With(apperror.ErrValidation,
			"tx_hash must be the hash of the mint transaction: 0x followed by 64 hex characters.")
	}

	// What the database says, read without a transaction: the chain is asked next.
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
	fish, err := s.repo.FishByID(ctx, fishID)
	if errors.Is(err, apperror.ErrNotFound) || (err == nil && fish.OwnerID != playerID) {
		return nil, apperror.With(apperror.ErrNotFound, "That fish does not exist, or it is not yours.")
	}
	if err != nil {
		return nil, err
	}

	if chainStatus(fish) != game.ChainMinted {
		if err := s.verifyMint(ctx, wallet, fish, hash); err != nil {
			return nil, err
		}
	}

	return s.Mutate(ctx, playerID, func(w *World) error {
		if err := w.RequireWallet(); err != nil {
			return err
		}
		// The same checks again, now on locked rows.
		fish, err := w.FishByID(fishID)
		if err != nil {
			return err
		}
		w.About(fish, nil)
		if chainStatus(fish) == game.ChainMinted {
			// Reported twice, or found by a sync in the meantime. The stored
			// transaction hash stays as it is.
			w.Say("%s is already an NFT: token #%s.", fish.Name, fish.ChainTokenID)
			return nil
		}
		if w.Player.WalletAddress != player.WalletAddress {
			return apperror.With(apperror.ErrMintMismatch, "Your keeper changed wallets while the mint was being checked. Check it again.")
		}
		if fish.Location == sim.LocationMarket {
			// Only possible when the chain's clock let an expired voucher
			// through. The chain wins: an NFT cannot be sold for pearls.
			if err := closeListing(w.ctx, w.tx, fish, w.Now); err != nil {
				return err
			}
			w.Warn("%s was listed on the market. The listing was cancelled: an NFT is traded with a wallet, not for pearls.", fish.Name)
		}
		s.markMinted(fish, hash.Hex(), w.Now)
		w.RecordMint(fish)
		w.Say("%s is now an NFT: token #%s is in your wallet.", fish.Name, fish.ChainTokenID)
		return nil
	})
}

// verifyMint asks the chain the three questions of ConfirmMint. It returns
// nil only when the transaction minted this fish to wallet and wallet still
// owns the token.
func (s *Service) verifyMint(ctx context.Context, wallet common.Address, fish *model.Fish, hash common.Hash) error {
	ctx, cancel := context.WithTimeout(ctx, ConfirmBudget)
	defer cancel()

	receipt, found, err := s.waitForReceipt(ctx, hash)
	if err != nil {
		return chainUnavailable("mint receipt", err)
	}
	if !found {
		return apperror.With(apperror.ErrTxNotConfirmed,
			"The mint transaction is not in a block yet. Wait a few seconds and check again.")
	}
	if !receipt.Success {
		return apperror.Withf(apperror.ErrTxFailed,
			"The transaction was mined, but the contract refused it, so it did not mint %s. Start the mint again to get a fresh permit; if an earlier attempt already went through, check on-chain ownership instead.", fish.Name)
	}

	token := tokenOf(fish)
	event, minted := chain.FindFishMinted(receipt, s.chain.Contract(), token)
	if !minted {
		return apperror.Withf(apperror.ErrMintMismatch,
			"That transaction did not mint %s (token #%s) on the game's contract. Send the hash of this fish's own mint transaction.", fish.Name, token)
	}
	if event.To != wallet {
		return apperror.Withf(apperror.ErrMintMismatch,
			"That transaction minted token #%s to another wallet (%s), not to yours.", token, shortWallet(event.To))
	}
	// The contract stores the genes the voucher carried. Other genes mean the
	// token was minted for another fish with the same id: the contract has
	// outlived the database it was deployed for.
	if genes, err := chain.ParseGenes(fish.Genes); err != nil || event.Genes.Cmp(genes) != 0 {
		return apperror.Withf(apperror.ErrMintMismatch,
			"Token #%s on the contract carries other genes than %s, so it is not this fish. The contract and this game's records do not belong together.", token, fish.Name)
	}

	owner, exists, err := s.chain.OwnerOf(ctx, token)
	if err != nil {
		return chainUnavailable("token owner", err)
	}
	if !exists {
		// The receipt came from a node that is a block ahead of the one that
		// answered ownerOf. A moment later they agree.
		return apperror.With(apperror.ErrTxNotConfirmed,
			"The mint is in a block, but the node the game reads has not caught up yet. Wait a few seconds and check again.")
	}
	if owner != wallet {
		return apperror.Withf(apperror.ErrMintMismatch,
			"%s was minted, but token #%s has already moved to another wallet (%s). Check on-chain ownership to update your tank.", fish.Name, token, shortWallet(owner))
	}
	return nil
}

// waitForReceipt reads the receipt of a transaction, asking again for a
// short while when it is not in a block yet: a wallet reports a transaction
// as mined a moment before every node has it.
func (s *Service) waitForReceipt(ctx context.Context, hash common.Hash) (chain.Receipt, bool, error) {
	deadline := time.Now().Add(s.receiptWait)
	for {
		receipt, found, err := s.chain.Receipt(ctx, hash)
		if err != nil || found {
			return receipt, found, err
		}
		if time.Until(deadline) < receiptPoll {
			return chain.Receipt{}, false, nil
		}
		select {
		case <-ctx.Done():
			return chain.Receipt{}, false, ctx.Err()
		case <-time.After(receiptPoll):
		}
	}
}
