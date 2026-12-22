// Package chain is the game server's link to the BaoFish ERC-721 contract.
//
// It does three independent things:
//
//   - voucher.go signs EIP-712 mint vouchers with the minter key ("lazy mint");
//   - rpc.go and erc721.go read ownership, genes and receipts from a node over
//     plain JSON-RPC;
//   - metadata.go and svg.go render the token metadata and image that wallets
//     and marketplaces ask for.
//
// The package imports nothing else from the server, so it can be built and
// tested on its own. It never sends a transaction: the keeper's wallet does.
package chain

import (
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strings"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

var (
	// ErrInvalidAddress is returned for text that is not a usable 0x address.
	ErrInvalidAddress = errors.New("chain: invalid address")
	// ErrInvalidTxHash is returned for text that is not a transaction hash.
	ErrInvalidTxHash = errors.New("chain: invalid transaction hash")
	// ErrInvalidGenes is returned for genes that are not 0x + 64 hex characters.
	ErrInvalidGenes = errors.New("chain: invalid genes")
)

var (
	addressPattern = regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)
	hash32Pattern  = regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`)
)

// ParseAddress reads a 0x-prefixed 20-byte address.
//
// It accepts all-lower-case and all-upper-case hex. Mixed case is accepted
// only when it is a correct EIP-55 checksum, so a mistyped address in the
// configuration is caught instead of silently pointing somewhere else.
// The zero address is rejected: nothing in this package has a use for it.
//
// Errors wrap ErrInvalidAddress and never repeat the input.
func ParseAddress(value string) (common.Address, error) {
	value = strings.TrimSpace(value)
	if !addressPattern.MatchString(value) {
		return common.Address{}, fmt.Errorf("%w: want 0x followed by 40 hex characters", ErrInvalidAddress)
	}
	address := common.HexToAddress(value)
	digits := value[2:]
	mixedCase := digits != strings.ToLower(digits) && digits != strings.ToUpper(digits)
	if mixedCase && address.Hex() != value {
		return common.Address{}, fmt.Errorf("%w: the capital letters do not match the EIP-55 checksum", ErrInvalidAddress)
	}
	if address == (common.Address{}) {
		return common.Address{}, fmt.Errorf("%w: the zero address", ErrInvalidAddress)
	}
	return address, nil
}

// AddressHex is the form the game stores and compares addresses in:
// 0x followed by 40 lower-case hex characters.
func AddressHex(address common.Address) string {
	return strings.ToLower(address.Hex())
}

// ParseTxHash reads a transaction hash: 0x followed by 64 hex characters.
// Errors wrap ErrInvalidTxHash and never repeat the input.
func ParseTxHash(value string) (common.Hash, error) {
	value = strings.TrimSpace(value)
	if !hash32Pattern.MatchString(value) {
		return common.Hash{}, fmt.Errorf("%w: want 0x followed by 64 hex characters", ErrInvalidTxHash)
	}
	return common.HexToHash(value), nil
}

// ParseGenes turns the game's genes text (0x followed by 64 hex characters)
// into the uint256 the contract stores. Errors wrap ErrInvalidGenes.
func ParseGenes(genesHex string) (*big.Int, error) {
	genesHex = strings.TrimSpace(genesHex)
	if !hash32Pattern.MatchString(genesHex) {
		return nil, fmt.Errorf("%w: want 0x followed by 64 hex characters", ErrInvalidGenes)
	}
	return new(big.Int).SetBytes(common.FromHex(genesHex)), nil
}

// FormatGenes is the reverse of ParseGenes: an on-chain genes value as the
// game's text form, 0x followed by 64 lower-case hex characters.
func FormatGenes(genes *big.Int) (string, error) {
	word, err := uint256Word("genes", genes)
	if err != nil {
		return "", err
	}
	return "0x" + common.Bytes2Hex(word[:]), nil
}

// keccak hashes text, the way Solidity's keccak256("...") does.
func keccak(text string) common.Hash {
	return crypto.Keccak256Hash([]byte(text))
}

// uint256Word is abi.encode of one uint256: 32 bytes, big-endian. It refuses
// values Solidity could not hold instead of silently truncating them.
func uint256Word(name string, value *big.Int) ([32]byte, error) {
	var word [32]byte
	if value == nil {
		return word, fmt.Errorf("chain: %s is missing", name)
	}
	if value.Sign() < 0 || value.BitLen() > 256 {
		return word, fmt.Errorf("chain: %s does not fit in a uint256", name)
	}
	value.FillBytes(word[:])
	return word, nil
}

// addressWord is abi.encode of one address: 12 zero bytes, then the address.
func addressWord(address common.Address) [32]byte {
	var word [32]byte
	copy(word[12:], address[:])
	return word
}

// join concatenates 32-byte words.
func join(words ...[32]byte) []byte {
	out := make([]byte, 0, 32*len(words))
	for _, word := range words {
		out = append(out, word[:]...)
	}
	return out
}
