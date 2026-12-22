package chain

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/ethereum/go-ethereum/common"
)

// The fixed cast of these tests. The addresses are Hardhat's public test
// accounts and the address of the first contract a fresh local chain deploys.
const (
	testContract = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
	testWallet   = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
	otherWallet  = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
	testTxHash   = "0x4e3a3754410177e6937ef1f84bba68ea139e8d1a2258c5f85db9f1cd715a1bdd"

	// 12 zero bytes + address: how the ABI encodes an address.
	testWalletWord  = "00000000000000000000000070997970c51812dc3a010c7d01b50e0d17dc79c8"
	otherWalletWord = "0000000000000000000000003c44cdddb6a900fa2b585dd299e03d12fa4293bc"
	// uint256 42.
	word42 = "000000000000000000000000000000000000000000000000000000000000002a"
)

// Selectors and topics as the Solidity compiler and ethers.js compute them
// (solc's methodIdentifiers in chain/artifacts/build-info, and ethers.id()).
// The package derives its own with keccak; these literals are the second,
// independent source the tests compare against.
const (
	wantSelectorOwnerOf             = "6352211e"
	wantSelectorBalanceOf           = "70a08231"
	wantSelectorTokenOfOwnerByIndex = "2f745c59"
	wantSelectorGenesOf             = "47477ad2"
	wantSelectorHasRole             = "91d14854"
	wantErrorNonexistentToken       = "7e273289"
	wantErrorOutOfBoundsIndex       = "a57d13dc"
	wantMinterRole                  = "9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6"
	wantTopicFishMinted             = "9176ef79fb6153d3481433ef7f794ff6a8ccb780a55c11f35a0697a70777cc9a"
	// Error(string) with the text "nope": what a plain require() reverts with.
	revertErrorString = "0x08c379a0" +
		"0000000000000000000000000000000000000000000000000000000000000020" +
		"0000000000000000000000000000000000000000000000000000000000000004" +
		"6e6f706500000000000000000000000000000000000000000000000000000000"
)

func TestSelectorsMatchTheCompiler(t *testing.T) {
	selectors := map[string]struct {
		got  [4]byte
		want string
	}{
		"ownerOf(uint256)":                        {selectorOwnerOf, wantSelectorOwnerOf},
		"balanceOf(address)":                      {selectorBalanceOf, wantSelectorBalanceOf},
		"tokenOfOwnerByIndex(address,uint256)":    {selectorTokenOfOwnerByIndex, wantSelectorTokenOfOwnerByIndex},
		"genesOf(uint256)":                        {selectorGenesOf, wantSelectorGenesOf},
		"hasRole(bytes32,address)":                {selectorHasRole, wantSelectorHasRole},
		"ERC721NonexistentToken(uint256)":         {errorNonexistentToken, wantErrorNonexistentToken},
		"ERC721OutOfBoundsIndex(address,uint256)": {errorOutOfBoundsIndex, wantErrorOutOfBoundsIndex},
	}
	for signature, item := range selectors {
		if got := fmt.Sprintf("%x", item.got); got != item.want {
			t.Errorf("selector of %s = %s, want %s", signature, got, item.want)
		}
	}
	if got := fmt.Sprintf("%x", minterRole); got != wantMinterRole {
		t.Errorf("MINTER_ROLE = %s, want %s", got, wantMinterRole)
	}
	if got := fmt.Sprintf("%x", topicFishMinted); got != wantTopicFishMinted {
		t.Errorf("FishMinted topic = %s, want %s", got, wantTopicFishMinted)
	}
}

// ethCall is the first parameter of an eth_call request.
type ethCall struct {
	To   string `json:"to"`
	Data string `json:"data"`
}

// decodeEthCall checks the envelope of an eth_call request and returns its
// call object.
func decodeEthCall(t *testing.T, call nodeCall) ethCall {
	t.Helper()
	if call.Method != "eth_call" {
		t.Fatalf("method = %q, want eth_call", call.Method)
	}
	if len(call.Params) != 2 {
		t.Fatalf("eth_call takes 2 params (call, block), got %s", call.Params)
	}
	if string(call.Params[1]) != `"latest"` {
		t.Errorf("block parameter = %s, want \"latest\"", call.Params[1])
	}
	var fields map[string]string
	if err := json.Unmarshal(call.Params[0], &fields); err != nil {
		t.Fatalf("call object: %v", err)
	}
	if len(fields) != 2 {
		t.Errorf("call object = %v, want only to and data", fields)
	}
	return ethCall{To: fields["to"], Data: fields["data"]}
}

func newReader(t *testing.T, node *fakeNode) *HTTPReader {
	t.Helper()
	reader, err := NewHTTPReader(node.client(t), testContract)
	if err != nil {
		t.Fatalf("NewHTTPReader: %v", err)
	}
	return reader
}

// onlyCall returns the single request the node received.
func onlyCall(t *testing.T, node *fakeNode) nodeCall {
	t.Helper()
	calls := node.recorded()
	if len(calls) != 1 {
		t.Fatalf("the node received %d requests, want exactly 1", len(calls))
	}
	return calls[0]
}

// assertEthCall checks the one eth_call the node received: sent to the
// contract, with exactly this calldata.
func assertEthCall(t *testing.T, node *fakeNode, wantData string) {
	t.Helper()
	got := decodeEthCall(t, onlyCall(t, node))
	if got.To != strings.ToLower(testContract) {
		t.Errorf("eth_call to = %s, want the contract %s", got.To, strings.ToLower(testContract))
	}
	if got.Data != wantData {
		t.Errorf("eth_call data\n got %s\nwant %s", got.Data, wantData)
	}
}

func TestNewHTTPReader(t *testing.T) {
	node := newFakeNode(t, func(http.ResponseWriter, nodeCall) {})
	reader := newReader(t, node)
	if reader.Contract() != common.HexToAddress(testContract) {
		t.Errorf("Contract = %s, want %s", reader.Contract(), testContract)
	}

	for name, contract := range map[string]string{
		"empty":          "",
		"zero address":   "0x" + strings.Repeat("0", 40),
		"too short":      testContract[:40],
		"wrong checksum": "0x5fbDB2315678afecb367f032d93F642f64180aa3",
	} {
		if reader, err := NewHTTPReader(node.client(t), contract); !errors.Is(err, ErrInvalidAddress) {
			t.Errorf("%s: NewHTTPReader = %v, %v; want ErrInvalidAddress", name, reader, err)
		}
	}
	if reader, err := NewHTTPReader(nil, testContract); err == nil {
		t.Errorf("NewHTTPReader without a client = %v, want an error", reader)
	}
}

func TestChainID(t *testing.T) {
	tests := []struct {
		name   string
		result string
		want   int64 // 0 = error expected
	}{
		{"Hardhat", `"0x7a69"`, 31337},
		{"Polygon Amoy", `"0x13882"`, 80002},
		{"leading zeros", `"0x007a69"`, 31337},
		{"upper-case digits", `"0x7A69"`, 31337},
		{"decimal text", `"31337"`, 0},
		{"a JSON number", `31337`, 0},
		{"empty", `"0x"`, 0},
		{"not hex", `"0xzz"`, 0},
		{"signed", `"0x-1"`, 0},
		{"null", `null`, 0},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) { replyResult(w, call, test.result) })
			got, err := newReader(t, node).ChainID(context.Background())
			if test.want == 0 {
				if err == nil {
					t.Fatalf("ChainID = %s, want an error", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ChainID: %v", err)
			}
			if got.Cmp(big.NewInt(test.want)) != 0 {
				t.Fatalf("ChainID = %s, want %d", got, test.want)
			}
			call := onlyCall(t, node)
			if call.Method != "eth_chainId" || len(call.Params) != 0 {
				t.Errorf("request = %s %s, want eth_chainId []", call.Method, call.Params)
			}
		})
	}
}

func TestOwnerOf(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+testWalletWord+`"`)
	})
	owner, exists, err := newReader(t, node).OwnerOf(context.Background(), big.NewInt(42))
	if err != nil {
		t.Fatalf("OwnerOf: %v", err)
	}
	if !exists || owner != common.HexToAddress(testWallet) {
		t.Fatalf("OwnerOf = %s, exists %v; want %s, true", owner, exists, testWallet)
	}
	assertEthCall(t, node, "0x"+wantSelectorOwnerOf+word42)
}

// A token that was never minted makes ownerOf revert with
// ERC721NonexistentToken(tokenId). Every node reports that revert in its own
// shape; all of them mean "does not exist", not "something went wrong".
func TestOwnerOfMissingToken(t *testing.T) {
	const revert = "0x" + wantErrorNonexistentToken + word42
	shapes := []struct {
		name   string
		status int
		object string
	}{
		{"Hardhat: data is the hex string", 200,
			`{"code":3,"message":"execution reverted: custom error 0x7e273289","data":"` + revert + `"}`},
		{"Geth: code 3 with data", 200,
			`{"code":3,"message":"execution reverted","data":"` + revert + `"}`},
		{"older Hardhat: nested data.data", 200,
			`{"code":-32603,"message":"Error: VM Exception while processing transaction: reverted with custom error 'ERC721NonexistentToken(42)'","data":{"message":"Error: VM Exception","data":"` + revert + `"}}`},
		{"other code, upper-case hex", 200,
			`{"code":-32000,"message":"execution reverted","data":"0x` + strings.ToUpper(wantErrorNonexistentToken+word42) + `"}`},
		{"Ganache: nested data.result", 200,
			`{"code":-32000,"message":"VM Exception while processing transaction: revert","data":{"hash":null,"programCounter":4242,"result":"` + revert + `","reason":null,"message":"revert"}}`},
		{"OpenEthereum: Reverted prefix", 200,
			`{"code":-32015,"message":"VM execution error.","data":"Reverted ` + revert + `"}`},
		{"gateway that answers reverts with HTTP 400", 400,
			`{"code":3,"message":"execution reverted","data":"` + revert + `"}`},
	}
	for _, shape := range shapes {
		t.Run(shape.name, func(t *testing.T) {
			node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
				w.WriteHeader(shape.status)
				replyError(w, call, shape.object)
			})
			owner, exists, err := newReader(t, node).OwnerOf(context.Background(), big.NewInt(42))
			if err != nil {
				t.Fatalf("OwnerOf returned an error for a token that is simply not minted: %v", err)
			}
			if exists || owner != (common.Address{}) {
				t.Fatalf("OwnerOf = %s, exists %v; want the zero address, false", owner, exists)
			}
			assertEthCall(t, node, "0x"+wantSelectorOwnerOf+word42)
		})
	}
}

// Anything that is not exactly "token 42 does not exist" must stay an error:
// answering exists == false here would let the game treat a live NFT as gone.
func TestOwnerOfOtherFailuresAreErrors(t *testing.T) {
	failures := []struct {
		name   string
		handle func(w http.ResponseWriter, call nodeCall)
		rpcErr bool // the error must be a *RPCError
	}{
		{"revert with a reason string", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted: nope","data":"`+revertErrorString+`"}`)
		}, true},
		{"revert without data", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x"}`)
		}, true},
		{"error without a data member", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":-32000,"message":"execution reverted"}`)
		}, true},
		{"another custom error", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x`+wantErrorOutOfBoundsIndex+testWalletWord+word42+`"}`)
		}, true},
		{"another error that happens to carry the token id (Panic(42))", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x4e487b71`+word42+`"}`)
		}, true},
		{"nonexistent-token revert for ANOTHER token", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x`+wantErrorNonexistentToken+strings.Repeat("0", 63)+`7"}`)
		}, true},
		{"nonexistent-token selector without its argument", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x`+wantErrorNonexistentToken+`"}`)
		}, true},
		{"nonexistent-token revert with trailing bytes", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":3,"message":"execution reverted","data":"0x`+wantErrorNonexistentToken+word42+`00"}`)
		}, true},
		{"the selector only mentioned in the message", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":-32000,"message":"execution reverted: 0x`+wantErrorNonexistentToken+word42+`"}`)
		}, true},
		{"rate limited", func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":-32005,"message":"rate limit exceeded"}`)
		}, true},
		{"HTTP 500", func(w http.ResponseWriter, call nodeCall) {
			http.Error(w, "boom", http.StatusInternalServerError)
		}, false},
		{"malformed JSON", func(w http.ResponseWriter, call nodeCall) {
			fmt.Fprint(w, `{"jsonrpc":"2.0","id":`)
		}, false},
		{"no contract at the address (empty return data)", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x"`)
		}, false},
		{"31 bytes", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x`+testWalletWord[2:]+`"`)
		}, false},
		{"two words", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x`+testWalletWord+testWalletWord+`"`)
		}, false},
		{"dirty upper bytes", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x01`+testWalletWord[2:]+`"`)
		}, false},
		{"the zero address as owner", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x`+strings.Repeat("0", 64)+`"`)
		}, false},
		{"result is not hex", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"owner"`)
		}, false},
		{"result is null", func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `null`)
		}, false},
	}
	for _, failure := range failures {
		t.Run(failure.name, func(t *testing.T) {
			node := newFakeNode(t, failure.handle)
			owner, exists, err := newReader(t, node).OwnerOf(context.Background(), big.NewInt(42))
			if err == nil {
				t.Fatalf("OwnerOf = %s, exists %v, nil; want an error", owner, exists)
			}
			if exists || owner != (common.Address{}) {
				t.Errorf("on error OwnerOf must return the zero address and false, got %s, %v", owner, exists)
			}
			var rpcErr *RPCError
			if errors.As(err, &rpcErr) != failure.rpcErr {
				t.Errorf("err = %#v; is *RPCError = %v, want %v", err, !failure.rpcErr, failure.rpcErr)
			}
		})
	}
}

func TestOwnerOfRejectsTokenIDsBeforeAskingTheNode(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+testWalletWord+`"`)
	})
	reader := newReader(t, node)
	for name, tokenID := range map[string]*big.Int{"nil": nil, "negative": big.NewInt(-1), "2^256": new(big.Int).Lsh(big.NewInt(1), 256)} {
		if _, exists, err := reader.OwnerOf(context.Background(), tokenID); err == nil || exists {
			t.Errorf("OwnerOf(%s) = exists %v, %v; want an error", name, exists, err)
		}
		if _, err := reader.GenesOf(context.Background(), tokenID); err == nil {
			t.Errorf("GenesOf(%s) succeeded, want an error", name)
		}
		if _, err := reader.TokenOfOwnerByIndex(context.Background(), common.HexToAddress(testWallet), tokenID); err == nil {
			t.Errorf("TokenOfOwnerByIndex(index %s) succeeded, want an error", name)
		}
	}
	if calls := node.recorded(); len(calls) != 0 {
		t.Fatalf("invalid numbers reached the node: %+v", calls)
	}
}

func TestOwnerOfEncodesLargeTokenIDs(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+testWalletWord+`"`)
	})
	maxUint256 := new(big.Int).Sub(new(big.Int).Lsh(big.NewInt(1), 256), big.NewInt(1))
	if _, _, err := newReader(t, node).OwnerOf(context.Background(), maxUint256); err != nil {
		t.Fatalf("OwnerOf(2^256-1): %v", err)
	}
	assertEthCall(t, node, "0x"+wantSelectorOwnerOf+strings.Repeat("f", 64))
}

func TestBalanceOf(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+strings.Repeat("0", 62)+`03"`)
	})
	balance, err := newReader(t, node).BalanceOf(context.Background(), common.HexToAddress(testWallet))
	if err != nil {
		t.Fatalf("BalanceOf: %v", err)
	}
	if balance.Cmp(big.NewInt(3)) != 0 {
		t.Fatalf("BalanceOf = %s, want 3", balance)
	}
	assertEthCall(t, node, "0x"+wantSelectorBalanceOf+testWalletWord)
}

func TestTokenOfOwnerByIndex(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+word42+`"`)
	})
	token, err := newReader(t, node).TokenOfOwnerByIndex(context.Background(), common.HexToAddress(testWallet), big.NewInt(5))
	if err != nil {
		t.Fatalf("TokenOfOwnerByIndex: %v", err)
	}
	if token.Cmp(big.NewInt(42)) != 0 {
		t.Fatalf("TokenOfOwnerByIndex = %s, want 42", token)
	}
	assertEthCall(t, node, "0x"+wantSelectorTokenOfOwnerByIndex+testWalletWord+strings.Repeat("0", 63)+"5")
}

func TestGenesOf(t *testing.T) {
	const genes = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+genes+`"`)
	})
	got, err := newReader(t, node).GenesOf(context.Background(), big.NewInt(42))
	if err != nil {
		t.Fatalf("GenesOf: %v", err)
	}
	text, err := FormatGenes(got)
	if err != nil || text != "0x"+genes {
		t.Fatalf("GenesOf = %s (%v), want 0x%s", text, err, genes)
	}
	assertEthCall(t, node, "0x"+wantSelectorGenesOf+word42)
}

func TestHasMinterRole(t *testing.T) {
	tests := []struct {
		name   string
		result string
		want   bool
		fails  bool
	}{
		{"granted", `"0x` + strings.Repeat("0", 63) + `1"`, true, false},
		{"not granted", `"0x` + strings.Repeat("0", 64) + `"`, false, false},
		{"not a boolean", `"0x` + strings.Repeat("0", 63) + `2"`, false, true},
		{"dirty upper bytes", `"0x1` + strings.Repeat("0", 62) + `1"`, false, true},
		{"no contract", `"0x"`, false, true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) { replyResult(w, call, test.result) })
			got, err := newReader(t, node).HasMinterRole(context.Background(), common.HexToAddress(testWallet))
			if test.fails {
				if err == nil || got {
					t.Fatalf("HasMinterRole = %v, %v; want false and an error", got, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("HasMinterRole: %v", err)
			}
			if got != test.want {
				t.Fatalf("HasMinterRole = %v, want %v", got, test.want)
			}
			assertEthCall(t, node, "0x"+wantSelectorHasRole+wantMinterRole+testWalletWord)
		})
	}
}

func TestZeroAddressNeverReachesTheNode(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		replyResult(w, call, `"0x`+strings.Repeat("0", 64)+`"`)
	})
	reader := newReader(t, node)
	ctx := context.Background()
	zero := common.Address{}

	if _, err := reader.BalanceOf(ctx, zero); !errors.Is(err, ErrInvalidAddress) {
		t.Errorf("BalanceOf(0x0) err = %v, want ErrInvalidAddress", err)
	}
	if _, err := reader.TokenOfOwnerByIndex(ctx, zero, big.NewInt(0)); !errors.Is(err, ErrInvalidAddress) {
		t.Errorf("TokenOfOwnerByIndex(0x0) err = %v, want ErrInvalidAddress", err)
	}
	if _, err := reader.TokensOf(ctx, zero); !errors.Is(err, ErrInvalidAddress) {
		t.Errorf("TokensOf(0x0) err = %v, want ErrInvalidAddress", err)
	}
	if _, err := reader.HasMinterRole(ctx, zero); !errors.Is(err, ErrInvalidAddress) {
		t.Errorf("HasMinterRole(0x0) err = %v, want ErrInvalidAddress", err)
	}
	if _, found, err := reader.Receipt(ctx, common.Hash{}); !errors.Is(err, ErrInvalidTxHash) || found {
		t.Errorf("Receipt(0x0) = found %v, %v; want ErrInvalidTxHash", found, err)
	}
	if calls := node.recorded(); len(calls) != 0 {
		t.Fatalf("invalid input reached the node: %+v", calls)
	}
}

// walletNode is a fake node that knows the tokens of testWallet and answers
// balanceOf and tokenOfOwnerByIndex like ERC721Enumerable does.
func walletNode(t *testing.T, tokens []int64, balance int64) *fakeNode {
	t.Helper()
	return newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		request := decodeEthCall(t, call)
		if request.To != strings.ToLower(testContract) {
			t.Errorf("eth_call to = %s, want the contract", request.To)
		}
		switch {
		case request.Data == "0x"+wantSelectorBalanceOf+testWalletWord:
			replyResult(w, call, fmt.Sprintf(`"0x%064x"`, balance))
		case strings.HasPrefix(request.Data, "0x"+wantSelectorTokenOfOwnerByIndex+testWalletWord) && len(request.Data) == 2+8+64+64:
			index, ok := new(big.Int).SetString(request.Data[2+8+64:], 16)
			if !ok {
				t.Errorf("unreadable index in %s", request.Data)
				return
			}
			if !index.IsInt64() || index.Int64() >= int64(len(tokens)) {
				// ERC721OutOfBoundsIndex(owner, index)
				replyError(w, call, fmt.Sprintf(`{"code":3,"message":"execution reverted","data":"0x%s%s%064x"}`, wantErrorOutOfBoundsIndex, testWalletWord, index))
				return
			}
			replyResult(w, call, fmt.Sprintf(`"0x%064x"`, tokens[index.Int64()]))
		default:
			t.Errorf("unexpected eth_call data %s", request.Data)
		}
	})
}

func TestTokensOf(t *testing.T) {
	wallet := common.HexToAddress(testWallet)

	t.Run("lists every token in order", func(t *testing.T) {
		node := walletNode(t, []int64{99, 7, 42}, 3)
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		if err != nil {
			t.Fatalf("TokensOf: %v", err)
		}
		if got := fmt.Sprint(tokens); got != "[99 7 42]" {
			t.Fatalf("TokensOf = %s, want [99 7 42]", got)
		}

		calls := node.recorded()
		if len(calls) != 4 {
			t.Fatalf("the node received %d requests, want 4 (balanceOf + 3 tokens)", len(calls))
		}
		wantData := []string{
			"0x" + wantSelectorBalanceOf + testWalletWord,
			"0x" + wantSelectorTokenOfOwnerByIndex + testWalletWord + fmt.Sprintf("%064x", 0),
			"0x" + wantSelectorTokenOfOwnerByIndex + testWalletWord + fmt.Sprintf("%064x", 1),
			"0x" + wantSelectorTokenOfOwnerByIndex + testWalletWord + fmt.Sprintf("%064x", 2),
		}
		for i, call := range calls {
			if got := decodeEthCall(t, call).Data; got != wantData[i] {
				t.Errorf("request %d data\n got %s\nwant %s", i, got, wantData[i])
			}
		}
	})

	t.Run("an empty wallet costs one call", func(t *testing.T) {
		node := walletNode(t, nil, 0)
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		if err != nil {
			t.Fatalf("TokensOf: %v", err)
		}
		if len(tokens) != 0 {
			t.Fatalf("TokensOf = %v, want none", tokens)
		}
		if calls := node.recorded(); len(calls) != 1 {
			t.Fatalf("the node received %d requests, want 1", len(calls))
		}
	})

	t.Run("a balance above the default cap is refused before listing", func(t *testing.T) {
		node := walletNode(t, nil, DefaultMaxTokens+1)
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		if !errors.Is(err, ErrTooManyTokens) {
			t.Fatalf("TokensOf = %v, %v; want ErrTooManyTokens", tokens, err)
		}
		if !strings.Contains(err.Error(), "501") || !strings.Contains(err.Error(), "500") {
			t.Errorf("err = %v, expected it to name the balance and the limit", err)
		}
		if calls := node.recorded(); len(calls) != 1 {
			t.Fatalf("the node received %d requests, want only balanceOf", len(calls))
		}
	})

	t.Run("a balance exactly at the cap is listed", func(t *testing.T) {
		node := walletNode(t, []int64{5, 6}, 2)
		reader := newReader(t, node)
		reader.MaxTokens = 2
		tokens, err := reader.TokensOf(context.Background(), wallet)
		if err != nil || len(tokens) != 2 {
			t.Fatalf("TokensOf = %v, %v; want 2 tokens", tokens, err)
		}
	})

	t.Run("a custom cap applies", func(t *testing.T) {
		node := walletNode(t, []int64{5, 6, 7}, 3)
		reader := newReader(t, node)
		reader.MaxTokens = 2
		tokens, err := reader.TokensOf(context.Background(), wallet)
		if !errors.Is(err, ErrTooManyTokens) {
			t.Fatalf("TokensOf = %v, %v; want ErrTooManyTokens", tokens, err)
		}
		if calls := node.recorded(); len(calls) != 1 {
			t.Fatalf("the node received %d requests, want only balanceOf", len(calls))
		}
	})

	t.Run("an absurd balance does not overflow into a small one", func(t *testing.T) {
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
			replyResult(w, call, `"0x`+strings.Repeat("f", 64)+`"`)
		})
		if tokens, err := newReader(t, node).TokensOf(context.Background(), wallet); !errors.Is(err, ErrTooManyTokens) {
			t.Fatalf("TokensOf = %v, %v; want ErrTooManyTokens", tokens, err)
		}
	})

	t.Run("a token leaving mid-listing is reported, not hidden", func(t *testing.T) {
		// balanceOf said 3, but by the time index 2 is read only 2 remain.
		node := walletNode(t, []int64{99, 7}, 3)
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		if !errors.Is(err, ErrTokensChanged) {
			t.Fatalf("TokensOf = %v, %v; want ErrTokensChanged", tokens, err)
		}
		if tokens != nil {
			t.Errorf("a partial list must not be returned, got %v", tokens)
		}
	})

	t.Run("a token listed twice is reported, not hidden", func(t *testing.T) {
		node := walletNode(t, []int64{99, 7, 99}, 3)
		if tokens, err := newReader(t, node).TokensOf(context.Background(), wallet); !errors.Is(err, ErrTokensChanged) {
			t.Fatalf("TokensOf = %v, %v; want ErrTokensChanged", tokens, err)
		}
	})

	t.Run("a node failure mid-listing is an error", func(t *testing.T) {
		var requests atomic.Int64
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
			count := requests.Add(1)
			if count == 3 {
				http.Error(w, "boom", http.StatusBadGateway)
				return
			}
			replyResult(w, call, fmt.Sprintf(`"0x%064x"`, 3+count))
		})
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		var statusErr *HTTPStatusError
		if !errors.As(err, &statusErr) || tokens != nil {
			t.Fatalf("TokensOf = %v, %v; want no tokens and *HTTPStatusError", tokens, err)
		}
	})

	t.Run("another revert mid-listing is an error, not a changed wallet", func(t *testing.T) {
		var requests atomic.Int64
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
			if requests.Add(1) == 1 {
				replyResult(w, call, fmt.Sprintf(`"0x%064x"`, 2))
				return
			}
			replyError(w, call, `{"code":3,"message":"execution reverted: nope","data":"`+revertErrorString+`"}`)
		})
		tokens, err := newReader(t, node).TokensOf(context.Background(), wallet)
		var rpcErr *RPCError
		if !errors.As(err, &rpcErr) || errors.Is(err, ErrTokensChanged) || tokens != nil {
			t.Fatalf("TokensOf = %v, %v; want no tokens and the node's *RPCError", tokens, err)
		}
	})
}

// mintLog builds the JSON of a FishMinted log.
func mintLog(address, toWord, tokenWord, genesWord string) string {
	return fmt.Sprintf(`{"address":%q,"topics":["0x%s","0x%s","0x%s"],"data":"0x%s","logIndex":"0x1","removed":false}`,
		address, wantTopicFishMinted, toWord, tokenWord, genesWord)
}

// transferLog is the ERC-721 Transfer(0x0 → wallet, 42) that every mint also emits.
func transferLog(address string) string {
	return fmt.Sprintf(`{"address":%q,"topics":["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef","0x%s","0x%s","0x%s"],"data":"0x","logIndex":"0x0","removed":false}`,
		address, strings.Repeat("0", 64), testWalletWord, word42)
}

func receiptJSONText(status, to string, logs ...string) string {
	return fmt.Sprintf(`{"transactionHash":%q,"transactionIndex":"0x0","blockHash":"0x%s","blockNumber":"0x10","from":%q,"to":%s,"cumulativeGasUsed":"0x2c0f4","gasUsed":"0x2c0f4","contractAddress":null,"logs":[%s],"logsBloom":"0x00","status":%s,"type":"0x2","effectiveGasPrice":"0x3b9aca00"}`,
		testTxHash, strings.Repeat("ab", 32), strings.ToLower(otherWallet), to, strings.Join(logs, ","), status)
}

const testGenesWord = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"

func TestReceipt(t *testing.T) {
	contract := common.HexToAddress(testContract)
	wallet := common.HexToAddress(testWallet)
	txHash := common.HexToHash(testTxHash)
	quotedContract := `"` + strings.ToLower(testContract) + `"`

	fetch := func(t *testing.T, result string) (Receipt, bool, error, *fakeNode) {
		t.Helper()
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) { replyResult(w, call, result) })
		receipt, found, err := newReader(t, node).Receipt(context.Background(), txHash)
		return receipt, found, err, node
	}

	t.Run("not mined yet: null", func(t *testing.T) {
		receipt, found, err, node := fetch(t, `null`)
		if err != nil {
			t.Fatalf("Receipt: %v", err)
		}
		if found || receipt.Success || len(receipt.Logs) != 0 {
			t.Fatalf("Receipt = %+v, found %v; want nothing, false", receipt, found)
		}
		call := onlyCall(t, node)
		if call.Method != "eth_getTransactionReceipt" || len(call.Params) != 1 || string(call.Params[0]) != `"`+testTxHash+`"` {
			t.Errorf("request = %s %s, want eth_getTransactionReceipt [%q]", call.Method, call.Params, testTxHash)
		}
	})

	t.Run("successful mint", func(t *testing.T) {
		receipt, found, err, _ := fetch(t, receiptJSONText(`"0x1"`, quotedContract,
			transferLog(strings.ToLower(testContract)),
			mintLog(strings.ToLower(testContract), testWalletWord, word42, testGenesWord)))
		if err != nil || !found {
			t.Fatalf("Receipt: found %v, %v", found, err)
		}
		if !receipt.Success {
			t.Error("Success = false for status 0x1")
		}
		if receipt.TxHash != txHash || receipt.To != contract || receipt.BlockNumber != 16 {
			t.Errorf("Receipt = hash %s, to %s, block %d", receipt.TxHash, receipt.To, receipt.BlockNumber)
		}
		if len(receipt.Logs) != 2 || receipt.Logs[1].Address != contract || len(receipt.Logs[1].Topics) != 3 || len(receipt.Logs[1].Data) != 32 {
			t.Fatalf("Logs = %+v", receipt.Logs)
		}

		event, ok := FindFishMinted(receipt, contract, big.NewInt(42))
		if !ok {
			t.Fatal("FindFishMinted did not find the mint of token 42")
		}
		genes, _ := FormatGenes(event.Genes)
		if event.To != wallet || event.TokenID.Cmp(big.NewInt(42)) != 0 || genes != "0x"+testGenesWord {
			t.Errorf("event = to %s, token %s, genes %s", event.To, event.TokenID, genes)
		}
		if _, ok := FindFishMinted(receipt, contract, big.NewInt(43)); ok {
			t.Error("FindFishMinted found a mint of token 43 in a receipt that minted 42")
		}
	})

	t.Run("reverted transaction", func(t *testing.T) {
		receipt, found, err, _ := fetch(t, receiptJSONText(`"0x0"`, quotedContract))
		if err != nil || !found {
			t.Fatalf("Receipt: found %v, %v", found, err)
		}
		if receipt.Success {
			t.Fatal("Success = true for status 0x0")
		}
		if _, ok := FindFishMinted(receipt, contract, big.NewInt(42)); ok {
			t.Fatal("a reverted transaction has no events")
		}
	})

	t.Run("FishMinted from another contract is not ours", func(t *testing.T) {
		// A look-alike contract emits the same event for the same fish and
		// wallet. Only the emitting address tells it apart.
		impostor := strings.ToLower(otherWallet)
		receipt, found, err, _ := fetch(t, receiptJSONText(`"0x1"`, `"`+impostor+`"`,
			mintLog(impostor, testWalletWord, word42, testGenesWord)))
		if err != nil || !found || !receipt.Success {
			t.Fatalf("Receipt: %+v, found %v, %v", receipt, found, err)
		}
		if event, ok := FindFishMinted(receipt, contract, big.NewInt(42)); ok {
			t.Fatalf("accepted a FishMinted event emitted by %s: %+v", impostor, event)
		}
		if events := FishMintedEvents(receipt, contract); len(events) != 0 {
			t.Fatalf("FishMintedEvents = %+v, want none", events)
		}
		// Sanity: the event is well-formed; it is found when asked about the impostor.
		if _, ok := FindFishMinted(receipt, common.HexToAddress(otherWallet), big.NewInt(42)); !ok {
			t.Fatal("the impostor's event should be readable as the impostor's")
		}
	})

	t.Run("contract creation has no recipient", func(t *testing.T) {
		receipt, found, err, _ := fetch(t, receiptJSONText(`"0x1"`, `null`))
		if err != nil || !found {
			t.Fatalf("Receipt: found %v, %v", found, err)
		}
		if receipt.To != (common.Address{}) {
			t.Errorf("To = %s, want the zero address", receipt.To)
		}
	})

	malformed := map[string]string{
		"receipt of another transaction": strings.Replace(receiptJSONText(`"0x1"`, quotedContract), testTxHash, "0x"+strings.Repeat("11", 32), 1),
		"no transaction hash":            `{"status":"0x1","blockNumber":"0x10","to":` + quotedContract + `,"logs":[]}`,
		"no status (pre-Byzantium)":      `{"transactionHash":"` + testTxHash + `","root":"0x` + strings.Repeat("ab", 32) + `","blockNumber":"0x10","to":` + quotedContract + `,"logs":[]}`,
		"unknown status":                 receiptJSONText(`"0x2"`, quotedContract),
		"status as text":                 receiptJSONText(`"success"`, quotedContract),
		"no block number":                `{"transactionHash":"` + testTxHash + `","status":"0x1","to":` + quotedContract + `,"logs":[]}`,
		"unreadable recipient":           receiptJSONText(`"0x1"`, `"0x1234"`),
		"log with an unreadable address": receiptJSONText(`"0x1"`, quotedContract, mintLog("0x1234", testWalletWord, word42, testGenesWord)),
		"log with a short topic":         receiptJSONText(`"0x1"`, quotedContract, mintLog(strings.ToLower(testContract), testWalletWord[2:], word42, testGenesWord)),
		"log with odd-length data":       receiptJSONText(`"0x1"`, quotedContract, mintLog(strings.ToLower(testContract), testWalletWord, word42, testGenesWord[1:])),
		"an array":                       `[]`,
		"a string":                       `"0x1"`,
	}
	for name, result := range malformed {
		t.Run("malformed: "+name, func(t *testing.T) {
			receipt, found, err, _ := fetch(t, result)
			if err == nil {
				t.Fatalf("Receipt = %+v, found %v; want an error", receipt, found)
			}
			if found || receipt.Success {
				t.Errorf("on error Receipt must report nothing, got %+v, found %v", receipt, found)
			}
		})
	}

	t.Run("node error", func(t *testing.T) {
		node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
			replyError(w, call, `{"code":-32000,"message":"node is syncing"}`)
		})
		_, found, err := newReader(t, node).Receipt(context.Background(), txHash)
		var rpcErr *RPCError
		if !errors.As(err, &rpcErr) || found {
			t.Fatalf("Receipt = found %v, %v; want *RPCError", found, err)
		}
	})
}

func TestFishMintedEvents(t *testing.T) {
	contract := common.HexToAddress(testContract)
	impostor := common.HexToAddress(otherWallet)
	wallet := common.HexToAddress(testWallet)

	topic := func(hex string) common.Hash { return common.HexToHash("0x" + hex) }
	genes := common.FromHex("0x" + testGenesWord)
	mint := func(address common.Address, toWord string, tokenID int64) Log {
		return Log{
			Address: address,
			Topics:  []common.Hash{topic(wantTopicFishMinted), topic(toWord), common.BigToHash(big.NewInt(tokenID))},
			Data:    genes,
		}
	}

	good := mint(contract, testWalletWord, 42)
	second := mint(contract, otherWalletWord, 43)

	withTopics := func(topics ...common.Hash) Log { return Log{Address: contract, Topics: topics, Data: genes} }
	ignored := map[string]Log{
		"emitted by another contract":       mint(impostor, testWalletWord, 42),
		"emitted by the zero address":       mint(common.Address{}, testWalletWord, 42),
		"another event (Transfer)":          withTopics(topic("ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"), topic(testWalletWord), good.Topics[2]),
		"topic 0 missing":                   withTopics(),
		"an indexed topic missing":          withTopics(good.Topics[0], good.Topics[1]),
		"an extra topic":                    withTopics(good.Topics[0], good.Topics[1], good.Topics[2], good.Topics[2]),
		"recipient topic with dirty bytes":  withTopics(good.Topics[0], topic("01"+testWalletWord[2:]), good.Topics[2]),
		"data shorter than one word":        {Address: contract, Topics: good.Topics, Data: genes[:31]},
		"data longer than one word":         {Address: contract, Topics: good.Topics, Data: append(append([]byte{}, genes...), 0)},
		"no data":                           {Address: contract, Topics: good.Topics},
		"anonymous log with the topic last": withTopics(good.Topics[1], good.Topics[2], good.Topics[0]),
	}

	for name, log := range ignored {
		t.Run("ignores a log "+name, func(t *testing.T) {
			receipt := Receipt{Success: true, Logs: []Log{log}}
			if events := FishMintedEvents(receipt, contract); len(events) != 0 {
				t.Fatalf("FishMintedEvents = %+v, want none", events)
			}
			if event, ok := FindFishMinted(receipt, contract, big.NewInt(42)); ok {
				t.Fatalf("FindFishMinted = %+v, want nothing", event)
			}
		})
	}

	t.Run("returns our events in log order, among noise", func(t *testing.T) {
		receipt := Receipt{Success: true, Logs: []Log{
			ignored["emitted by another contract"],
			good,
			ignored["another event (Transfer)"],
			second,
		}}
		events := FishMintedEvents(receipt, contract)
		if len(events) != 2 {
			t.Fatalf("FishMintedEvents returned %d events, want 2: %+v", len(events), events)
		}
		if events[0].To != wallet || events[0].TokenID.Int64() != 42 || events[1].To != impostor || events[1].TokenID.Int64() != 43 {
			t.Errorf("events = %+v", events)
		}
		if events[0].Genes.Cmp(new(big.Int).SetBytes(genes)) != 0 {
			t.Errorf("genes = %x, want %x", events[0].Genes, genes)
		}

		event, ok := FindFishMinted(receipt, contract, big.NewInt(43))
		if !ok || event.To != impostor {
			t.Errorf("FindFishMinted(43) = %+v, %v", event, ok)
		}
		if _, ok := FindFishMinted(receipt, contract, big.NewInt(44)); ok {
			t.Error("FindFishMinted(44) found an event that is not there")
		}
		if _, ok := FindFishMinted(receipt, contract, nil); ok {
			t.Error("FindFishMinted(nil) found an event")
		}
	})

	t.Run("asking for the zero contract finds nothing", func(t *testing.T) {
		receipt := Receipt{Success: true, Logs: []Log{mint(common.Address{}, testWalletWord, 42)}}
		if events := FishMintedEvents(receipt, common.Address{}); len(events) != 0 {
			t.Fatalf("FishMintedEvents = %+v, want none", events)
		}
	})
}

func TestReaderStopsWhenTheContextIsCancelled(t *testing.T) {
	node := newFakeNode(t, func(w http.ResponseWriter, call nodeCall) {
		<-call.released
	})
	reader := newReader(t, node)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	if _, _, err := reader.OwnerOf(ctx, big.NewInt(42)); !errors.Is(err, context.Canceled) {
		t.Errorf("OwnerOf err = %v, want context.Canceled", err)
	}
	if _, err := reader.TokensOf(ctx, common.HexToAddress(testWallet)); !errors.Is(err, context.Canceled) {
		t.Errorf("TokensOf err = %v, want context.Canceled", err)
	}
	if _, _, err := reader.Receipt(ctx, common.HexToHash(testTxHash)); !errors.Is(err, context.Canceled) {
		t.Errorf("Receipt err = %v, want context.Canceled", err)
	}
}
