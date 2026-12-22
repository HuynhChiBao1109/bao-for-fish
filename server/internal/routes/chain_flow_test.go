package route

import (
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"server/config"
	"server/internal/chain"
	"server/internal/chain/chaintest"
	"server/internal/dto"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

// withContract switches minting on: the service signs vouchers with Hardhat's
// public minter key and reads the given fake contract.
func withContract(contract *chaintest.Contract) func(*setup) {
	return func(s *setup) {
		signer, err := chain.NewSigner(chaintest.MinterKey, big.NewInt(chaintest.ChainID), chaintest.ContractAddress)
		if err != nil {
			panic(err)
		}
		s.signer, s.reader = signer, contract
		s.chain = config.ChainSetting{
			ChainID: chaintest.ChainID, Name: "Hardhat Local", CurrencySymbol: "ETH",
			PublicRPCURL: "http://127.0.0.1:8545", RPCURL: "http://127.0.0.1:8545",
			ContractAddress: chaintest.ContractAddress, MinterPrivateKey: chaintest.MinterKey,
		}
	}
}

// Hardhat's published test accounts #2 and #3. They are public: good for a
// local chain and for tests, and for nothing else.
var hardhatAccounts = map[int][2]string{
	2: {"5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"},
	3: {"7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6", "0x90F79bf6EB2c4f870365E785982E1f101E93b906"},
}

func hardhatWallet(t *testing.T, index int) wallet {
	t.Helper()
	account := hardhatAccounts[index]
	key, err := crypto.HexToECDSA(account[0])
	if err != nil {
		t.Fatalf("hardhat account %d: %v", index, err)
	}
	address := crypto.PubkeyToAddress(key.PublicKey).Hex()
	if address != account[1] {
		t.Fatalf("hardhat account %d is %s, want %s", index, address, account[1])
	}
	return wallet{key: key, Address: address}
}

// get sends a request without a session, as a marketplace would, and returns
// the bare response: the token routes do not answer in the API envelope.
func (h *harness) get(path, origin string) *httptest.ResponseRecorder {
	h.t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/api/v1"+path, nil)
	if origin != "" {
		request.Header.Set("Origin", origin)
	}
	recorder := httptest.NewRecorder()
	h.router.ServeHTTP(recorder, request)
	return recorder
}

// submit plays the keeper's wallet: it sends the voucher to the contract.
func (h *harness) submit(contract *chaintest.Contract, voucher dto.MintVoucherResult) common.Hash {
	h.t.Helper()
	hash, accepted := contract.MintWithVoucher(chaintest.Voucher{
		To: voucher.Voucher.To, TokenID: voucher.Voucher.TokenID, Genes: voucher.Voucher.Genes,
		Deadline: voucher.Voucher.Deadline, Signature: voucher.Signature,
	}, h.clock.Now())
	if !accepted {
		h.t.Fatalf("the contract refused the voucher %+v", voucher.Voucher)
	}
	return hash
}

func TestChainRoutesNeedAWalletKeeper(t *testing.T) {
	h := newHarness(t, withContract(chaintest.New()))
	guest := h.guest()
	pip := fishNamed(t, guest.Snapshot, "Pip")
	routes := []struct {
		path string
		body any
	}{
		{"/fish/" + itoa(pip.ID) + "/mint/voucher", nil},
		{"/fish/" + itoa(pip.ID) + "/mint/confirm", map[string]string{"tx_hash": "0x" + strings.Repeat("ab", 32)}},
		{"/chain/sync", nil},
	}
	for _, route := range routes {
		h.fail(http.MethodPost, route.path, "", route.body, http.StatusUnauthorized, "UNAUTHORIZED")
		h.fail(http.MethodPost, route.path, guest.Token, route.body, http.StatusForbidden, "WALLET_REQUIRED")
	}
	if row := h.fishRow(pip.ID); row.ChainStatus != "offchain" {
		t.Fatalf("a guest moved the fish to %s", row.ChainStatus)
	}

	// The token routes are public: no session, and an answer about the token.
	for _, path := range []string{"/metadata/fish/" + itoa(pip.ID), "/metadata/fish/" + itoa(pip.ID) + "/image.svg"} {
		h.fail(http.MethodGet, path, "", nil, http.StatusNotFound, "NOT_FOUND")
	}
}

func TestChainRoutesWithMintingOff(t *testing.T) {
	h := newHarness(t)
	an, _ := h.walletSignIn(hardhatWallet(t, 2), "")
	pip := fishNamed(t, an.Snapshot, "Pip")

	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/mint/voucher", an.Token, nil, http.StatusServiceUnavailable, "CHAIN_DISABLED")
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/mint/confirm", an.Token, map[string]string{"tx_hash": "0x" + strings.Repeat("ab", 32)},
		http.StatusServiceUnavailable, "CHAIN_DISABLED")
	h.fail(http.MethodPost, "/chain/sync", an.Token, nil, http.StatusServiceUnavailable, "CHAIN_DISABLED")
}

func TestMintTransferAndSyncOverHTTP(t *testing.T) {
	contract := chaintest.New()
	h := newHarness(t, withContract(contract))
	anWallet, binhWallet := hardhatWallet(t, 2), hardhatWallet(t, 3)
	an, _ := h.walletSignIn(anWallet, "")
	pip, fern := fishNamed(t, an.Snapshot, "Pip"), fishNamed(t, an.Snapshot, "Fern")
	voucherPath := "/fish/" + itoa(pip.ID) + "/mint/voucher"
	confirmPath := "/fish/" + itoa(pip.ID) + "/mint/confirm"
	tokenPath := "/metadata/fish/" + itoa(pip.ID)

	// --- Voucher -----------------------------------------------------------
	var voucher dto.MintVoucherResult
	reply := h.ok(http.MethodPost, voucherPath, an.Token, nil, &voucher)
	if voucher.Voucher.To != strings.ToLower(anWallet.Address) || voucher.Voucher.TokenID != itoa(pip.ID) ||
		voucher.ContractAddress != chaintest.ContractAddress || voucher.ChainID != chaintest.ChainID || len(voucher.Signature) != 132 {
		t.Fatalf("voucher = %+v", voucher)
	}
	genes, ok := new(big.Int).SetString(voucher.Voucher.Genes, 10)
	if !ok || "0x"+strings.Repeat("0", 64-len(genes.Text(16)))+genes.Text(16) != pip.Genes {
		t.Fatalf("voucher genes %s are not the fish's genes %s as a decimal number", voucher.Voucher.Genes, pip.Genes)
	}
	// The exact field names the web client reads; uint256 values are strings.
	for _, field := range []string{`"voucher":{"to":"0x`, `"token_id":"` + itoa(pip.ID) + `"`, `"genes":"`, `"deadline":"`, `"signature":"0x`, `"contract_address":"0x`, `"chain_id":31337`} {
		if !strings.Contains(reply.Raw, field) {
			t.Fatalf("voucher response must contain %s\n%s", field, reply.Raw)
		}
	}
	if reply.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("a voucher must not be cached: %q", reply.Header.Get("Cache-Control"))
	}
	pending := fishByID(t, h.bootstrap(an.Token), pip.ID).Chain
	if pending.Status != "pending" || pending.TokenID != itoa(pip.ID) || pending.MintDeadline == nil || pending.MintedAt != nil {
		t.Fatalf("fish after the voucher = %+v", pending)
	}
	h.fail(http.MethodPost, "/market/listings", an.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 100}, http.StatusConflict, "FISH_ON_CHAIN")

	// --- Confirm, before and after the transaction -------------------------
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": "0x1234"}, http.StatusBadRequest, "VALIDATION_ERROR")
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": contract.PendingTransaction().Hex()}, http.StatusConflict, "TX_NOT_CONFIRMED")
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": contract.Revert().Hex()}, http.StatusConflict, "TX_FAILED")
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": contract.OtherTransaction().Hex()}, http.StatusConflict, "MINT_MISMATCH")
	h.fail(http.MethodPost, "/fish/9999/mint/confirm", an.Token, map[string]string{"tx_hash": contract.Revert().Hex()}, http.StatusNotFound, "NOT_FOUND")

	hash := h.submit(contract, voucher)
	contract.Fail = errors.New("connection refused")
	h.fail(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": hash.Hex()}, http.StatusBadGateway, "CHAIN_UNAVAILABLE")
	contract.Fail = nil

	confirmed := h.act(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": hash.Hex()})
	minted := fishByID(t, confirmed.Snapshot, pip.ID).Chain
	if minted.Status != "minted" || minted.TokenID != itoa(pip.ID) || minted.ContractAddress != chaintest.ContractAddress ||
		minted.ChainID != chaintest.ChainID || minted.MintTxHash != hash.Hex() || minted.MintedAt == nil || minted.MintDeadline != nil {
		t.Fatalf("minted fish = %+v", minted)
	}
	if !strings.Contains(confirmed.Outcome.Message, "Pip is now an NFT") || confirmed.Outcome.FishID == nil || *confirmed.Outcome.FishID != pip.ID ||
		!contains(confirmed.Outcome.UnlockedAchievements, "On the Record") {
		t.Fatalf("outcome = %+v", confirmed.Outcome)
	}
	// Confirming again is harmless; asking for another voucher is refused.
	again := h.act(http.MethodPost, confirmPath, an.Token, map[string]string{"tx_hash": contract.OtherTransaction().Hex()})
	if got := fishByID(t, again.Snapshot, pip.ID).Chain.MintTxHash; got != hash.Hex() {
		t.Fatalf("a second confirm replaced the mint transaction with %s", got)
	}
	h.fail(http.MethodPost, voucherPath, an.Token, nil, http.StatusConflict, "ALREADY_MINTED")
	var mints []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=mint", an.Token, nil, &mints)
	if len(mints) != 1 || mints[0].FishID == nil || *mints[0].FishID != pip.ID {
		t.Fatalf("mint entries = %+v", mints)
	}

	// A listed fish cannot be minted.
	h.act(http.MethodPost, "/market/listings", an.Token, map[string]any{"fish_id": fern.ID, "price_pearls": 100})
	h.fail(http.MethodPost, "/fish/"+itoa(fern.ID)+"/mint/voucher", an.Token, nil, http.StatusConflict, "FISH_BUSY")

	// --- Metadata, as a marketplace on another origin reads it ---------------
	metadata := h.get(tokenPath, "https://marketplace.example")
	if metadata.Code != http.StatusOK || !strings.HasPrefix(metadata.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("metadata: %d %s", metadata.Code, metadata.Header().Get("Content-Type"))
	}
	if metadata.Header().Get("Access-Control-Allow-Origin") != "*" || metadata.Header().Get("Cache-Control") != "public, max-age=60" {
		t.Fatalf("metadata headers = %v", metadata.Header())
	}
	var token struct {
		Success     *bool  `json:"success"`
		Name        string `json:"name"`
		Description string `json:"description"`
		Image       string `json:"image"`
		ExternalURL string `json:"external_url"`
		Attributes  []struct {
			TraitType string `json:"trait_type"`
			Value     any    `json:"value"`
		} `json:"attributes"`
	}
	if err := json.Unmarshal(metadata.Body.Bytes(), &token); err != nil {
		t.Fatalf("metadata is not JSON: %v\n%s", err, metadata.Body.String())
	}
	if token.Success != nil {
		t.Fatalf("metadata must not be wrapped in the API envelope: %s", metadata.Body.String())
	}
	if token.Name != "Pip #"+itoa(pip.ID) || token.Description == "" || token.Image != testPublicAPI+tokenPath+"/image.svg" ||
		token.ExternalURL != "http://localhost:4000/fish/"+itoa(pip.ID) {
		t.Fatalf("metadata = %+v", token)
	}
	traits := map[string]bool{}
	for _, attribute := range token.Attributes {
		traits[attribute.TraitType] = true
	}
	for _, trait := range []string{"Species", "Body", "Pattern", "Fin", "Sex", "Generation", "Genes", "Level", "Life stage", "Rarity"} {
		if !traits[trait] {
			t.Errorf("metadata has no %q attribute: %s", trait, metadata.Body.String())
		}
	}

	image := h.get(tokenPath+"/image.svg", "https://marketplace.example")
	if image.Code != http.StatusOK || image.Header().Get("Content-Type") != "image/svg+xml" ||
		image.Header().Get("Access-Control-Allow-Origin") != "*" || image.Header().Get("Cache-Control") != "public, max-age=60" {
		t.Fatalf("image: %d %v", image.Code, image.Header())
	}
	if body := image.Body.String(); !strings.HasPrefix(body, "<svg") || !strings.HasSuffix(strings.TrimSpace(body), "</svg>") {
		t.Fatalf("image = %.80q", body)
	}

	// An off-chain fish is not an NFT; neither is anything that is not a
	// plain decimal id. The refusal is the usual envelope, readable from
	// any origin and never cached (the token may be minted a minute later).
	for _, id := range []string{itoa(fern.ID), "9999", "0", "0" + itoa(pip.ID), "abc", "-1", "1.5", "99999999999999999999"} {
		for _, suffix := range []string{"", "/image.svg"} {
			refused := h.get("/metadata/fish/"+id+suffix, "https://marketplace.example")
			if refused.Code != http.StatusNotFound || !strings.Contains(refused.Body.String(), `"code":"NOT_FOUND"`) ||
				refused.Header().Get("Access-Control-Allow-Origin") != "*" || refused.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("GET /metadata/fish/%s%s: %d %s %v", id, suffix, refused.Code, refused.Body.String(), refused.Header())
			}
		}
	}

	// --- The token is sold to a wallet that never played ---------------------
	contract.Transfer(uint64(pip.ID), common.HexToAddress(binhWallet.Address))

	// While the node is down the check is refused and nothing changes, and
	// signing in still works.
	contract.Fail = errors.New("connection refused")
	h.fail(http.MethodPost, "/chain/sync", an.Token, nil, http.StatusBadGateway, "CHAIN_UNAVAILABLE")
	if back, created := h.walletSignIn(anWallet, ""); created || back.ID != an.ID || len(back.Snapshot.Fish) != 2 {
		t.Fatalf("sign-in with the node down: created %v, keeper %d, %d fish", created, back.ID, len(back.Snapshot.Fish))
	}
	contract.Fail = nil

	synced := h.act(http.MethodPost, "/chain/sync", an.Token, nil)
	if synced.Outcome.Message != "On-chain check: Pip left your tank." || len(synced.Snapshot.Fish) != 1 || synced.Outcome.FishID != nil {
		t.Fatalf("sync outcome = %+v with %d fish", synced.Outcome, len(synced.Snapshot.Fish))
	}
	if raw := h.call(http.MethodPost, "/chain/sync", an.Token, nil).Raw; !strings.Contains(raw, `"warnings":[]`) || !strings.Contains(raw, `"fish_id":null`) {
		t.Fatalf("a sync outcome has the shape of every other outcome: %s", raw)
	}
	// The metadata outlives the move.
	if h.get(tokenPath, "").Code != http.StatusOK {
		t.Fatal("the token lost its metadata when the fish went into custody")
	}

	// --- The buyer joins: the fish is there from the first answer ------------
	binh, created := h.walletSignIn(binhWallet, "")
	if !created || len(binh.Snapshot.Fish) != 3 {
		t.Fatalf("buyer's sign-in: created %v with %d fish, want a new keeper with the starters and Pip", created, len(binh.Snapshot.Fish))
	}
	arrived := fishByID(t, binh.Snapshot, pip.ID)
	if arrived.Name != "Pip" || arrived.Chain.Status != "minted" || arrived.Chain.MintTxHash != hash.Hex() || arrived.Location != "tank" {
		t.Fatalf("the fish in the buyer's tank = %+v", arrived)
	}
	var transfers []dto.JournalEntry
	h.ok(http.MethodGet, "/journal?kind=transfer", binh.Token, nil, &transfers)
	if len(transfers) != 1 || !strings.Contains(transfers[0].Summary, "Pip arrived in your tank") {
		t.Fatalf("buyer's transfer entries = %+v", transfers)
	}
	h.ok(http.MethodGet, "/journal?kind=transfer", an.Token, nil, &transfers)
	if len(transfers) != 1 || !strings.Contains(transfers[0].Summary, "Pip left your tank") {
		t.Fatalf("seller's transfer entries = %+v", transfers)
	}

	// The buyer can care for the fish, and cannot sell an NFT for pearls.
	h.act(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", binh.Token, nil)
	h.fail(http.MethodPost, "/market/listings", binh.Token, map[string]any{"fish_id": pip.ID, "price_pearls": 100}, http.StatusConflict, "FISH_ON_CHAIN")
	h.fail(http.MethodPost, "/fish/"+itoa(pip.ID)+"/play", an.Token, nil, http.StatusNotFound, "NOT_FOUND")

	// --- And sends it back: both keepers play, either one's check moves it ---
	contract.Transfer(uint64(pip.ID), common.HexToAddress(anWallet.Address))
	home := h.act(http.MethodPost, "/chain/sync", an.Token, nil)
	if home.Outcome.Message != "On-chain check: Pip arrived in your tank." || home.Outcome.FishID == nil || *home.Outcome.FishID != pip.ID {
		t.Fatalf("sync outcome = %+v", home.Outcome)
	}
	if len(h.bootstrap(binh.Token).Fish) != 2 {
		t.Fatal("the fish is still in the buyer's tank")
	}
	quiet := h.act(http.MethodPost, "/chain/sync", binh.Token, nil)
	if !strings.HasPrefix(quiet.Outcome.Message, "Nothing changed") {
		t.Fatalf("the buyer's check after the fish left: %+v", quiet.Outcome)
	}
}
