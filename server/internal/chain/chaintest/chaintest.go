// Package chaintest is an in-memory stand-in for a BaoFish contract and the
// node in front of it, for tests of the code that mints and syncs fish.
//
// It applies the rules of contracts/BaoFish.sol that the game depends on: a
// voucher mints only with a signature of a minter, before its deadline, and
// only once per token id; minting emits FishMinted; tokens are listed per
// owner the way ERC721Enumerable lists them. It is not an EVM: anything else
// the contract does is left out.
package chaintest

import (
	"context"
	"errors"
	"math/big"
	"sync"
	"time"

	"server/internal/chain"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
)

// Hardhat's well-known test accounts (mnemonic "test test test test test
// test test test test test test junk"). They are public: never use them for
// anything but a local chain or a test.
const (
	// MinterKey is account #1, the minter of a local deployment.
	MinterKey     = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
	MinterAddress = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
	// ContractAddress is where a fresh local node deploys BaoFish.
	ContractAddress = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
	// ChainID is the chain id of a local Hardhat node.
	ChainID = 31337
)

var topicFishMinted = crypto.Keccak256Hash([]byte("FishMinted(address,uint256,uint256)"))

// Contract is the fake. The zero value is not usable; call New. It is safe
// for concurrent use.
type Contract struct {
	mu       sync.Mutex
	address  common.Address
	chainID  *big.Int
	minters  map[common.Address]bool
	owners   map[uint64]common.Address
	genes    map[uint64]*big.Int
	held     map[common.Address][]uint64 // per owner, in ERC721Enumerable order
	receipts map[common.Hash]*chain.Receipt
	block    uint64
	nonce    uint64

	// Fail, when set, is returned by every read: the node is down.
	Fail error
	// Stale hides the tokens listed here from OwnerOf, the way a node that
	// is a block behind does right after a mint.
	Stale map[uint64]bool
	// BeforeRead, when set, runs before every read with the name of the
	// method ("OwnerOf", "TokensOf", …). A test uses it to change the chain
	// or the database in the middle of a flow, or to wait.
	BeforeRead func(ctx context.Context, method string)
	// Calls counts the reads by method name.
	Calls map[string]int
	// TokensErr, when set, is returned by TokensOf that many times before
	// the real answer.
	TokensErr      error
	TokensErrTimes int
}

// New builds an empty contract at ContractAddress on chain ChainID with
// MinterAddress as its only minter.
func New() *Contract {
	return &Contract{
		address:  common.HexToAddress(ContractAddress),
		chainID:  big.NewInt(ChainID),
		minters:  map[common.Address]bool{common.HexToAddress(MinterAddress): true},
		owners:   map[uint64]common.Address{},
		genes:    map[uint64]*big.Int{},
		held:     map[common.Address][]uint64{},
		receipts: map[common.Hash]*chain.Receipt{},
		Stale:    map[uint64]bool{},
		Calls:    map[string]int{},
	}
}

// SetChainID makes the node report another chain.
func (c *Contract) SetChainID(id int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.chainID = big.NewInt(id)
}

// RevokeMinter takes MINTER_ROLE away from an account.
func (c *Contract) RevokeMinter(account common.Address) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.minters, account)
}

// Voucher is a mint voucher as the API hands it to a wallet: the fields of
// dto.MintVoucherResult that mintWithVoucher needs.
type Voucher struct {
	To, TokenID, Genes, Deadline string
	Signature                    string
}

// MintWithVoucher plays the keeper's wallet sending mintWithVoucher at time
// now. It returns the transaction hash and whether the contract accepted
// the voucher; a refused voucher still leaves a mined, reverted transaction.
func (c *Contract) MintWithVoucher(voucher Voucher, now time.Time) (common.Hash, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	to := common.HexToAddress(voucher.To)
	tokenID, okID := new(big.Int).SetString(voucher.TokenID, 10)
	genes, okGenes := new(big.Int).SetString(voucher.Genes, 10)
	deadline, okDeadline := new(big.Int).SetString(voucher.Deadline, 10)
	signature, err := hexutil.Decode(voucher.Signature)
	if !okID || !okGenes || !okDeadline || err != nil || !tokenID.IsUint64() {
		return c.revert(), false
	}

	// The contract's checks, in its order: deadline, signer, then _safeMint.
	if big.NewInt(now.Unix()).Cmp(deadline) > 0 {
		return c.revert(), false
	}
	digest, err := chain.VoucherDigest(chain.Voucher{To: to, TokenID: tokenID, Genes: genes, Deadline: deadline}, c.chainID, c.address)
	if err != nil {
		return c.revert(), false
	}
	signer, err := chain.Recover(digest, signature)
	if err != nil || !c.minters[signer] {
		return c.revert(), false
	}
	if _, exists := c.owners[tokenID.Uint64()]; exists || to == (common.Address{}) {
		return c.revert(), false
	}
	return c.mint(to, tokenID.Uint64(), genes), true
}

// Mint creates a token directly, as if a valid voucher had been used, and
// returns the hash of the mint transaction.
func (c *Contract) Mint(to common.Address, tokenID uint64, genes *big.Int) common.Hash {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.mint(to, tokenID, genes)
}

func (c *Contract) mint(to common.Address, tokenID uint64, genes *big.Int) common.Hash {
	c.owners[tokenID] = to
	c.genes[tokenID] = new(big.Int).Set(genes)
	c.held[to] = append(c.held[to], tokenID)

	hash := c.nextHash()
	c.receipts[hash] = &chain.Receipt{
		TxHash: hash, Success: true, To: c.address, BlockNumber: c.block,
		Logs: []chain.Log{{
			Address: c.address,
			Topics: []common.Hash{
				topicFishMinted,
				common.BytesToHash(to.Bytes()),
				common.BigToHash(new(big.Int).SetUint64(tokenID)),
			},
			Data: common.BigToHash(genes).Bytes(),
		}},
	}
	return hash
}

// Transfer moves a token to another wallet, as its owner would with
// transferFrom. It reports false for a token that does not exist.
func (c *Contract) Transfer(tokenID uint64, to common.Address) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	from, exists := c.owners[tokenID]
	if !exists {
		return false
	}
	// ERC721Enumerable removes by swapping the last token into the gap.
	list := c.held[from]
	for i, id := range list {
		if id == tokenID {
			list[i] = list[len(list)-1]
			c.held[from] = list[:len(list)-1]
			break
		}
	}
	c.owners[tokenID] = to
	c.held[to] = append(c.held[to], tokenID)
	return true
}

// Revert records a transaction that was mined and refused, and returns its hash.
func (c *Contract) Revert() common.Hash {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.revert()
}

func (c *Contract) revert() common.Hash {
	hash := c.nextHash()
	c.receipts[hash] = &chain.Receipt{TxHash: hash, Success: false, To: c.address, BlockNumber: c.block}
	return hash
}

// OtherTransaction records a successful transaction that has nothing to do
// with the contract (a plain payment), and returns its hash.
func (c *Contract) OtherTransaction() common.Hash {
	c.mu.Lock()
	defer c.mu.Unlock()
	hash := c.nextHash()
	c.receipts[hash] = &chain.Receipt{TxHash: hash, Success: true, To: common.HexToAddress("0x00000000000000000000000000000000000000ff"), BlockNumber: c.block}
	return hash
}

// ForgedMint records a successful transaction in which another contract
// emitted FishMinted for a token, and returns its hash. Anyone can deploy a
// contract that emits that event.
func (c *Contract) ForgedMint(to common.Address, tokenID uint64, genes *big.Int) common.Hash {
	c.mu.Lock()
	defer c.mu.Unlock()
	impostor := common.HexToAddress("0x00000000000000000000000000000000000000ee")
	hash := c.nextHash()
	c.receipts[hash] = &chain.Receipt{
		TxHash: hash, Success: true, To: impostor, BlockNumber: c.block,
		Logs: []chain.Log{{
			Address: impostor,
			Topics:  []common.Hash{topicFishMinted, common.BytesToHash(to.Bytes()), common.BigToHash(new(big.Int).SetUint64(tokenID))},
			Data:    common.BigToHash(genes).Bytes(),
		}},
	}
	return hash
}

// PendingTransaction returns the hash of a transaction no node has mined.
func (c *Contract) PendingTransaction() common.Hash {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.nextHash()
}

// nextHash makes up the hash of the next transaction, in a block of its own.
func (c *Contract) nextHash() common.Hash {
	c.nonce++
	c.block++
	return crypto.Keccak256Hash([]byte("chaintest transaction"), new(big.Int).SetUint64(c.nonce).Bytes())
}

// Owner reports who holds a token on the fake chain.
func (c *Contract) Owner(tokenID uint64) (common.Address, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	owner, exists := c.owners[tokenID]
	return owner, exists
}

// ---------------------------------------------------------------------------
// The reads the game makes (service.ChainReader, chain.Reader)
// ---------------------------------------------------------------------------

// read does what every read starts with: the hook, the counter, the outage.
func (c *Contract) read(ctx context.Context, method string) error {
	c.mu.Lock()
	hook := c.BeforeRead
	c.Calls[method]++
	c.mu.Unlock()
	if hook != nil {
		hook(ctx, method)
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.Fail
}

func (c *Contract) Contract() common.Address { return c.address }

func (c *Contract) ChainID(ctx context.Context) (*big.Int, error) {
	if err := c.read(ctx, "ChainID"); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return new(big.Int).Set(c.chainID), nil
}

func (c *Contract) OwnerOf(ctx context.Context, tokenID *big.Int) (common.Address, bool, error) {
	if err := c.read(ctx, "OwnerOf"); err != nil {
		return common.Address{}, false, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !tokenID.IsUint64() || c.Stale[tokenID.Uint64()] {
		return common.Address{}, false, nil
	}
	owner, exists := c.owners[tokenID.Uint64()]
	return owner, exists, nil
}

func (c *Contract) BalanceOf(ctx context.Context, owner common.Address) (*big.Int, error) {
	if err := c.read(ctx, "BalanceOf"); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return big.NewInt(int64(len(c.held[owner]))), nil
}

func (c *Contract) TokenOfOwnerByIndex(ctx context.Context, owner common.Address, index *big.Int) (*big.Int, error) {
	if err := c.read(ctx, "TokenOfOwnerByIndex"); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	list := c.held[owner]
	if !index.IsInt64() || index.Int64() < 0 || index.Int64() >= int64(len(list)) {
		return nil, errors.New("chaintest: ERC721OutOfBoundsIndex")
	}
	return new(big.Int).SetUint64(list[index.Int64()]), nil
}

func (c *Contract) TokensOf(ctx context.Context, owner common.Address) ([]*big.Int, error) {
	if err := c.read(ctx, "TokensOf"); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.TokensErr != nil && c.TokensErrTimes > 0 {
		c.TokensErrTimes--
		return nil, c.TokensErr
	}
	tokens := make([]*big.Int, 0, len(c.held[owner]))
	for _, id := range c.held[owner] {
		tokens = append(tokens, new(big.Int).SetUint64(id))
	}
	return tokens, nil
}

func (c *Contract) GenesOf(ctx context.Context, tokenID *big.Int) (*big.Int, error) {
	if err := c.read(ctx, "GenesOf"); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if genes, exists := c.genes[tokenID.Uint64()]; exists && tokenID.IsUint64() {
		return new(big.Int).Set(genes), nil
	}
	return new(big.Int), nil
}

func (c *Contract) HasMinterRole(ctx context.Context, account common.Address) (bool, error) {
	if err := c.read(ctx, "HasMinterRole"); err != nil {
		return false, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.minters[account], nil
}

func (c *Contract) Receipt(ctx context.Context, txHash common.Hash) (chain.Receipt, bool, error) {
	if err := c.read(ctx, "Receipt"); err != nil {
		return chain.Receipt{}, false, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	receipt, found := c.receipts[txHash]
	if !found {
		return chain.Receipt{}, false, nil
	}
	return *receipt, true, nil
}

var _ chain.Reader = (*Contract)(nil)
