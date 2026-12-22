package service

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"testing"
	"time"

	"server/internal/chain"
	"server/internal/game"
	"server/internal/model"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
)

// custodian returns the custody keeper, or nil when none was ever needed.
func (h *chainHarness) custodian() *model.Player {
	h.t.Helper()
	var keepers []model.Player
	if err := h.db.Where("wallet_address = ?", custodyWallet).Find(&keepers).Error; err != nil {
		h.t.Fatalf("look for the custodian: %v", err)
	}
	if len(keepers) == 0 {
		return nil
	}
	if len(keepers) > 1 {
		h.t.Fatalf("%d custodians, want one", len(keepers))
	}
	return &keepers[0]
}

func (h *chainHarness) unlocked(playerID uint, code string) bool {
	h.t.Helper()
	var count int64
	if err := h.db.Model(&model.PlayerAchievement{}).Where("player_id = ? AND code = ?", playerID, code).Count(&count).Error; err != nil {
		h.t.Fatalf("achievements of %d: %v", playerID, err)
	}
	return count > 0
}

// unchanged fails when a sync that had to leave everything alone did not.
func (h *chainHarness) unchanged(before *model.Fish) {
	h.t.Helper()
	after := h.row(before.ID)
	if after.OwnerID != before.OwnerID || after.AquariumID != before.AquariumID || after.ChainStatus != before.ChainStatus ||
		after.ChainTokenID != before.ChainTokenID || after.ContractAddress != before.ContractAddress || after.Location != before.Location {
		h.t.Fatalf("fish %d changed: owner %d→%d, status %s→%s, location %s→%s", before.ID,
			before.OwnerID, after.OwnerID, before.ChainStatus, after.ChainStatus, before.Location, after.Location)
	}
}

func TestSyncWithNothingToDo(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)

	result := h.sync(an)
	if want := "Nothing changed: your tank already matches your wallet (0 fish NFTs)."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	if len(result.Outcome.Warnings) != 0 || result.Outcome.FishID != nil {
		t.Fatalf("outcome = %+v", result.Outcome)
	}

	pip := h.fish(an, "Pip")
	h.mint(an, pip.ID)
	h.reads = nil
	result = h.sync(an)
	if want := "Nothing changed: your tank already matches your wallet (1 fish NFT)."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	// A wallet whose tokens the game already knows costs one read.
	if fmt.Sprint(h.reads) != "[TokensOf]" {
		t.Fatalf("reads = %v, want only the token list", h.reads)
	}
	if len(h.journal(an, "transfer")) != 0 || h.custodian() != nil {
		t.Fatal("a check that changes nothing must not write anything")
	}
}

func TestSyncRefusals(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	binh := h.keeper(walletBinh)
	pip := h.fish(an, "Pip")
	h.mint(an, pip.ID)
	h.contract.Transfer(uint64(pip.ID), walletBinh)
	before := h.row(pip.ID)

	guest := h.guest()
	_, err := h.svc.SyncChain(h.ctx, guest)
	h.wantCode(err, "WALLET_REQUIRED")
	_, err = h.svc.SyncChain(h.ctx, 9999)
	h.wantCode(err, "UNAUTHORIZED")

	// The node is down: nothing is changed, for either keeper.
	h.contract.Fail = errors.New("connection refused")
	_, err = h.svc.SyncChain(h.ctx, an)
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	_, err = h.svc.SyncChain(h.ctx, binh)
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	h.contract.Fail = nil
	h.unchanged(before)

	// The node answers the token list and then hangs: the budget ends the
	// wait, and the half-read plan is thrown away.
	h.onRead = func(method string) {
		if method == "OwnerOf" {
			time.Sleep(300 * time.Millisecond)
		}
	}
	started := time.Now()
	_, err = h.svc.syncChain(h.ctx, an, 100*time.Millisecond)
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	if !strings.Contains(err.Error(), "too long") {
		t.Fatalf("a timeout should say the chain took too long: %v", err)
	}
	if time.Since(started) > 5*time.Second {
		t.Fatalf("gave up after %s", time.Since(started))
	}
	h.onRead = nil
	h.unchanged(before)
	if len(h.journal(an, "transfer"))+len(h.journal(binh, "transfer")) != 0 {
		t.Fatal("a failed check wrote to a logbook")
	}

	// More tokens than the game reads in one go.
	h.contract.TokensErr, h.contract.TokensErrTimes = chain.ErrTooManyTokens, 1
	_, err = h.svc.SyncChain(h.ctx, an)
	h.wantCode(err, "TOO_MANY_TOKENS")
	h.unchanged(before)
}

func TestSyncReadsTheTokenListAgainWhenItMoved(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.mintOnChain(an, pip.ID)

	// A transfer landed in the middle of listing twice; the third list is whole.
	h.contract.TokensErr, h.contract.TokensErrTimes = chain.ErrTokensChanged, 2
	result := h.sync(an)
	if h.count("TokensOf") != 3 || h.row(pip.ID).ChainStatus != game.ChainMinted {
		t.Fatalf("read the list %d times, fish is %s", h.count("TokensOf"), h.row(pip.ID).ChainStatus)
	}
	if !strings.Contains(result.Outcome.Message, "Pip is now recorded as minted") {
		t.Fatalf("message = %q", result.Outcome.Message)
	}

	// It never settles: the keeper is asked to try again.
	h.reads = nil
	h.contract.TokensErr, h.contract.TokensErrTimes = chain.ErrTokensChanged, 100
	_, err := h.svc.SyncChain(h.ctx, an)
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	if h.count("TokensOf") != 3 {
		t.Fatalf("read the list %d times before giving up, want 3", h.count("TokensOf"))
	}
}

// The keeper closed the tab between the wallet's confirmation and the
// game's: the token exists, the fish still says pending.
func TestSyncFindsAMintTheGameMissed(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.mintOnChain(an, pip.ID)
	h.clock.Advance(2 * time.Minute) // the voucher has not even expired

	result := h.sync(an)

	row := h.row(pip.ID)
	if row.ChainStatus != game.ChainMinted || row.ChainTokenID != fmt.Sprint(pip.ID) || row.MintTxHash != "" ||
		row.MintedAt == nil || !row.MintedAt.Equal(h.clock.Now()) || row.MintDeadline != nil || row.OwnerID != an {
		t.Fatalf("fish after the check = %+v", row)
	}
	if want := "On-chain check: Pip is now recorded as minted."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	if result.Outcome.FishID == nil || *result.Outcome.FishID != pip.ID {
		t.Fatalf("fish_id = %v, want %d", result.Outcome.FishID, pip.ID)
	}
	if h.stats(an).FishMinted != 1 || !h.unlocked(an, game.AchievementFirstMint) {
		t.Fatalf("minted = %d, first mint unlocked = %v", h.stats(an).FishMinted, h.unlocked(an, game.AchievementFirstMint))
	}
	if entries := h.journal(an, "mint"); len(entries) != 1 || !strings.Contains(entries[0], "Pip was minted") {
		t.Fatalf("mint entries = %v", entries)
	}

	// Asking again counts nothing twice.
	h.sync(an)
	if h.stats(an).FishMinted != 1 || len(h.journal(an, "mint")) != 1 {
		t.Fatal("a second check counted the mint again")
	}
}

func TestSyncMovesAFishBetweenKeepers(t *testing.T) {
	for _, order := range []string{"sender checks first", "receiver checks first"} {
		t.Run(order, func(t *testing.T) {
			h := newChainHarness(t)
			an := h.keeper(walletAn)
			binh := h.keeper(walletBinh)
			pip := h.fish(an, "Pip")
			h.mint(an, pip.ID)
			h.setFish(pip.ID, map[string]any{"bond": 80})
			h.contract.Transfer(uint64(pip.ID), walletBinh)
			// Nobody opens the game for a day and a half.
			h.clock.Advance(36 * time.Hour)

			first, second := an, binh
			if order == "receiver checks first" {
				first, second = binh, an
			}
			result := h.sync(first)

			row := h.row(pip.ID)
			var binhTank model.Tank
			if err := h.db.Where("player_id = ?", binh).First(&binhTank).Error; err != nil {
				t.Fatal(err)
			}
			if row.OwnerID != binh || row.AquariumID != binhTank.ID || row.Location != sim.LocationTank ||
				row.ChainStatus != game.ChainMinted || row.Bond != game.NewOwnerBond {
				t.Fatalf("fish after the check = owner %d, tank %d, location %s, status %s, bond %d",
					row.OwnerID, row.AquariumID, row.Location, row.ChainStatus, row.Bond)
			}
			if first == an {
				if want := "On-chain check: Pip left your tank."; result.Outcome.Message != want {
					t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
				}
				if result.Outcome.FishID != nil || snapshotHas(result.Snapshot, pip.ID) {
					t.Fatal("the sender's answer still shows the fish")
				}
			} else {
				if want := "On-chain check: Pip arrived in your tank."; result.Outcome.Message != want {
					t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
				}
				if result.Outcome.FishID == nil || *result.Outcome.FishID != pip.ID || !snapshotHas(result.Snapshot, pip.ID) {
					t.Fatal("the receiver's answer does not show the fish")
				}
			}

			// Both logbooks tell the story, whoever asked.
			left, arrived := h.journal(an, "transfer"), h.journal(binh, "transfer")
			if len(left) != 1 || !strings.Contains(left[0], "Pip left your tank") || !strings.Contains(left[0], "0x0000…0b0b") {
				t.Fatalf("sender's logbook = %v", left)
			}
			if len(arrived) != 1 || !strings.Contains(arrived[0], "Pip arrived in your tank") {
				t.Fatalf("receiver's logbook = %v", arrived)
			}

			// The fish does not live through hours it never spent in the new
			// tank: opening the receiver's game at the same moment changes nothing.
			if _, err := h.svc.Bootstrap(h.ctx, binh); err != nil {
				t.Fatal(err)
			}
			if after := h.row(pip.ID); after.Fullness != row.Fullness || after.Health != row.Health || after.Happiness != row.Happiness {
				t.Fatalf("the fish decayed on arrival: fullness %.2f→%.2f, health %.2f→%.2f",
					row.Fullness, after.Fullness, row.Health, after.Health)
			}

			// The other keeper's check finds nothing left to do.
			again := h.sync(second)
			if !strings.HasPrefix(again.Outcome.Message, "Nothing changed") {
				t.Fatalf("second check: %q", again.Outcome.Message)
			}
			if len(h.journal(an, "transfer")) != 1 || len(h.journal(binh, "transfer")) != 1 {
				t.Fatal("the second check wrote the transfer again")
			}
			if h.stats(an).FishMinted != 1 || h.stats(binh).FishMinted != 0 {
				t.Fatalf("minted: sender %d, receiver %d", h.stats(an).FishMinted, h.stats(binh).FishMinted)
			}
			if snapshot, err := h.svc.Bootstrap(h.ctx, an); err != nil || snapshotHas(*snapshot, pip.ID) {
				t.Fatalf("the sender still has the fish (%v)", err)
			}
		})
	}
}

func TestSyncCustody(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip, fern := h.fish(an, "Pip"), h.fish(an, "Fern")
	h.mint(an, pip.ID)
	h.mint(an, fern.ID)

	// Pip is sold on an NFT marketplace to a wallet that never played.
	h.contract.Transfer(uint64(pip.ID), walletNew)
	result := h.sync(an)
	if want := "On-chain check: Pip left your tank."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	custodian := h.custodian()
	if custodian == nil || !custodian.IsHouse || custodian.HasWallet() {
		t.Fatalf("custodian = %+v, want a system keeper nobody can sign in as", custodian)
	}
	held := h.row(pip.ID)
	if held.OwnerID != custodian.ID || held.ChainStatus != game.ChainMinted || held.Location != sim.LocationTank {
		t.Fatalf("fish in custody = owner %d, status %s, location %s", held.OwnerID, held.ChainStatus, held.Location)
	}
	if entries := h.journal(an, "transfer"); len(entries) != 1 || !strings.Contains(entries[0], "waits in Bao's Holding Tank") || !strings.Contains(entries[0], "0x0000…c0de") {
		t.Fatalf("sender's logbook = %v", entries)
	}

	// A second fish goes the same way, to the same custodian.
	h.contract.Transfer(uint64(fern.ID), walletNew)
	h.sync(an)
	if again := h.custodian(); again.ID != custodian.ID || h.row(fern.ID).OwnerID != custodian.ID {
		t.Fatal("the second fish did not join the first in custody")
	}

	// Custody is a waiting room: two days later the fish are exactly as they
	// were, whatever else happens in the game.
	h.clock.Advance(48 * time.Hour)
	if _, err := h.svc.Bootstrap(h.ctx, an); err != nil {
		t.Fatal(err)
	}
	h.sync(an)
	waiting := h.row(pip.ID)
	if waiting.Fullness != held.Fullness || waiting.Health != held.Health || waiting.Happiness != held.Happiness ||
		waiting.Disease != held.Disease || waiting.Stage != held.Stage || waiting.Growth != held.Growth || waiting.Level != held.Level {
		t.Fatalf("the fish changed in custody: %+v → %+v", held, waiting)
	}
	var custodyEntries int64
	h.db.Model(&model.JournalEntry{}).Where("player_id = ?", custodian.ID).Count(&custodyEntries)
	if custodyEntries != 0 {
		t.Fatalf("the custodian has %d logbook entries, want none", custodyEntries)
	}
	_, err := h.svc.Bootstrap(h.ctx, custodian.ID)
	h.wantCode(err, "UNAUTHORIZED")

	// The buyer joins the game: the check at sign-in brings both fish home.
	newcomer := h.keeper(walletNew)
	player, err := h.svc.repo.PlayerByID(h.ctx, newcomer)
	if err != nil {
		t.Fatal(err)
	}
	h.svc.syncAtSignIn(h.ctx, player)
	for _, id := range []uint{pip.ID, fern.ID} {
		if row := h.row(id); row.OwnerID != newcomer || row.Bond != game.NewOwnerBond || row.Location != sim.LocationTank {
			t.Fatalf("fish %d after the buyer signed in = owner %d, bond %d", id, row.OwnerID, row.Bond)
		}
	}
	if entries := h.journal(newcomer, "transfer"); len(entries) != 2 || !strings.Contains(entries[0], "arrived in your tank") {
		t.Fatalf("buyer's logbook = %v", entries)
	}
	h.db.Model(&model.JournalEntry{}).Where("player_id = ?", custodian.ID).Count(&custodyEntries)
	if custodyEntries != 0 || len(h.journal(an, "transfer")) != 2 {
		t.Fatal("leaving custody wrote to the wrong logbook")
	}
	if h.stats(newcomer).FishMinted != 0 {
		t.Fatal("receiving a fish is not minting one")
	}
}

func TestSyncLeavesAloneWhatDoesNotAddUp(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	binh := h.keeper(walletBinh)
	pip, fern := h.fish(an, "Pip"), h.fish(an, "Fern")
	binhPip := h.fish(binh, "Pip")

	// Tokens of a contract that was used with another database.
	h.contract.Mint(walletAn, 9999, big.NewInt(7))                                               // no such fish
	h.contract.Mint(walletAn, uint64(binhPip.ID), big.NewInt(7))                                 // Binh's fish, other genes
	h.contract.Mint(walletAn, 1<<40, big.NewInt(7))                                              // not a fish id at all
	h.contract.Mint(walletBinh, uint64(fern.ID), new(big.Int).Add(genesOf(fern), big.NewInt(1))) // An's minted fish, other genes
	// The database says minted; the contract has never heard of token Pip.
	minted := map[string]any{"chain_status": game.ChainMinted, "chain_token_id": fmt.Sprint(pip.ID),
		"contract_address": h.svc.contractHex(), "chain_id": int64(31337)}
	h.setFish(pip.ID, minted)
	minted["chain_token_id"] = fmt.Sprint(fern.ID)
	h.setFish(fern.ID, minted)
	before := []*model.Fish{h.row(pip.ID), h.row(fern.ID), h.row(binhPip.ID)}

	result := h.sync(an)

	if want := "Nothing was changed, but some fish and tokens could not be matched."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	for _, fragment := range []string{
		"Token #9999 is in your wallet, but this game has no fish with that id",
		fmt.Sprintf("Token #%d is in your wallet, but it carries other genes", binhPip.ID),
		"Token #1099511627776 in your wallet is not a fish of this game",
		fmt.Sprintf("Pip is recorded as minted, but token #%d does not exist on the contract", pip.ID),
		fmt.Sprintf("Token #%d on the contract carries other genes than Fern", fern.ID),
	} {
		if !anyContains(result.Outcome.Warnings, fragment) {
			t.Errorf("no warning with %q in %v", fragment, result.Outcome.Warnings)
		}
	}
	if len(result.Outcome.Warnings) != 5 {
		t.Errorf("%d warnings, want 5: %v", len(result.Outcome.Warnings), result.Outcome.Warnings)
	}
	for _, fish := range before {
		h.unchanged(fish)
	}
	if h.custodian() != nil || len(h.journal(an, "transfer"))+len(h.journal(binh, "transfer")) != 0 {
		t.Fatal("a check that could match nothing still moved or logged something")
	}

	// A fish minted on a contract this server no longer talks to cannot be
	// checked, and the chain is not asked about it.
	h.setFish(pip.ID, map[string]any{"contract_address": "0x00000000000000000000000000000000000000AA"})
	h.reads = nil
	result = h.sync(an)
	if !anyContains(result.Outcome.Warnings, "Pip was minted on another contract") {
		t.Fatalf("warnings = %v", result.Outcome.Warnings)
	}
	if h.count("OwnerOf") != 1 { // Fern only
		t.Fatalf("asked for %d owners, want 1", h.count("OwnerOf"))
	}
}

func TestSyncWhenTheTokenComesBackBetweenTwoReads(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	h.keeper(walletBinh)
	pip := h.fish(an, "Pip")
	h.mint(an, pip.ID)
	h.contract.Transfer(uint64(pip.ID), walletBinh)
	before := h.row(pip.ID)

	// The list said "not in the wallet"; by the time the owner is asked, the
	// token is back.
	h.onRead = func(method string) {
		if method == "OwnerOf" {
			h.contract.Transfer(uint64(pip.ID), walletAn)
		}
	}
	result := h.sync(an)
	h.unchanged(before)
	if !strings.HasPrefix(result.Outcome.Message, "Nothing changed") || len(h.journal(an, "transfer")) != 0 {
		t.Fatalf("message = %q", result.Outcome.Message)
	}
}

func TestSyncReleasesAPendingFishOnlyWellAfterItsDeadline(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.voucher(an, pip.ID) // deadline: 15 minutes from now; the wallet never sends it

	// Nine minutes past the deadline the chain's clock may still be behind.
	h.clock.Advance(15*time.Minute + 9*time.Minute)
	result := h.sync(an)
	if h.row(pip.ID).ChainStatus != game.ChainPending || h.count("OwnerOf") != 0 {
		t.Fatalf("status = %s after %d owner reads; the fish must stay pending and unasked", h.row(pip.ID).ChainStatus, h.count("OwnerOf"))
	}
	if !strings.HasPrefix(result.Outcome.Message, "Nothing changed") {
		t.Fatalf("message = %q", result.Outcome.Message)
	}
	_, err := h.svc.CreateListing(h.ctx, an, pip.ID, 100)
	h.wantCode(err, "FISH_ON_CHAIN")

	h.clock.Advance(2 * time.Minute)
	result = h.sync(an)
	row := h.row(pip.ID)
	if row.ChainStatus != game.ChainOffchain || row.ChainTokenID != "" || row.ContractAddress != "" || row.ChainID != 0 ||
		row.MintTxHash != "" || row.MintedAt != nil || row.MintDeadline != nil {
		t.Fatalf("released fish = %+v", row)
	}
	if want := "On-chain check: Pip is off-chain again."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	if result.Outcome.FishID == nil || *result.Outcome.FishID != pip.ID {
		t.Fatalf("fish_id = %v", result.Outcome.FishID)
	}
	if entries := h.journal(an, "mint"); len(entries) != 1 || !strings.Contains(entries[0], "off-chain fish again") {
		t.Fatalf("mint entries = %v", entries)
	}
	if h.stats(an).FishMinted != 0 {
		t.Fatal("a released fish was counted as minted")
	}
	// It is an ordinary fish again: it can be sold for pearls, or minted later.
	if _, err := h.svc.CreateListing(h.ctx, an, pip.ID, 100); err != nil {
		t.Fatalf("list the released fish: %v", err)
	}
}

func TestSyncDoesNotReleaseAFishThatGotANewVoucher(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.voucher(an, pip.ID)
	h.clock.Advance(40 * time.Minute)

	// While the chain is being read, the keeper asks for a new voucher in
	// another tab. Releasing the fish now would leave a live voucher for an
	// "off-chain" fish.
	asked := false
	h.onRead = func(method string) {
		if method == "OwnerOf" && !asked {
			asked = true
			h.voucher(an, pip.ID)
		}
	}
	result := h.sync(an)
	row := h.row(pip.ID)
	if !asked || row.ChainStatus != game.ChainPending || row.MintDeadline == nil || !row.MintDeadline.Equal(h.clock.Now().Add(15*time.Minute)) {
		t.Fatalf("fish = %s, deadline %v", row.ChainStatus, row.MintDeadline)
	}
	if !strings.HasPrefix(result.Outcome.Message, "Nothing changed") || len(h.journal(an, "mint")) != 0 {
		t.Fatalf("message = %q", result.Outcome.Message)
	}
}

// Minted with the voucher and sent on before the game heard of either.
func TestSyncAPendingFishWhoseTokenIsAlreadyElsewhere(t *testing.T) {
	for _, order := range []string{"minter checks first", "receiver checks first"} {
		t.Run(order, func(t *testing.T) {
			h := newChainHarness(t)
			an := h.keeper(walletAn)
			binh := h.keeper(walletBinh)
			pip := h.fish(an, "Pip")
			h.mintOnChain(an, pip.ID)
			h.contract.Transfer(uint64(pip.ID), walletBinh)

			if order == "minter checks first" {
				// Before the deadline has safely passed the minter's check
				// leaves the pending fish alone.
				h.sync(an)
				if row := h.row(pip.ID); row.OwnerID != an || row.ChainStatus != game.ChainPending {
					t.Fatalf("too early: owner %d, status %s", row.OwnerID, row.ChainStatus)
				}
				h.clock.Advance(30 * time.Minute)
				h.sync(an)
			} else {
				// The receiver holds the token: no deadline to wait for.
				h.sync(binh)
			}

			row := h.row(pip.ID)
			if row.OwnerID != binh || row.ChainStatus != game.ChainMinted || row.MintDeadline != nil || row.MintedAt == nil {
				t.Fatalf("fish = owner %d, status %s, deadline %v", row.OwnerID, row.ChainStatus, row.MintDeadline)
			}
			// The mint is the minter's, in the statistics and in the logbook.
			if h.stats(an).FishMinted != 1 || h.stats(binh).FishMinted != 0 {
				t.Fatalf("minted: minter %d, receiver %d", h.stats(an).FishMinted, h.stats(binh).FishMinted)
			}
			if mints := h.journal(an, "mint"); len(mints) != 1 || !strings.Contains(mints[0], "Pip was minted") {
				t.Fatalf("minter's mint entries = %v", mints)
			}
			if len(h.journal(an, "transfer")) != 1 || len(h.journal(binh, "transfer")) != 1 || len(h.journal(binh, "mint")) != 0 {
				t.Fatalf("transfer entries: minter %v, receiver %v", h.journal(an, "transfer"), h.journal(binh, "transfer"))
			}
			// The minter's next visit unlocks the achievement either way.
			h.sync(an)
			if !h.unlocked(an, game.AchievementFirstMint) || h.unlocked(binh, game.AchievementFirstMint) {
				t.Fatal("the first mint belongs to the minter, not to the receiver")
			}
			if h.stats(an).FishMinted != 1 {
				t.Fatal("the mint was counted twice")
			}
		})
	}
}

// The contract already has a token with the fish's id from another database
// (locally: `npm run mint:local` minted token #1). The fish is not that
// token, so it is neither minted nor moved; but it can never be minted on
// this contract either, so once its vouchers are out of date it is released
// rather than left pending for good.
func TestSyncReleasesAPendingFishWhoseTokenIdIsTaken(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.voucher(an, pip.ID)
	h.contract.Mint(walletNew, uint64(pip.ID), big.NewInt(12345))

	// While a voucher may still be used, nothing is touched.
	before := h.row(pip.ID)
	h.sync(an)
	h.unchanged(before)

	h.clock.Advance(time.Hour)
	result := h.sync(an)
	row := h.row(pip.ID)
	if row.OwnerID != before.OwnerID || row.ChainStatus != game.ChainOffchain || row.ChainTokenID != "" || row.MintDeadline != nil {
		t.Fatalf("fish after the check = %+v, want it off-chain and still An's", row)
	}
	if !anyContains(result.Outcome.Warnings, "already exists on the contract with other genes") {
		t.Fatalf("warnings = %v", result.Outcome.Warnings)
	}
	if want := "On-chain check: Pip is off-chain again."; result.Outcome.Message != want {
		t.Fatalf("message = %q, want %q", result.Outcome.Message, want)
	}
	if h.custodian() != nil || h.stats(an).FishMinted != 0 {
		t.Fatal("a foreign token moved or counted the fish")
	}
	if _, err := h.svc.CreateListing(h.ctx, an, pip.ID, 100); err != nil {
		t.Fatalf("list the released fish: %v", err)
	}
}

func TestSyncCancelsTheListingOfAFishThatChangedHands(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	binh := h.keeper(walletBinh)
	pip := h.fish(an, "Pip")

	// The database lost track (off-chain, and listed for pearls); on the
	// chain the fish was minted and now belongs to Binh.
	h.mintOnChain(an, pip.ID)
	h.setFish(pip.ID, map[string]any{"chain_status": game.ChainOffchain, "chain_token_id": "", "contract_address": "", "chain_id": 0, "mint_deadline": nil})
	if _, err := h.svc.CreateListing(h.ctx, an, pip.ID, 80); err != nil {
		t.Fatal(err)
	}
	listingID := *h.row(pip.ID).ListingID
	h.contract.Transfer(uint64(pip.ID), walletBinh)

	h.sync(binh)

	row := h.row(pip.ID)
	if row.OwnerID != binh || row.ListingID != nil || row.Location != sim.LocationTank || row.ChainStatus != game.ChainMinted {
		t.Fatalf("fish = owner %d, listing %v, location %s, status %s", row.OwnerID, row.ListingID, row.Location, row.ChainStatus)
	}
	var listing model.Listing
	if err := h.db.First(&listing, listingID).Error; err != nil || listing.Status != model.ListingCancelled || listing.ClosedAt == nil {
		t.Fatalf("listing = %+v, %v; want cancelled", listing, err)
	}
	// Nobody can buy what is no longer for sale.
	guest := h.guest()
	_, err := h.svc.BuyListing(h.ctx, guest, listingID)
	if err == nil {
		t.Fatal("a cancelled listing was bought")
	}
}

func TestSyncWarnsWhenTheTankOverflows(t *testing.T) {
	h := newChainHarness(t)
	binh := h.keeper(walletBinh)
	// Four keepers mint their two fish each straight to Binh's wallet, whose
	// starter tank is built for eight.
	for i := 1; i <= 4; i++ {
		sender := h.keeper(common.BigToAddress(big.NewInt(int64(0xd000 + i))))
		for _, name := range []string{"Pip", "Fern"} {
			fish := h.fish(sender, name)
			h.contract.Mint(walletBinh, uint64(fish.ID), genesOf(fish))
		}
	}

	result := h.sync(binh)

	var count int64
	h.db.Model(&model.Fish{}).Where("owner_id = ? AND location = ?", binh, sim.LocationTank).Count(&count)
	if count != 10 {
		t.Fatalf("Binh's tank holds %d fish, want all 10: the chain decides who owns a fish", count)
	}
	if !anyContains(result.Outcome.Warnings, "now holds 10 fish and is built for 8") {
		t.Fatalf("warnings = %v", result.Outcome.Warnings)
	}
	if !strings.Contains(result.Outcome.Message, "arrived in your tank") || result.Outcome.FishID != nil {
		t.Fatalf("outcome = %+v", result.Outcome)
	}
}

func TestSyncAtSignInNeverFailsOrHangs(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	h.mintOnChain(an, pip.ID)
	player, err := h.svc.repo.PlayerByID(h.ctx, an)
	if err != nil {
		t.Fatal(err)
	}

	// A node that never answers costs the sign-in its small budget, no more.
	h.svc.signInBudget = 150 * time.Millisecond
	h.contract.BeforeRead = func(ctx context.Context, _ string) { <-ctx.Done() }
	started := time.Now()
	h.svc.syncAtSignIn(h.ctx, player)
	if waited := time.Since(started); waited > 3*time.Second {
		t.Fatalf("sign-in waited %s for the chain", waited)
	}
	if h.row(pip.ID).ChainStatus != game.ChainPending {
		t.Fatal("a check that timed out changed the fish")
	}

	// A node that is down costs nothing.
	h.contract.BeforeRead = nil
	h.contract.Fail = errors.New("connection refused")
	h.svc.syncAtSignIn(h.ctx, player)
	h.contract.Fail = nil

	// Guests and servers without minting are not checked at all.
	guest, err := h.svc.repo.PlayerByID(h.ctx, h.guest())
	if err != nil {
		t.Fatal(err)
	}
	before := h.contract.Calls["TokensOf"]
	h.svc.syncAtSignIn(h.ctx, guest)
	h.svc.syncAtSignIn(h.ctx, nil)
	if h.contract.Calls["TokensOf"] != before {
		t.Fatal("a guest's sign-in read the chain")
	}

	// And when the node answers, the keeper finds the fish up to date.
	h.svc.syncAtSignIn(h.ctx, player)
	if h.row(pip.ID).ChainStatus != game.ChainMinted {
		t.Fatal("the sign-in check did not record the mint")
	}
}

func TestTokenMetadata(t *testing.T) {
	h := newChainHarness(t, func(s *chainSetup) { s.origins = []string{"*", "https://fish.example", "http://localhost:4000"} })
	an := h.keeper(walletAn)
	pip, fern := h.fish(an, "Pip"), h.fish(an, "Fern")
	token := fmt.Sprint(pip.ID)

	// An off-chain fish is not an NFT, and neither is anything that is not a
	// plain decimal token id.
	for _, id := range []string{token, fmt.Sprint(fern.ID), "9999", "0", "0" + token, token + ".0", "-" + token, " " + token, token + " ",
		"1e3", "0x1", "", "abc", "99999999999", "4294967296", "18446744073709551617"} {
		_, err := h.svc.TokenMetadata(h.ctx, id)
		if codeOf(err) != "NOT_FOUND" {
			t.Errorf("metadata of %q: %v, want NOT_FOUND", id, err)
		}
		_, err = h.svc.TokenImage(h.ctx, id)
		if codeOf(err) != "NOT_FOUND" {
			t.Errorf("image of %q: %v, want NOT_FOUND", id, err)
		}
	}

	// A pending fish already has metadata: a wallet asks for it the moment
	// the mint lands, before the game has confirmed anything.
	h.voucher(an, pip.ID)
	metadata, err := h.svc.TokenMetadata(h.ctx, token)
	if err != nil {
		t.Fatalf("metadata of a pending fish: %v", err)
	}
	if metadata.Name != "Pip #"+token {
		t.Errorf("name = %q", metadata.Name)
	}
	if want := "https://api.fish.example/api/v1/metadata/fish/" + token + "/image.svg"; metadata.Image != want {
		t.Errorf("image = %q, want %q", metadata.Image, want)
	}
	// The link back to the game is the first real origin, never "*".
	if !strings.HasPrefix(metadata.ExternalURL, "https://fish.example") {
		t.Errorf("external_url = %q, want the first frontend origin", metadata.ExternalURL)
	}
	if len(metadata.Attributes) == 0 || metadata.Description == "" {
		t.Errorf("metadata = %+v", metadata)
	}
	image, err := h.svc.TokenImage(h.ctx, token)
	if err != nil || !strings.HasPrefix(string(image), "<svg") || !strings.Contains(string(image), "</svg>") {
		t.Fatalf("image = %.60q, %v", image, err)
	}
	if strings.Contains(strings.ToLower(string(image)), "<script") {
		t.Fatal("the image contains a script")
	}

	// Minted, renamed, and served without running anybody's simulation.
	h.send(h.voucher(an, pip.ID))
	h.sync(an)
	if _, err := h.svc.RenameFish(h.ctx, an, pip.ID, "Captain Pip"); err != nil {
		t.Fatal(err)
	}
	h.clock.Advance(72 * time.Hour)
	before := h.row(pip.ID)
	metadata, err = h.svc.TokenMetadata(h.ctx, token)
	if err != nil || metadata.Name != "Captain Pip #"+token {
		t.Fatalf("metadata of the minted fish = %+v, %v", metadata, err)
	}
	if after := h.row(pip.ID); after.Fullness != before.Fullness || !after.UpdatedAt.Equal(before.UpdatedAt) {
		t.Fatal("reading the metadata changed the fish")
	}

	// Tokens outlive the server's settings: metadata is served with minting off.
	t.Run("with minting off", func(t *testing.T) {
		off := newChainHarness(t, func(s *chainSetup) { s.disabled = true })
		keeper := off.keeper(walletAn)
		offPip := off.fish(keeper, "Pip")
		off.setFish(offPip.ID, map[string]any{"chain_status": game.ChainMinted, "chain_token_id": fmt.Sprint(offPip.ID)})
		if _, err := off.svc.TokenMetadata(off.ctx, fmt.Sprint(offPip.ID)); err != nil {
			t.Fatalf("metadata with minting off: %v", err)
		}
	})
}
