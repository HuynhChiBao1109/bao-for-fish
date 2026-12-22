package service

import (
	"context"
	"errors"
	"math/big"
	"strconv"
	"strings"
	"testing"
	"time"

	"server/config"
	"server/internal/chain"
	"server/internal/chain/chaintest"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"

	"github.com/ethereum/go-ethereum/common"
)

func TestMintingNeedsASignerAndAReaderThatFitTogether(t *testing.T) {
	enabled := newChainHarness(t)
	if !enabled.svc.ChainEnabled() || !enabled.svc.ChainConfig().Enabled {
		t.Fatal("minting must be on with a signer and a reader")
	}
	if got := enabled.svc.ChainConfig().ContractAddress; got != chaintest.ContractAddress {
		t.Fatalf("contract address = %s, want the checksummed %s", got, chaintest.ContractAddress)
	}

	// The three variables are set, but nothing usable was built from them.
	disabled := newChainHarness(t, func(s *chainSetup) { s.disabled = true })
	if disabled.svc.ChainEnabled() || disabled.svc.ChainConfig().Enabled {
		t.Fatal("minting must be off without a signer and a reader")
	}
	keeper := disabled.keeper(walletAn)
	pip := disabled.fish(keeper, "Pip")
	_, err := disabled.svc.MintVoucher(disabled.ctx, keeper, pip.ID)
	disabled.wantCode(err, "CHAIN_DISABLED")
	_, err = disabled.svc.ConfirmMint(disabled.ctx, keeper, pip.ID, "0x"+strings.Repeat("ab", 32))
	disabled.wantCode(err, "CHAIN_DISABLED")
	_, err = disabled.svc.SyncChain(disabled.ctx, keeper)
	disabled.wantCode(err, "CHAIN_DISABLED")

	// A signer for one contract and a reader of another would sign vouchers
	// that the contract being read never sees used.
	signer, err := chain.NewSigner(chaintest.MinterKey, big.NewInt(chaintest.ChainID), "0x00000000000000000000000000000000000000aa")
	if err != nil {
		t.Fatal(err)
	}
	settings := Settings{Chain: config.ChainSetting{ChainID: chaintest.ChainID}}
	mismatched := New(repository.New(enabled.db), nil, settings, Options{Signer: signer, Chain: chaintest.New()})
	if mismatched.ChainEnabled() {
		t.Fatal("a signer and a reader for different contracts must leave minting off")
	}
	wrongChain := New(repository.New(enabled.db), nil, Settings{Chain: config.ChainSetting{ChainID: 80002}},
		Options{Signer: enabled.svc.signer, Chain: chaintest.New()})
	if wrongChain.ChainEnabled() {
		t.Fatal("a signer for another chain than CHAIN_ID must leave minting off")
	}
}

func TestCheckChainSetup(t *testing.T) {
	h := newChainHarness(t)
	check := func() ([]string, error) {
		ctx, cancel := context.WithTimeout(h.ctx, time.Second)
		defer cancel()
		return h.svc.CheckChainSetup(ctx)
	}

	if problems, err := check(); err != nil || len(problems) != 0 {
		t.Fatalf("a correct setup reported %v, %v", problems, err)
	}

	h.contract.RevokeMinter(common.HexToAddress(chaintest.MinterAddress))
	problems, err := check()
	if err != nil || len(problems) != 1 || !strings.Contains(problems[0], "MINTER_ROLE") ||
		!strings.Contains(problems[0], strings.ToLower(chaintest.MinterAddress)) {
		t.Fatalf("a minter without the role reported %v, %v", problems, err)
	}

	h.contract.SetChainID(80002)
	problems, err = check()
	if err != nil || len(problems) != 1 || !strings.Contains(problems[0], "80002") || !strings.Contains(problems[0], "31337") {
		t.Fatalf("a node on another chain reported %v, %v", problems, err)
	}

	h.contract.Fail = errors.New("connection refused")
	unreachable, err := check()
	if err == nil || len(unreachable) != 0 {
		t.Fatalf("an unreachable node reported %v, %v; want an error", unreachable, err)
	}
	for _, text := range append(problems, err.Error()) {
		if strings.Contains(text, strings.TrimPrefix(chaintest.MinterKey, "0x")) {
			t.Fatal("the minter key must never appear in a diagnostic")
		}
	}
}

func TestMintVoucher(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")

	result := h.voucher(an, pip.ID)

	deadline := chainStart.Add(15 * time.Minute)
	want := dto.MintVoucher{
		To:       "0x00000000000000000000000000000000000a11ce",
		TokenID:  strconv.FormatUint(uint64(pip.ID), 10),
		Genes:    genesOf(pip).String(),
		Deadline: strconv.FormatInt(deadline.Unix(), 10),
	}
	if result.Voucher != want {
		t.Fatalf("voucher = %+v, want %+v", result.Voucher, want)
	}
	if result.ContractAddress != chaintest.ContractAddress || result.ChainID != chaintest.ChainID {
		t.Fatalf("voucher is for %s on chain %d", result.ContractAddress, result.ChainID)
	}
	if len(result.Signature) != 132 || !strings.HasPrefix(result.Signature, "0x") {
		t.Fatalf("signature = %q, want 0x and 130 hex characters", result.Signature)
	}

	row := h.row(pip.ID)
	if row.ChainStatus != game.ChainPending || row.ChainTokenID != want.TokenID || row.ContractAddress != chaintest.ContractAddress ||
		row.ChainID != chaintest.ChainID || row.MintDeadline == nil || !row.MintDeadline.Equal(deadline) || row.MintTxHash != "" || row.MintedAt != nil {
		t.Fatalf("fish after the voucher = %+v", row)
	}
	// A pending fish shows its deadline; it cannot be sold for pearls.
	snapshot, err := h.svc.Bootstrap(h.ctx, an)
	if err != nil {
		t.Fatal(err)
	}
	for _, fish := range snapshot.Fish {
		if fish.ID == pip.ID && (fish.Chain.Status != "pending" || fish.Chain.MintDeadline == nil || *fish.Chain.MintDeadline != dto.Stamp(deadline)) {
			t.Fatalf("pending fish in the snapshot = %+v", fish.Chain)
		}
		if fish.ID != pip.ID && fish.Chain.MintDeadline != nil {
			t.Fatalf("an off-chain fish has a mint deadline: %+v", fish.Chain)
		}
	}
	_, err = h.svc.CreateListing(h.ctx, an, pip.ID, 100)
	h.wantCode(err, "FISH_ON_CHAIN")

	// Asking again signs a fresh voucher with a later deadline. Both are
	// valid; the stored deadline is the later one.
	h.clock.Advance(5 * time.Minute)
	again := h.voucher(an, pip.ID)
	later := deadline.Add(5 * time.Minute)
	if again.Voucher.Deadline != strconv.FormatInt(later.Unix(), 10) || again.Signature == result.Signature {
		t.Fatalf("second voucher = %+v", again)
	}
	if row := h.row(pip.ID); !row.MintDeadline.Equal(later) || row.ChainStatus != game.ChainPending {
		t.Fatalf("deadline after the second voucher = %v, want %v", row.MintDeadline, later)
	}

	// The contract takes the first voucher: the server's signature is good.
	if _, accepted := h.send(result); !accepted {
		t.Fatal("the contract refused a voucher signed by the server")
	}
	// A voucher mints once. The second one is refused because the token exists.
	if _, accepted := h.send(again); accepted {
		t.Fatal("a second voucher for the same fish minted again")
	}
	if len(h.reads) != 0 {
		t.Fatalf("issuing vouchers read the chain: %v", h.reads)
	}
}

func TestMintVoucherDeadlineNeverMovesBack(t *testing.T) {
	h := newChainHarness(t, func(s *chainSetup) { s.ttl = 2 * time.Minute })
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")

	// An earlier voucher, issued when vouchers lived longer, is still out there.
	far := chainStart.Add(40 * time.Minute)
	h.setFish(pip.ID, map[string]any{"chain_status": game.ChainPending, "mint_deadline": far})
	result := h.voucher(an, pip.ID)
	if result.Voucher.Deadline != strconv.FormatInt(chainStart.Add(2*time.Minute).Unix(), 10) {
		t.Fatalf("voucher deadline = %s, want now + 2 minutes", result.Voucher.Deadline)
	}
	if row := h.row(pip.ID); !row.MintDeadline.Equal(far) {
		t.Fatalf("stored deadline = %v, want it to stay at %v", row.MintDeadline, far)
	}
}

func TestMintVoucherRefusals(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	binh := h.keeper(walletBinh)
	guest := h.guest()
	pip := h.fish(an, "Pip")
	fern := h.fish(an, "Fern")

	_, err := h.svc.MintVoucher(h.ctx, guest, h.fish(guest, "Pip").ID)
	h.wantCode(err, "WALLET_REQUIRED")

	_, err = h.svc.MintVoucher(h.ctx, binh, pip.ID)
	h.wantCode(err, "NOT_FOUND")
	_, err = h.svc.MintVoucher(h.ctx, an, 9999)
	h.wantCode(err, "NOT_FOUND")

	if _, err := h.svc.CreateListing(h.ctx, an, fern.ID, 50); err != nil {
		t.Fatal(err)
	}
	_, err = h.svc.MintVoucher(h.ctx, an, fern.ID)
	h.wantCode(err, "FISH_BUSY")

	h.mint(an, pip.ID)
	_, err = h.svc.MintVoucher(h.ctx, an, pip.ID)
	h.wantCode(err, "ALREADY_MINTED")

	// A refusal changes nothing.
	if row := h.row(fern.ID); row.ChainStatus != game.ChainOffchain || row.MintDeadline != nil {
		t.Fatalf("a refused voucher changed the fish: %+v", row)
	}
}

func TestExpiredVoucherIsRefusedByTheContract(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")

	result := h.voucher(an, pip.ID)
	h.clock.Advance(15*time.Minute + time.Second)
	hash, accepted := h.send(result)
	if accepted {
		t.Fatal("the contract took a voucher after its deadline")
	}
	// The reverted transaction is in a block: waiting will not help.
	_, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, hash.Hex())
	h.wantCode(err, "TX_FAILED")
	if row := h.row(pip.ID); row.ChainStatus != game.ChainPending {
		t.Fatalf("status after a reverted mint = %s, want pending", row.ChainStatus)
	}
}

func TestConfirmMint(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	hash := h.mintOnChain(an, pip.ID)
	h.clock.Advance(time.Minute)

	result, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, strings.ToUpper(hash.Hex()[2:10])+hash.Hex()[10:])
	h.wantCode(err, "VALIDATION_ERROR") // no 0x prefix
	result, err = h.svc.ConfirmMint(h.ctx, an, pip.ID, "  "+hash.Hex()+" ")
	if err != nil {
		t.Fatalf("confirm: %v", err)
	}

	row := h.row(pip.ID)
	if row.ChainStatus != game.ChainMinted || row.ChainTokenID != strconv.FormatUint(uint64(pip.ID), 10) ||
		row.ContractAddress != chaintest.ContractAddress || row.ChainID != chaintest.ChainID ||
		row.MintTxHash != hash.Hex() || row.MintedAt == nil || !row.MintedAt.Equal(h.clock.Now()) || row.MintDeadline != nil {
		t.Fatalf("fish after the confirmation = %+v", row)
	}
	outcome := result.Outcome
	if !strings.Contains(outcome.Message, "Pip is now an NFT") || outcome.FishID == nil || *outcome.FishID != pip.ID {
		t.Fatalf("outcome = %+v", outcome)
	}
	if len(outcome.UnlockedAchievements) != 1 || outcome.UnlockedAchievements[0] != "On the Record" || outcome.PearlsDelta != 25 {
		t.Fatalf("the first mint must pay the achievement: %+v", outcome)
	}
	for _, fish := range result.Snapshot.Fish {
		if fish.ID == pip.ID && (fish.Chain.Status != "minted" || fish.Chain.MintTxHash != hash.Hex() || fish.Chain.MintDeadline != nil) {
			t.Fatalf("minted fish in the snapshot = %+v", fish.Chain)
		}
	}
	if h.stats(an).FishMinted != 1 {
		t.Fatalf("fish minted = %d, want 1", h.stats(an).FishMinted)
	}
	if entries := h.journal(an, "mint"); len(entries) != 1 || entries[0] != "Pip was minted as an NFT." {
		t.Fatalf("mint entries = %v", entries)
	}
	if got := strings.Join(h.reads, ","); got != "Receipt,OwnerOf" {
		t.Fatalf("chain reads = %s, want one receipt and one ownerOf", got)
	}

	// Reporting it again is harmless: nothing is read, nothing is counted
	// twice and the stored hash stays, whatever hash is sent this time.
	h.reads = nil
	again, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, h.contract.OtherTransaction().Hex())
	if err != nil {
		t.Fatalf("second confirm: %v", err)
	}
	if !strings.Contains(again.Outcome.Message, "already an NFT") || len(again.Outcome.UnlockedAchievements) != 0 {
		t.Fatalf("second outcome = %+v", again.Outcome)
	}
	if row := h.row(pip.ID); row.MintTxHash != hash.Hex() || h.stats(an).FishMinted != 1 || len(h.journal(an, "mint")) != 1 || len(h.reads) != 0 {
		t.Fatalf("a repeated confirmation changed something: hash %s, minted %d, reads %v", row.MintTxHash, h.stats(an).FishMinted, h.reads)
	}

	// A minted fish cannot be sold for pearls.
	_, err = h.svc.CreateListing(h.ctx, an, pip.ID, 100)
	h.wantCode(err, "FISH_ON_CHAIN")
}

func TestConfirmMintRefusals(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	binh := h.keeper(walletBinh)
	guest := h.guest()
	pip, fern := h.fish(an, "Pip"), h.fish(an, "Fern")
	binhPip := h.fish(binh, "Pip")

	fernMint := h.mintOnChain(an, fern.ID)
	h.voucher(an, pip.ID)
	pending := func() {
		t.Helper()
		if row := h.row(pip.ID); row.ChainStatus != game.ChainPending || row.MintTxHash != "" || row.MintedAt != nil {
			t.Fatalf("a refused confirmation changed the fish: %+v", row)
		}
	}

	_, err := h.svc.ConfirmMint(h.ctx, guest, h.fish(guest, "Pip").ID, fernMint.Hex())
	h.wantCode(err, "WALLET_REQUIRED")
	_, err = h.svc.ConfirmMint(h.ctx, binh, pip.ID, fernMint.Hex())
	h.wantCode(err, "NOT_FOUND")
	_, err = h.svc.ConfirmMint(h.ctx, an, 9999, fernMint.Hex())
	h.wantCode(err, "NOT_FOUND")
	for _, bad := range []string{"", "0x12", "not-a-hash", "0x" + strings.Repeat("zz", 32)} {
		_, err = h.svc.ConfirmMint(h.ctx, an, pip.ID, bad)
		h.wantCode(err, "VALIDATION_ERROR")
	}
	if len(h.reads) != 0 {
		t.Fatalf("refusals that need no chain read it anyway: %v", h.reads)
	}

	cases := []struct {
		name string
		hash common.Hash
		code string
	}{
		{"not in a block yet", h.contract.PendingTransaction(), "TX_NOT_CONFIRMED"},
		{"reverted", h.contract.Revert(), "TX_FAILED"},
		{"a successful transaction that minted nothing", h.contract.OtherTransaction(), "MINT_MISMATCH"},
		{"the mint of another fish", fernMint, "MINT_MISMATCH"},
		{"FishMinted emitted by another contract", h.contract.ForgedMint(walletAn, uint64(pip.ID), genesOf(pip)), "MINT_MISMATCH"},
	}
	for _, c := range cases {
		_, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, c.hash.Hex())
		if got := codeOf(err); got != c.code {
			t.Fatalf("%s: %s (%v), want %s", c.name, got, err, c.code)
		}
		pending()
	}

	// Minted for this id, but to another wallet.
	toBinh := h.contract.Mint(walletBinh, uint64(binhPip.ID), genesOf(binhPip))
	h.setFish(binhPip.ID, map[string]any{"owner_id": an}) // the database gives it to An
	_, err = h.svc.ConfirmMint(h.ctx, an, binhPip.ID, toBinh.Hex())
	h.wantCode(err, "MINT_MISMATCH")
	h.setFish(binhPip.ID, map[string]any{"owner_id": binh})
}

func TestConfirmMintAgainstAChainThatDisagrees(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip, fern := h.fish(an, "Pip"), h.fish(an, "Fern")

	// The node that answers ownerOf is a block behind the one that had the
	// receipt: the client is told to ask again, and then it works.
	hash := h.mintOnChain(an, pip.ID)
	h.contract.Stale[uint64(pip.ID)] = true
	_, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, hash.Hex())
	h.wantCode(err, "TX_NOT_CONFIRMED")
	delete(h.contract.Stale, uint64(pip.ID))

	// The node is down: nothing changes, and the answer says so.
	h.contract.Fail = errors.New("dial tcp: connection refused")
	_, err = h.svc.ConfirmMint(h.ctx, an, pip.ID, hash.Hex())
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	if row := h.row(pip.ID); row.ChainStatus != game.ChainPending {
		t.Fatalf("status with the node down = %s", row.ChainStatus)
	}
	h.contract.Fail = nil

	// Minted, then sent to another wallet before the game was told: the
	// transaction is real, but the fish is no longer this keeper's to claim.
	h.contract.Transfer(uint64(pip.ID), walletBinh)
	_, err = h.svc.ConfirmMint(h.ctx, an, pip.ID, hash.Hex())
	h.wantCode(err, "MINT_MISMATCH")
	if !strings.Contains(err.Error(), "Check on-chain ownership") {
		t.Fatalf("the message must point at the ownership check: %v", err)
	}

	// A token with this fish's id and other genes was minted for a fish of
	// another database. It is not this fish, whoever owns it.
	foreign := h.contract.Mint(walletAn, uint64(fern.ID), big.NewInt(12345))
	_, err = h.svc.ConfirmMint(h.ctx, an, fern.ID, foreign.Hex())
	h.wantCode(err, "MINT_MISMATCH")
	if row := h.row(fern.ID); row.ChainStatus != game.ChainOffchain {
		t.Fatalf("a foreign token marked the fish %s", row.ChainStatus)
	}
}

func TestConfirmMintWaitsBrieflyForTheReceipt(t *testing.T) {
	h := newChainHarness(t)
	h.svc.receiptWait = 1200 * time.Millisecond
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	result := h.voucher(an, pip.ID)

	// The wallet has broadcast the transaction; it is mined while the server
	// is asking for the second time.
	pendingHash := h.contract.PendingTransaction()
	var mined common.Hash
	h.onRead = func(method string) {
		if method == "Receipt" && h.count("Receipt") == 2 {
			mined, _ = h.send(result)
		}
	}
	started := time.Now()
	_, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, pendingHash.Hex())
	h.wantCode(err, "TX_NOT_CONFIRMED") // that hash was never mined
	if waited := time.Since(started); waited < 900*time.Millisecond || waited > 5*time.Second {
		t.Fatalf("waited %s for a receipt, want about a second", waited)
	}
	if h.count("Receipt") < 3 {
		t.Fatalf("asked for the receipt %d times, want several", h.count("Receipt"))
	}

	// With the right hash the answer is immediate.
	h.onRead = nil
	if _, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, mined.Hex()); err != nil {
		t.Fatalf("confirm the mined transaction: %v", err)
	}
}

func TestConfirmMintTheChainWins(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")

	// The database says off-chain (the pending mark was cleaned up), and the
	// fish is even listed for pearls; the chain says it was minted to An.
	// The chain decides, and an NFT is not sold for pearls.
	hash := h.mintOnChain(an, pip.ID)
	h.setFish(pip.ID, map[string]any{"chain_status": game.ChainOffchain, "chain_token_id": "", "contract_address": "", "chain_id": 0, "mint_deadline": nil})
	listed, err := h.svc.CreateListing(h.ctx, an, pip.ID, 80)
	if err != nil {
		t.Fatal(err)
	}
	var listingID uint
	for _, fish := range listed.Snapshot.Fish {
		if fish.ID == pip.ID && fish.ListingID != nil {
			listingID = *fish.ListingID
		}
	}

	result, err := h.svc.ConfirmMint(h.ctx, an, pip.ID, hash.Hex())
	if err != nil {
		t.Fatalf("confirm: %v", err)
	}
	row := h.row(pip.ID)
	if row.ChainStatus != game.ChainMinted || row.Location != sim.LocationTank || row.ListingID != nil {
		t.Fatalf("fish = status %s, location %s, listing %v", row.ChainStatus, row.Location, row.ListingID)
	}
	var listing model.Listing
	if err := h.db.First(&listing, listingID).Error; err != nil || listing.Status != model.ListingCancelled || listing.ClosedAt == nil {
		t.Fatalf("listing = %+v, %v; want cancelled", listing, err)
	}
	if !anyContains(result.Outcome.Warnings, "listing was cancelled") {
		t.Fatalf("warnings = %v", result.Outcome.Warnings)
	}
}

func TestConfirmMintGivesUpWhenTheNodeHangs(t *testing.T) {
	h := newChainHarness(t)
	an := h.keeper(walletAn)
	pip := h.fish(an, "Pip")
	hash := h.mintOnChain(an, pip.ID)

	// The caller's own deadline is shorter than the budget here; either one
	// ends the wait with CHAIN_UNAVAILABLE.
	ctx, cancel := context.WithTimeout(h.ctx, 200*time.Millisecond)
	defer cancel()
	h.contract.BeforeRead = func(ctx context.Context, _ string) { <-ctx.Done() }
	started := time.Now()
	_, err := h.svc.ConfirmMint(ctx, an, pip.ID, hash.Hex())
	h.wantCode(err, "CHAIN_UNAVAILABLE")
	if time.Since(started) > 5*time.Second {
		t.Fatalf("gave up after %s", time.Since(started))
	}
	if row := h.row(pip.ID); row.ChainStatus != game.ChainPending {
		t.Fatalf("status after a hung node = %s", row.ChainStatus)
	}
}
