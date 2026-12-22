package chain

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
)

// DefaultMaxTokens is how many tokens TokensOf is willing to list for one
// wallet: every token costs one RPC call.
const DefaultMaxTokens = 500

var (
	// ErrTooManyTokens is returned by TokensOf for a wallet holding more
	// tokens than the reader's limit.
	ErrTooManyTokens = errors.New("chain: wallet holds too many tokens to list")
	// ErrTokensChanged is returned by TokensOf when the wallet's tokens moved
	// while they were being listed. Listing again gives a clean answer.
	ErrTokensChanged = errors.New("chain: the wallet's tokens changed while listing them")
)

// Function selectors, custom-error selectors and event topics of BaoFish,
// derived from their Solidity signatures.
var (
	selectorOwnerOf             = selector("ownerOf(uint256)")
	selectorBalanceOf           = selector("balanceOf(address)")
	selectorTokenOfOwnerByIndex = selector("tokenOfOwnerByIndex(address,uint256)")
	selectorGenesOf             = selector("genesOf(uint256)")
	selectorHasRole             = selector("hasRole(bytes32,address)")

	errorNonexistentToken = selector("ERC721NonexistentToken(uint256)")
	errorOutOfBoundsIndex = selector("ERC721OutOfBoundsIndex(address,uint256)")

	minterRole      = keccak("MINTER_ROLE")
	topicFishMinted = keccak("FishMinted(address,uint256,uint256)")
)

func selector(signature string) [4]byte {
	hash := keccak(signature)
	return [4]byte(hash[:4])
}

// Reader reads one BaoFish contract. Services depend on this interface so
// they can be tested with a fake; HTTPReader is the real implementation.
type Reader interface {
	// Contract is the address of the BaoFish contract being read.
	Contract() common.Address
	// ChainID asks the node which chain it serves.
	ChainID(ctx context.Context) (*big.Int, error)
	// OwnerOf returns who owns a token. A token that was never minted is
	// reported as exists == false with a nil error.
	OwnerOf(ctx context.Context, tokenID *big.Int) (owner common.Address, exists bool, err error)
	// BalanceOf returns how many tokens a wallet holds.
	BalanceOf(ctx context.Context, owner common.Address) (*big.Int, error)
	// TokenOfOwnerByIndex returns the wallet's index-th token (0-based).
	TokenOfOwnerByIndex(ctx context.Context, owner common.Address, index *big.Int) (*big.Int, error)
	// TokensOf lists every token a wallet holds, in the contract's order.
	TokensOf(ctx context.Context, owner common.Address) ([]*big.Int, error)
	// GenesOf returns the genes stored for a token; 0 if it was never minted.
	GenesOf(ctx context.Context, tokenID *big.Int) (*big.Int, error)
	// HasMinterRole reports whether an account may sign mint vouchers.
	HasMinterRole(ctx context.Context, account common.Address) (bool, error)
	// Receipt returns the receipt of a transaction. found is false, with a nil
	// error, while the transaction is not in a block (or unknown to the node).
	Receipt(ctx context.Context, txHash common.Hash) (receipt Receipt, found bool, err error)
}

// Receipt is the outcome of a mined transaction.
type Receipt struct {
	TxHash common.Hash
	// Success is true when the transaction ran to the end (status 0x1) and
	// false when it reverted (status 0x0).
	Success bool
	// To is the address the transaction was sent to: normally the contract,
	// but possibly a relayer. The zero address for a contract creation.
	To          common.Address
	BlockNumber uint64
	Logs        []Log
}

// Log is one event emitted during a transaction.
type Log struct {
	// Address is the contract that emitted the event.
	Address common.Address
	Topics  []common.Hash
	Data    []byte
}

// MintEvent is a decoded FishMinted(address indexed to, uint256 indexed tokenId, uint256 genes).
type MintEvent struct {
	To      common.Address
	TokenID *big.Int
	Genes   *big.Int
}

// FishMintedEvents returns every FishMinted event in the receipt that was
// emitted by contract, in log order. Events with the same signature from any
// other address are ignored: anyone can deploy a contract that emits them.
func FishMintedEvents(receipt Receipt, contract common.Address) []MintEvent {
	var events []MintEvent
	if contract == (common.Address{}) {
		return events
	}
	for _, log := range receipt.Logs {
		if log.Address != contract {
			continue
		}
		if len(log.Topics) != 3 || log.Topics[0] != topicFishMinted || len(log.Data) != 32 {
			continue
		}
		to, ok := wordAddress(log.Topics[1])
		if !ok {
			continue
		}
		events = append(events, MintEvent{
			To:      to,
			TokenID: new(big.Int).SetBytes(log.Topics[2][:]),
			Genes:   new(big.Int).SetBytes(log.Data),
		})
	}
	return events
}

// FindFishMinted returns the FishMinted event for tokenID emitted by contract
// in the receipt. A token is minted at most once, so there is at most one.
func FindFishMinted(receipt Receipt, contract common.Address, tokenID *big.Int) (MintEvent, bool) {
	if tokenID == nil {
		return MintEvent{}, false
	}
	for _, event := range FishMintedEvents(receipt, contract) {
		if event.TokenID.Cmp(tokenID) == 0 {
			return event, true
		}
	}
	return MintEvent{}, false
}

// HTTPReader reads a BaoFish contract through a JSON-RPC node. It is safe for
// concurrent use.
type HTTPReader struct {
	rpc      *RPCClient
	contract common.Address
	// MaxTokens caps TokensOf; zero or less means DefaultMaxTokens. Set it
	// before the reader is shared between goroutines.
	MaxTokens int
}

var _ Reader = (*HTTPReader)(nil)

// NewHTTPReader builds a reader for the contract at contractAddress
// (validated by ParseAddress).
func NewHTTPReader(rpc *RPCClient, contractAddress string) (*HTTPReader, error) {
	if rpc == nil {
		return nil, errors.New("chain: a reader needs an RPC client")
	}
	contract, err := ParseAddress(contractAddress)
	if err != nil {
		return nil, fmt.Errorf("contract address: %w", err)
	}
	return &HTTPReader{rpc: rpc, contract: contract}, nil
}

// Contract implements Reader.
func (r *HTTPReader) Contract() common.Address { return r.contract }

// ChainID implements Reader with eth_chainId.
func (r *HTTPReader) ChainID(ctx context.Context) (*big.Int, error) {
	var text string
	if err := r.rpc.Call(ctx, &text, "eth_chainId"); err != nil {
		return nil, err
	}
	chainID, err := parseQuantity(text)
	if err != nil {
		return nil, fmt.Errorf("chain: eth_chainId: %w", err)
	}
	return chainID, nil
}

// OwnerOf implements Reader with ownerOf(uint256).
//
// The contract reverts with ERC721NonexistentToken(tokenId) for a token that
// was never minted; only that exact revert means exists == false. Any other
// failure is an error, so a broken node is never mistaken for "not minted".
func (r *HTTPReader) OwnerOf(ctx context.Context, tokenID *big.Int) (common.Address, bool, error) {
	tokenWord, err := uint256Word("token id", tokenID)
	if err != nil {
		return common.Address{}, false, err
	}
	out, err := r.call(ctx, "ownerOf", selectorOwnerOf, tokenWord)
	if err != nil {
		if revert, ok := revertOf(err, errorNonexistentToken); ok && bytes.Equal(revert, tokenWord[:]) {
			return common.Address{}, false, nil
		}
		return common.Address{}, false, err
	}
	word, err := singleWord("ownerOf", out)
	if err != nil {
		return common.Address{}, false, err
	}
	owner, ok := wordAddress(word)
	if !ok || owner == (common.Address{}) {
		return common.Address{}, false, errors.New("chain: ownerOf: the node returned something that is not an owner address")
	}
	return owner, true, nil
}

// BalanceOf implements Reader with balanceOf(address).
func (r *HTTPReader) BalanceOf(ctx context.Context, owner common.Address) (*big.Int, error) {
	if owner == (common.Address{}) {
		return nil, fmt.Errorf("balanceOf: %w: the zero address", ErrInvalidAddress)
	}
	out, err := r.call(ctx, "balanceOf", selectorBalanceOf, addressWord(owner))
	if err != nil {
		return nil, err
	}
	word, err := singleWord("balanceOf", out)
	if err != nil {
		return nil, err
	}
	return new(big.Int).SetBytes(word[:]), nil
}

// TokenOfOwnerByIndex implements Reader with tokenOfOwnerByIndex(address,uint256).
func (r *HTTPReader) TokenOfOwnerByIndex(ctx context.Context, owner common.Address, index *big.Int) (*big.Int, error) {
	if owner == (common.Address{}) {
		return nil, fmt.Errorf("tokenOfOwnerByIndex: %w: the zero address", ErrInvalidAddress)
	}
	indexWord, err := uint256Word("index", index)
	if err != nil {
		return nil, err
	}
	out, err := r.call(ctx, "tokenOfOwnerByIndex", selectorTokenOfOwnerByIndex, addressWord(owner), indexWord)
	if err != nil {
		return nil, err
	}
	word, err := singleWord("tokenOfOwnerByIndex", out)
	if err != nil {
		return nil, err
	}
	return new(big.Int).SetBytes(word[:]), nil
}

// TokensOf implements Reader: balanceOf, then one tokenOfOwnerByIndex per
// token (n + 1 calls for n tokens).
//
// It returns an error wrapping ErrTooManyTokens, before listing anything,
// when the wallet holds more than MaxTokens. The calls are not atomic: if a
// transfer lands in between, the listing can go out of bounds or repeat a
// token, which is reported as ErrTokensChanged rather than returned as fact.
func (r *HTTPReader) TokensOf(ctx context.Context, owner common.Address) ([]*big.Int, error) {
	balance, err := r.BalanceOf(ctx, owner)
	if err != nil {
		return nil, err
	}
	limit := r.MaxTokens
	if limit <= 0 {
		limit = DefaultMaxTokens
	}
	if balance.Cmp(big.NewInt(int64(limit))) > 0 {
		return nil, fmt.Errorf("%w: it holds %s, the limit is %d", ErrTooManyTokens, balance, limit)
	}

	count := int(balance.Int64())
	tokens := make([]*big.Int, 0, count)
	seen := make(map[string]bool, count)
	for i := 0; i < count; i++ {
		token, err := r.TokenOfOwnerByIndex(ctx, owner, big.NewInt(int64(i)))
		if err != nil {
			if _, outOfBounds := revertOf(err, errorOutOfBoundsIndex); outOfBounds {
				return nil, ErrTokensChanged
			}
			return nil, err
		}
		if seen[token.String()] {
			return nil, ErrTokensChanged
		}
		seen[token.String()] = true
		tokens = append(tokens, token)
	}
	return tokens, nil
}

// GenesOf implements Reader with genesOf(uint256).
func (r *HTTPReader) GenesOf(ctx context.Context, tokenID *big.Int) (*big.Int, error) {
	tokenWord, err := uint256Word("token id", tokenID)
	if err != nil {
		return nil, err
	}
	out, err := r.call(ctx, "genesOf", selectorGenesOf, tokenWord)
	if err != nil {
		return nil, err
	}
	word, err := singleWord("genesOf", out)
	if err != nil {
		return nil, err
	}
	return new(big.Int).SetBytes(word[:]), nil
}

// HasMinterRole implements Reader with hasRole(MINTER_ROLE, account), where
// MINTER_ROLE is keccak256("MINTER_ROLE").
func (r *HTTPReader) HasMinterRole(ctx context.Context, account common.Address) (bool, error) {
	if account == (common.Address{}) {
		return false, fmt.Errorf("hasRole: %w: the zero address", ErrInvalidAddress)
	}
	out, err := r.call(ctx, "hasRole", selectorHasRole, minterRole, addressWord(account))
	if err != nil {
		return false, err
	}
	word, err := singleWord("hasRole", out)
	if err != nil {
		return false, err
	}
	var yes, no [32]byte
	yes[31] = 1
	switch word {
	case yes:
		return true, nil
	case no:
		return false, nil
	}
	return false, errors.New("chain: hasRole: the node returned something that is not a boolean")
}

// Receipt implements Reader with eth_getTransactionReceipt.
func (r *HTTPReader) Receipt(ctx context.Context, txHash common.Hash) (Receipt, bool, error) {
	if txHash == (common.Hash{}) {
		return Receipt{}, false, fmt.Errorf("%w: the zero hash", ErrInvalidTxHash)
	}
	var raw json.RawMessage
	if err := r.rpc.Call(ctx, &raw, "eth_getTransactionReceipt", txHash.Hex()); err != nil {
		return Receipt{}, false, err
	}
	if len(raw) == 0 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return Receipt{}, false, nil
	}
	receipt, err := decodeReceipt(raw, txHash)
	if err != nil {
		return Receipt{}, false, fmt.Errorf("chain: eth_getTransactionReceipt: %w", err)
	}
	return receipt, true, nil
}

type receiptJSON struct {
	TransactionHash *string   `json:"transactionHash"`
	Status          *string   `json:"status"`
	To              *string   `json:"to"`
	BlockNumber     *string   `json:"blockNumber"`
	Logs            []logJSON `json:"logs"`
}

type logJSON struct {
	Address string   `json:"address"`
	Topics  []string `json:"topics"`
	Data    string   `json:"data"`
}

func decodeReceipt(raw json.RawMessage, txHash common.Hash) (Receipt, error) {
	var in receiptJSON
	if err := json.Unmarshal(raw, &in); err != nil {
		return Receipt{}, fmt.Errorf("unexpected receipt: %w", err)
	}
	if in.TransactionHash == nil || !hash32Pattern.MatchString(*in.TransactionHash) || common.HexToHash(*in.TransactionHash) != txHash {
		return Receipt{}, errors.New("the node returned the receipt of another transaction")
	}
	receipt := Receipt{TxHash: txHash}

	if in.Status == nil {
		return Receipt{}, errors.New("the receipt has no status")
	}
	status, err := parseQuantity(*in.Status)
	if err != nil || !status.IsUint64() || status.Uint64() > 1 {
		return Receipt{}, errors.New("the receipt has an unknown status")
	}
	receipt.Success = status.Uint64() == 1

	if in.BlockNumber == nil {
		return Receipt{}, errors.New("the receipt has no block number")
	}
	blockNumber, err := parseQuantity(*in.BlockNumber)
	if err != nil || !blockNumber.IsUint64() {
		return Receipt{}, errors.New("the receipt has an unreadable block number")
	}
	receipt.BlockNumber = blockNumber.Uint64()

	if in.To != nil {
		if !addressPattern.MatchString(*in.To) {
			return Receipt{}, errors.New("the receipt has an unreadable recipient")
		}
		receipt.To = common.HexToAddress(*in.To)
	}

	receipt.Logs = make([]Log, 0, len(in.Logs))
	for i, item := range in.Logs {
		if !addressPattern.MatchString(item.Address) {
			return Receipt{}, fmt.Errorf("log %d has an unreadable address", i)
		}
		log := Log{Address: common.HexToAddress(item.Address), Topics: make([]common.Hash, 0, len(item.Topics))}
		for _, topic := range item.Topics {
			if !hash32Pattern.MatchString(topic) {
				return Receipt{}, fmt.Errorf("log %d has an unreadable topic", i)
			}
			log.Topics = append(log.Topics, common.HexToHash(topic))
		}
		data, err := hexutil.Decode(item.Data)
		if err != nil {
			return Receipt{}, fmt.Errorf("log %d has unreadable data", i)
		}
		log.Data = data
		receipt.Logs = append(receipt.Logs, log)
	}
	return receipt, nil
}

// call runs eth_call against the contract at the latest block and returns
// the raw return data.
func (r *HTTPReader) call(ctx context.Context, name string, method [4]byte, arguments ...[32]byte) ([]byte, error) {
	calldata := append(method[:], join(arguments...)...)
	request := map[string]string{
		"to":   AddressHex(r.contract),
		"data": hexutil.Encode(calldata),
	}
	var text string
	if err := r.rpc.Call(ctx, &text, "eth_call", request, "latest"); err != nil {
		return nil, err
	}
	out, err := hexutil.Decode(text)
	if err != nil {
		return nil, fmt.Errorf("chain: %s: the node returned something that is not hex data", name)
	}
	return out, nil
}

// revertOf reports whether err is a contract revert with the given custom
// error, and returns the error's ABI-encoded arguments.
func revertOf(err error, customError [4]byte) (arguments []byte, ok bool) {
	var rpcErr *RPCError
	if !errors.As(err, &rpcErr) {
		return nil, false
	}
	data, ok := rpcErr.RevertData()
	if !ok || len(data) < 4 || !bytes.Equal(data[:4], customError[:]) {
		return nil, false
	}
	return data[4:], true
}

// singleWord checks that a call returned exactly one 32-byte value.
func singleWord(name string, out []byte) ([32]byte, error) {
	var word [32]byte
	if len(out) == 0 {
		return word, fmt.Errorf("chain: %s: the node returned no data; there is no BaoFish contract at this address on this network", name)
	}
	if len(out) != 32 {
		return word, fmt.Errorf("chain: %s: expected 32 bytes, got %d", name, len(out))
	}
	copy(word[:], out)
	return word, nil
}

// wordAddress reads an ABI-encoded address: 12 zero bytes, then the address.
func wordAddress(word [32]byte) (common.Address, bool) {
	for _, b := range word[:12] {
		if b != 0 {
			return common.Address{}, false
		}
	}
	return common.BytesToAddress(word[12:]), true
}

// parseQuantity reads a JSON-RPC quantity (0x-prefixed hex, at most 256
// bits). Unlike a strict decoder it tolerates leading zeros, which some
// nodes send.
func parseQuantity(text string) (*big.Int, error) {
	digits, found := strings.CutPrefix(strings.TrimSpace(text), "0x")
	if !found || digits == "" || len(digits) > 64 || strings.Trim(digits, "0123456789abcdefABCDEF") != "" {
		return nil, errors.New("the node returned something that is not a hex number")
	}
	value, ok := new(big.Int).SetString(digits, 16)
	if !ok {
		return nil, errors.New("the node returned something that is not a hex number")
	}
	return value, nil
}
