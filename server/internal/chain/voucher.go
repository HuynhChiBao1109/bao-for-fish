package chain

import (
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

// The EIP-712 constants of the BaoFish contract. They must match
// chain/contracts/BaoFish.sol character for character: one extra space in a
// type string changes its hash and every signature stops verifying.
const (
	DomainName        = "BaoFish"
	DomainVersion     = "1"
	DomainTypeString  = "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
	VoucherTypeString = "MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)"

	// SignatureLength is the size of a voucher signature: r (32) + s (32) + v (1).
	SignatureLength = 65
)

var (
	domainTypeHash  = keccak(DomainTypeString)
	voucherTypeHash = keccak(VoucherTypeString)
)

// ErrInvalidPrivateKey is returned when the minter key cannot be used. Its
// text never contains any part of the key.
var ErrInvalidPrivateKey = errors.New("chain: invalid minter private key")

// ErrInvalidSignature is returned by Recover for a signature the contract
// would reject.
var ErrInvalidSignature = errors.New("chain: invalid signature")

// Voucher is the contract's MintVoucher struct: the server's permission to
// mint one fish to one wallet before a deadline.
type Voucher struct {
	// To receives the NFT: the wallet of the keeper who asked.
	To common.Address
	// TokenID is the fish's id in the game database.
	TokenID *big.Int
	// Genes is the fish's 256-bit DNA.
	Genes *big.Int
	// Deadline is the Unix time in seconds after which the contract refuses the voucher.
	Deadline *big.Int
}

// NewVoucher builds a voucher from the game's own values: the keeper's wallet
// as text, the fish id, the genes as 0x + 64 hex and the moment it expires.
func NewVoucher(wallet string, fishID uint64, genesHex string, deadline time.Time) (Voucher, error) {
	to, err := ParseAddress(wallet)
	if err != nil {
		return Voucher{}, err
	}
	genes, err := ParseGenes(genesHex)
	if err != nil {
		return Voucher{}, err
	}
	if fishID == 0 {
		return Voucher{}, errors.New("chain: a voucher needs a fish id")
	}
	if deadline.Unix() <= 0 {
		return Voucher{}, errors.New("chain: a voucher needs a deadline")
	}
	return Voucher{
		To:       to,
		TokenID:  new(big.Int).SetUint64(fishID),
		Genes:    genes,
		Deadline: big.NewInt(deadline.Unix()),
	}, nil
}

// VoucherPayload is a voucher as the API returns it (`MintVoucher` in
// client/src/api/types.ts). The uint256 values are decimal strings because a
// JSON number cannot hold 256 bits; `to` is the lower-case 0x address, the
// form the game uses for wallets everywhere else.
type VoucherPayload struct {
	To       string `json:"to"`
	TokenID  string `json:"token_id"`
	Genes    string `json:"genes"`
	Deadline string `json:"deadline"`
}

// Payload renders the voucher for the API.
func (v Voucher) Payload() (VoucherPayload, error) {
	if _, err := StructHash(v); err != nil {
		return VoucherPayload{}, err
	}
	return VoucherPayload{
		To:       AddressHex(v.To),
		TokenID:  v.TokenID.String(),
		Genes:    v.Genes.String(),
		Deadline: v.Deadline.String(),
	}, nil
}

// DomainSeparator is the EIP-712 domain hash of a BaoFish contract:
//
//	keccak256(abi.encode(domainTypeHash, keccak256("BaoFish"), keccak256("1"), chainId, verifyingContract))
//
// It ties a signature to one contract on one chain.
func DomainSeparator(chainID *big.Int, verifyingContract common.Address) (common.Hash, error) {
	chainWord, err := uint256Word("chain id", chainID)
	if err != nil {
		return common.Hash{}, err
	}
	return crypto.Keccak256Hash(join(
		domainTypeHash,
		keccak(DomainName),
		keccak(DomainVersion),
		chainWord,
		addressWord(verifyingContract),
	)), nil
}

// StructHash is the EIP-712 hash of the voucher itself:
//
//	keccak256(abi.encode(voucherTypeHash, to, tokenId, genes, deadline))
func StructHash(v Voucher) (common.Hash, error) {
	tokenID, err := uint256Word("token id", v.TokenID)
	if err != nil {
		return common.Hash{}, err
	}
	genes, err := uint256Word("genes", v.Genes)
	if err != nil {
		return common.Hash{}, err
	}
	deadline, err := uint256Word("deadline", v.Deadline)
	if err != nil {
		return common.Hash{}, err
	}
	return crypto.Keccak256Hash(join(
		voucherTypeHash,
		addressWord(v.To),
		tokenID,
		genes,
		deadline,
	)), nil
}

// Digest is the 32-byte value that is actually signed:
//
//	keccak256(0x19 0x01 ‖ domainSeparator ‖ structHash)
func Digest(domainSeparator, structHash common.Hash) common.Hash {
	return crypto.Keccak256Hash([]byte{0x19, 0x01}, domainSeparator[:], structHash[:])
}

// VoucherDigest hashes a voucher for one contract on one chain. It equals
// what the contract's hashVoucher() returns.
func VoucherDigest(v Voucher, chainID *big.Int, verifyingContract common.Address) (common.Hash, error) {
	domainSeparator, err := DomainSeparator(chainID, verifyingContract)
	if err != nil {
		return common.Hash{}, err
	}
	structHash, err := StructHash(v)
	if err != nil {
		return common.Hash{}, err
	}
	return Digest(domainSeparator, structHash), nil
}

// Signer signs mint vouchers with the minter key for one contract on one chain.
// It is safe for concurrent use.
type Signer struct {
	address         common.Address
	chainID         *big.Int
	contract        common.Address
	domainSeparator common.Hash
	// sign closes over the private key, so the key is not a field of the
	// struct and cannot end up in a log line that prints the Signer.
	sign func(digest []byte) ([]byte, error)
}

// NewSigner builds a Signer.
//
// privateKeyHex is the minter key as 64 hex characters, with or without 0x.
// chainID must be positive and contractAddress a valid, non-zero address
// (see ParseAddress). Errors never contain any part of the key.
func NewSigner(privateKeyHex string, chainID *big.Int, contractAddress string) (*Signer, error) {
	digits := strings.TrimSpace(privateKeyHex)
	if strings.HasPrefix(digits, "0x") || strings.HasPrefix(digits, "0X") {
		digits = digits[2:]
	}
	if len(digits) != 64 {
		return nil, fmt.Errorf("%w: want 64 hex characters, with or without 0x", ErrInvalidPrivateKey)
	}
	raw, err := hex.DecodeString(digits)
	if err != nil {
		// The decoder's own error quotes the offending character; do not pass it on.
		return nil, fmt.Errorf("%w: want 64 hex characters, with or without 0x", ErrInvalidPrivateKey)
	}
	key, err := crypto.ToECDSA(raw)
	for i := range raw {
		raw[i] = 0
	}
	if err != nil {
		return nil, fmt.Errorf("%w: not a secp256k1 key", ErrInvalidPrivateKey)
	}

	if chainID == nil || chainID.Sign() <= 0 {
		return nil, errors.New("chain: the chain id must be a positive number")
	}
	contract, err := ParseAddress(contractAddress)
	if err != nil {
		return nil, fmt.Errorf("contract address: %w", err)
	}
	domainSeparator, err := DomainSeparator(chainID, contract)
	if err != nil {
		return nil, err
	}

	return &Signer{
		address:         crypto.PubkeyToAddress(key.PublicKey),
		chainID:         new(big.Int).Set(chainID),
		contract:        contract,
		domainSeparator: domainSeparator,
		sign: func(digest []byte) ([]byte, error) {
			return crypto.Sign(digest, key)
		},
	}, nil
}

// Address is the minter's address: the account that must hold MINTER_ROLE on
// the contract.
func (s *Signer) Address() common.Address { return s.address }

// ChainID is the chain the vouchers are valid on.
func (s *Signer) ChainID() *big.Int { return new(big.Int).Set(s.chainID) }

// Contract is the BaoFish contract the vouchers are valid for.
func (s *Signer) Contract() common.Address { return s.contract }

// String describes the Signer without the key.
func (s *Signer) String() string {
	return fmt.Sprintf("chain.Signer{minter %s, chain %s, contract %s}", AddressHex(s.address), s.chainID, AddressHex(s.contract))
}

// Digest is the value Sign signs for a voucher.
func (s *Signer) Digest(v Voucher) (common.Hash, error) {
	structHash, err := StructHash(v)
	if err != nil {
		return common.Hash{}, err
	}
	return Digest(s.domainSeparator, structHash), nil
}

// Sign returns the 65-byte signature r ‖ s ‖ v of the voucher, with v equal
// to 27 or 28 as the contract requires.
func (s *Signer) Sign(v Voucher) ([]byte, error) {
	if v.To == (common.Address{}) {
		return nil, errors.New("chain: a voucher needs a receiving wallet")
	}
	digest, err := s.Digest(v)
	if err != nil {
		return nil, err
	}
	signature, err := s.sign(digest[:])
	if err != nil {
		return nil, errors.New("chain: signing the voucher failed")
	}
	if len(signature) != SignatureLength || signature[SignatureLength-1] > 1 {
		return nil, errors.New("chain: signing the voucher produced an unexpected signature")
	}
	// go-ethereum returns the recovery id as 0 or 1. The contract (OpenZeppelin
	// ECDSA) only accepts 27 or 28 and answers InvalidSigner otherwise.
	signature[SignatureLength-1] += 27

	// Never hand out a signature that would not verify on-chain.
	signer, err := Recover(digest, signature)
	if err != nil || signer != s.address {
		return nil, errors.New("chain: the voucher signature does not recover to the minter")
	}
	return signature, nil
}

// secp256k1HalfOrder is n/2. A signature with s above it is the malleable
// twin of a valid one and OpenZeppelin's ECDSA rejects it.
var secp256k1HalfOrder = new(big.Int).Rsh(crypto.S256().Params().N, 1)

// Recover returns the address that signed digest. It applies the contract's
// rules: 65 bytes, v equal to 27 or 28, and s in the lower half of the curve
// order. Errors wrap ErrInvalidSignature.
func Recover(digest common.Hash, signature []byte) (common.Address, error) {
	if len(signature) != SignatureLength {
		return common.Address{}, fmt.Errorf("%w: want %d bytes, got %d", ErrInvalidSignature, SignatureLength, len(signature))
	}
	v := signature[SignatureLength-1]
	if v != 27 && v != 28 {
		return common.Address{}, fmt.Errorf("%w: v must be 27 or 28, got %d", ErrInvalidSignature, v)
	}
	r := new(big.Int).SetBytes(signature[:32])
	sValue := new(big.Int).SetBytes(signature[32:64])
	if r.Sign() == 0 || sValue.Sign() == 0 || sValue.Cmp(secp256k1HalfOrder) > 0 {
		return common.Address{}, fmt.Errorf("%w: r or s is out of range", ErrInvalidSignature)
	}

	normalized := make([]byte, SignatureLength)
	copy(normalized, signature)
	normalized[SignatureLength-1] = v - 27
	publicKey, err := crypto.SigToPub(digest[:], normalized)
	if err != nil {
		return common.Address{}, fmt.Errorf("%w: no public key can be recovered", ErrInvalidSignature)
	}
	return crypto.PubkeyToAddress(*publicKey), nil
}
