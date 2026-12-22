package chain

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/crypto"
)

// vector is testdata/voucher-vector.json: a copy of
// chain/fixtures/voucher-vector.json, the test vector the contract's own
// tests are checked against. The private key in it is Hardhat's public
// account #1, known to everyone and worth nothing.
type vector struct {
	Domain struct {
		Name              string `json:"name"`
		Version           string `json:"version"`
		ChainID           int64  `json:"chainId"`
		VerifyingContract string `json:"verifyingContract"`
	} `json:"domain"`
	TypeStrings struct {
		Domain  string `json:"domain"`
		Voucher string `json:"voucher"`
	} `json:"typeStrings"`
	TypeHashes struct {
		Domain  string `json:"domain"`
		Voucher string `json:"voucher"`
	} `json:"typeHashes"`
	Voucher struct {
		To       string `json:"to"`
		TokenID  string `json:"tokenId"`
		Genes    string `json:"genes"`
		Deadline string `json:"deadline"`
	} `json:"voucher"`
	Signer struct {
		Address    string `json:"address"`
		PrivateKey string `json:"privateKey"`
	} `json:"signer"`
	DomainSeparator string `json:"domainSeparator"`
	StructHash      string `json:"structHash"`
	Digest          string `json:"digest"`
	Signature       string `json:"signature"`
	SignatureParts  struct {
		R string `json:"r"`
		S string `json:"s"`
		V byte   `json:"v"`
	} `json:"signatureParts"`
}

const vectorPath = "testdata/voucher-vector.json"

func loadVector(t *testing.T) vector {
	t.Helper()
	raw, err := os.ReadFile(vectorPath)
	if err != nil {
		t.Fatalf("read the test vector: %v", err)
	}
	var v vector
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatalf("decode the test vector: %v", err)
	}
	return v
}

func (v vector) chainID() *big.Int        { return big.NewInt(v.Domain.ChainID) }
func (v vector) contract() common.Address { return common.HexToAddress(v.Domain.VerifyingContract) }

func (v vector) voucher(t *testing.T) Voucher {
	t.Helper()
	genes, err := ParseGenes(v.Voucher.Genes)
	if err != nil {
		t.Fatalf("vector genes: %v", err)
	}
	return Voucher{
		To:       common.HexToAddress(v.Voucher.To),
		TokenID:  mustBig(t, v.Voucher.TokenID),
		Genes:    genes,
		Deadline: mustBig(t, v.Voucher.Deadline),
	}
}

func (v vector) signer(t *testing.T) *Signer {
	t.Helper()
	signer, err := NewSigner(v.Signer.PrivateKey, v.chainID(), v.Domain.VerifyingContract)
	if err != nil {
		t.Fatalf("NewSigner: %v", err)
	}
	return signer
}

func mustBig(t *testing.T, decimal string) *big.Int {
	t.Helper()
	value, ok := new(big.Int).SetString(decimal, 10)
	if !ok {
		t.Fatalf("not a decimal number: %q", decimal)
	}
	return value
}

func mustHash(t *testing.T, hex string) common.Hash {
	t.Helper()
	if !hash32Pattern.MatchString(hex) {
		t.Fatalf("not a 32-byte hex value: %q", hex)
	}
	return common.HexToHash(hex)
}

// The copy in testdata exists because CI builds the server from server/
// alone. When the chain workspace is checked out next to it, the two files
// must be the same bytes, so the vector cannot drift unnoticed.
func TestVectorCopyMatchesChainWorkspace(t *testing.T) {
	const original = "../../../chain/fixtures/voucher-vector.json"
	want, err := os.ReadFile(original)
	if errors.Is(err, os.ErrNotExist) {
		t.Skipf("%s is not present (building server/ alone)", original)
	}
	if err != nil {
		t.Fatalf("read %s: %v", original, err)
	}
	got, err := os.ReadFile(vectorPath)
	if err != nil {
		t.Fatalf("read %s: %v", vectorPath, err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("%s differs from %s: copy the fixture again", vectorPath, original)
	}
}

func TestVectorInputsAreTheAgreedOnes(t *testing.T) {
	v := loadVector(t)
	if v.Domain.Name != DomainName || v.Domain.Version != DomainVersion {
		t.Errorf("domain = %q %q, the package signs for %q %q", v.Domain.Name, v.Domain.Version, DomainName, DomainVersion)
	}
	if v.TypeStrings.Domain != DomainTypeString {
		t.Errorf("domain type string = %q, want %q", DomainTypeString, v.TypeStrings.Domain)
	}
	if v.TypeStrings.Voucher != VoucherTypeString {
		t.Errorf("voucher type string = %q, want %q", VoucherTypeString, v.TypeStrings.Voucher)
	}
	if v.SignatureParts.V != 27 {
		t.Errorf("the vector's v = %d; this test file assumes 27", v.SignatureParts.V)
	}
}

func TestVectorHashes(t *testing.T) {
	v := loadVector(t)
	voucher := v.voucher(t)

	if got, want := domainTypeHash, mustHash(t, v.TypeHashes.Domain); got != want {
		t.Errorf("domain type hash = %s, want %s", got, want)
	}
	if got, want := voucherTypeHash, mustHash(t, v.TypeHashes.Voucher); got != want {
		t.Errorf("voucher type hash = %s, want %s", got, want)
	}

	domainSeparator, err := DomainSeparator(v.chainID(), v.contract())
	if err != nil {
		t.Fatalf("DomainSeparator: %v", err)
	}
	if want := mustHash(t, v.DomainSeparator); domainSeparator != want {
		t.Errorf("domain separator = %s, want %s", domainSeparator, want)
	}

	structHash, err := StructHash(voucher)
	if err != nil {
		t.Fatalf("StructHash: %v", err)
	}
	if want := mustHash(t, v.StructHash); structHash != want {
		t.Errorf("struct hash = %s, want %s", structHash, want)
	}

	wantDigest := mustHash(t, v.Digest)
	if got := Digest(domainSeparator, structHash); got != wantDigest {
		t.Errorf("Digest = %s, want %s", got, wantDigest)
	}
	got, err := VoucherDigest(voucher, v.chainID(), v.contract())
	if err != nil {
		t.Fatalf("VoucherDigest: %v", err)
	}
	if got != wantDigest {
		t.Errorf("VoucherDigest = %s, want %s", got, wantDigest)
	}
	signerDigest, err := v.signer(t).Digest(voucher)
	if err != nil {
		t.Fatalf("Signer.Digest: %v", err)
	}
	if signerDigest != wantDigest {
		t.Errorf("Signer.Digest = %s, want %s", signerDigest, wantDigest)
	}
}

func TestSignerReproducesTheVectorSignature(t *testing.T) {
	v := loadVector(t)
	want := hexutil.MustDecode(v.Signature)

	for name, key := range map[string]string{
		"with 0x":      v.Signer.PrivateKey,
		"without 0x":   strings.TrimPrefix(v.Signer.PrivateKey, "0x"),
		"upper-case":   "0X" + strings.ToUpper(strings.TrimPrefix(v.Signer.PrivateKey, "0x")),
		"padded space": "  " + v.Signer.PrivateKey + "\n",
	} {
		t.Run(name, func(t *testing.T) {
			signer, err := NewSigner(key, v.chainID(), v.Domain.VerifyingContract)
			if err != nil {
				t.Fatalf("NewSigner: %v", err)
			}
			if got, want := signer.Address(), common.HexToAddress(v.Signer.Address); got != want {
				t.Errorf("Address = %s, want %s", got, want)
			}
			if signer.ChainID().Cmp(v.chainID()) != 0 || signer.Contract() != v.contract() {
				t.Errorf("signer is bound to chain %s contract %s", signer.ChainID(), signer.Contract())
			}

			got, err := signer.Sign(v.voucher(t))
			if err != nil {
				t.Fatalf("Sign: %v", err)
			}
			if !bytes.Equal(got, want) {
				t.Fatalf("signature\n got %x\nwant %x", got, want)
			}
			if len(got) != SignatureLength {
				t.Errorf("signature is %d bytes, want %d", len(got), SignatureLength)
			}
			if !bytes.Equal(got[:32], hexutil.MustDecode(v.SignatureParts.R)) || !bytes.Equal(got[32:64], hexutil.MustDecode(v.SignatureParts.S)) {
				t.Errorf("signature is not r ‖ s ‖ v")
			}
			if got[64] != v.SignatureParts.V {
				t.Errorf("v = %d, want %d (the contract rejects 0 and 1)", got[64], v.SignatureParts.V)
			}
		})
	}
}

// Whatever the voucher, v must be 27 or 28 and the signature must recover to
// the minter. Many vouchers are tried so both values of v are met.
func TestSignAlwaysProducesAContractAcceptableSignature(t *testing.T) {
	v := loadVector(t)
	signer := v.signer(t)
	seen := map[byte]bool{}
	for tokenID := int64(1); tokenID <= 40; tokenID++ {
		voucher := v.voucher(t)
		voucher.TokenID = big.NewInt(tokenID)
		signature, err := signer.Sign(voucher)
		if err != nil {
			t.Fatalf("Sign(token %d): %v", tokenID, err)
		}
		recovery := signature[64]
		if recovery != 27 && recovery != 28 {
			t.Fatalf("token %d: v = %d, want 27 or 28", tokenID, recovery)
		}
		seen[recovery] = true

		digest, err := VoucherDigest(voucher, v.chainID(), v.contract())
		if err != nil {
			t.Fatalf("VoucherDigest: %v", err)
		}
		recovered, err := Recover(digest, signature)
		if err != nil {
			t.Fatalf("Recover(token %d): %v", tokenID, err)
		}
		if recovered != signer.Address() {
			t.Fatalf("token %d: recovered %s, want the minter %s", tokenID, recovered, signer.Address())
		}
	}
	if !seen[27] || !seen[28] {
		t.Fatalf("expected both v = 27 and v = 28 among 40 signatures, saw %v", seen)
	}
}

func TestRecover(t *testing.T) {
	v := loadVector(t)
	digest := mustHash(t, v.Digest)
	signature := hexutil.MustDecode(v.Signature)
	want := common.HexToAddress(v.Signer.Address)

	got, err := Recover(digest, signature)
	if err != nil {
		t.Fatalf("Recover: %v", err)
	}
	if got != want {
		t.Fatalf("Recover = %s, want %s", got, want)
	}
	if !bytes.Equal(signature, hexutil.MustDecode(v.Signature)) {
		t.Fatal("Recover changed the caller's signature")
	}

	t.Run("another digest recovers another address", func(t *testing.T) {
		other := digest
		other[31] ^= 1
		got, err := Recover(other, signature)
		if err == nil && got == want {
			t.Fatal("a signature must not verify for a different digest")
		}
	})

	t.Run("the other recovery id recovers another address", func(t *testing.T) {
		flipped := bytes.Clone(signature)
		flipped[64] = 28
		got, err := Recover(digest, flipped)
		if err == nil && got == want {
			t.Fatal("v = 28 must not recover the signer of a v = 27 signature")
		}
	})

	curveOrder := crypto.S256().Params().N
	highS := bytes.Clone(signature)
	new(big.Int).Sub(curveOrder, new(big.Int).SetBytes(signature[32:64])).FillBytes(highS[32:64])
	highS[64] = 28 // the malleable twin: a valid ECDSA signature the contract rejects

	rejected := map[string][]byte{
		"recovery id 0 (raw go-ethereum form)": append(bytes.Clone(signature[:64]), 0),
		"recovery id 1 (raw go-ethereum form)": append(bytes.Clone(signature[:64]), 1),
		"recovery id 29":                       append(bytes.Clone(signature[:64]), 29),
		"64 bytes":                             signature[:64],
		"66 bytes":                             append(bytes.Clone(signature), 0),
		"empty":                                nil,
		"zero r":                               append(append(make([]byte, 32), signature[32:64]...), 27),
		"zero s":                               append(append(bytes.Clone(signature[:32]), make([]byte, 32)...), 27),
		"high s (malleable twin)":              highS,
	}
	for name, bad := range rejected {
		t.Run(name, func(t *testing.T) {
			got, err := Recover(digest, bad)
			if !errors.Is(err, ErrInvalidSignature) {
				t.Fatalf("Recover = %s, %v; want ErrInvalidSignature", got, err)
			}
		})
	}
}

func TestDigestDependsOnEveryInput(t *testing.T) {
	v := loadVector(t)
	base := v.voucher(t)
	baseDigest := mustHash(t, v.Digest)
	otherAddress := common.HexToAddress("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC")

	type variant struct {
		name     string
		voucher  Voucher
		chainID  *big.Int
		contract common.Address
	}
	with := func(name string, change func(*variant)) variant {
		item := variant{name: name, voucher: base, chainID: v.chainID(), contract: v.contract()}
		change(&item)
		return item
	}
	variants := []variant{
		with("to", func(x *variant) { x.voucher.To = otherAddress }),
		with("token id +1", func(x *variant) { x.voucher.TokenID = new(big.Int).Add(base.TokenID, big.NewInt(1)) }),
		with("genes, lowest bit", func(x *variant) { x.voucher.Genes = new(big.Int).Xor(base.Genes, big.NewInt(1)) }),
		with("genes, highest set bit", func(x *variant) {
			x.voucher.Genes = new(big.Int).Xor(base.Genes, new(big.Int).Lsh(big.NewInt(1), uint(base.Genes.BitLen()-1)))
		}),
		with("deadline +1", func(x *variant) { x.voucher.Deadline = new(big.Int).Add(base.Deadline, big.NewInt(1)) }),
		with("token id and genes swapped", func(x *variant) { x.voucher.TokenID, x.voucher.Genes = base.Genes, base.TokenID }),
		with("token id and deadline swapped", func(x *variant) { x.voucher.TokenID, x.voucher.Deadline = base.Deadline, base.TokenID }),
		with("chain id (Polygon Amoy)", func(x *variant) { x.chainID = big.NewInt(80002) }),
		with("contract", func(x *variant) { x.contract = otherAddress }),
	}

	seen := map[common.Hash]string{baseDigest: "the vector"}
	for _, item := range variants {
		digest, err := VoucherDigest(item.voucher, item.chainID, item.contract)
		if err != nil {
			t.Fatalf("%s: %v", item.name, err)
		}
		if previous, duplicate := seen[digest]; duplicate {
			t.Errorf("changing %s gives the same digest as %s", item.name, previous)
		}
		seen[digest] = item.name

		// And the vector's signature must not be valid for the changed voucher.
		recovered, err := Recover(digest, hexutil.MustDecode(v.Signature))
		if err == nil && recovered == common.HexToAddress(v.Signer.Address) {
			t.Errorf("the vector's signature still verifies after changing %s", item.name)
		}
	}
}

func TestHashesRejectValuesThatAreNotUint256(t *testing.T) {
	v := loadVector(t)
	tooBig := new(big.Int).Lsh(big.NewInt(1), 256)
	maxUint256 := new(big.Int).Sub(tooBig, big.NewInt(1))

	okVoucher := v.voucher(t)
	okVoucher.Genes = maxUint256
	if _, err := StructHash(okVoucher); err != nil {
		t.Fatalf("2^256-1 is a valid uint256: %v", err)
	}

	bad := map[string]*big.Int{"nil": nil, "negative": big.NewInt(-1), "2^256": tooBig}
	for name, value := range bad {
		t.Run(name, func(t *testing.T) {
			for field, set := range map[string]func(*Voucher){
				"token id": func(x *Voucher) { x.TokenID = value },
				"genes":    func(x *Voucher) { x.Genes = value },
				"deadline": func(x *Voucher) { x.Deadline = value },
			} {
				voucher := v.voucher(t)
				set(&voucher)
				if _, err := StructHash(voucher); err == nil {
					t.Errorf("StructHash accepted a %s %s", name, field)
				}
				if _, err := v.signer(t).Sign(voucher); err == nil {
					t.Errorf("Sign accepted a %s %s", name, field)
				}
				if _, err := voucher.Payload(); err == nil {
					t.Errorf("Payload accepted a %s %s", name, field)
				}
			}
			if _, err := DomainSeparator(value, v.contract()); err == nil {
				t.Errorf("DomainSeparator accepted a %s chain id", name)
			}
		})
	}
}

func TestSignRefusesTheZeroWallet(t *testing.T) {
	v := loadVector(t)
	voucher := v.voucher(t)
	voucher.To = common.Address{}
	if signature, err := v.signer(t).Sign(voucher); err == nil {
		t.Fatalf("signed a voucher for the zero address: %x", signature)
	}
}

func TestNewSignerRejectsBadKeysWithoutRevealingThem(t *testing.T) {
	v := loadVector(t)
	curveOrder := crypto.S256().Params().N
	good := strings.TrimPrefix(v.Signer.PrivateKey, "0x")

	keys := map[string]string{
		"empty":              "",
		"only the prefix":    "0x",
		"one character less": good[:63],
		"one character more": good + "a",
		"not hex":            good[:40] + "zz" + good[42:],
		"zero":               strings.Repeat("0", 64),
		"the curve order":    fmt.Sprintf("%064x", curveOrder),
		"above the order":    strings.Repeat("f", 64),
		"double prefix":      "0x0x" + good[:60],
		"inner space":        good[:32] + " " + good[33:],
	}
	for name, key := range keys {
		t.Run(name, func(t *testing.T) {
			signer, err := NewSigner(key, v.chainID(), v.Domain.VerifyingContract)
			if !errors.Is(err, ErrInvalidPrivateKey) {
				t.Fatalf("NewSigner = %v, %v; want ErrInvalidPrivateKey", signer, err)
			}
			assertNoSecret(t, err.Error(), key)
		})
	}
}

func TestNewSignerRejectsBadContractsAndChains(t *testing.T) {
	v := loadVector(t)
	contracts := map[string]string{
		"empty":           "",
		"zero address":    "0x0000000000000000000000000000000000000000",
		"too short":       "0x5FbDB2315678afecb367f032d93F642f64180a",
		"too long":        "0x5FbDB2315678afecb367f032d93F642f64180aa3aa",
		"no prefix":       "5FbDB2315678afecb367f032d93F642f64180aa3",
		"not hex":         "0x5FbDB2315678afecb367f032d93F642f64180aaZ",
		"wrong checksum":  "0x5fbDB2315678afecb367f032d93F642f64180aa3",
		"a tx hash":       v.Digest,
		"the private key": v.Signer.PrivateKey,
	}
	for name, contract := range contracts {
		t.Run("contract "+name, func(t *testing.T) {
			signer, err := NewSigner(v.Signer.PrivateKey, v.chainID(), contract)
			if !errors.Is(err, ErrInvalidAddress) {
				t.Fatalf("NewSigner = %v, %v; want ErrInvalidAddress", signer, err)
			}
			// Someone will paste the key into the wrong variable one day.
			assertNoSecret(t, err.Error(), contract)
			assertNoSecret(t, err.Error(), v.Signer.PrivateKey)
		})
	}

	for name, chainID := range map[string]*big.Int{"nil": nil, "zero": big.NewInt(0), "negative": big.NewInt(-5)} {
		t.Run("chain id "+name, func(t *testing.T) {
			signer, err := NewSigner(v.Signer.PrivateKey, chainID, v.Domain.VerifyingContract)
			if err == nil {
				t.Fatalf("NewSigner accepted chain id %v: %v", chainID, signer)
			}
			assertNoSecret(t, err.Error(), v.Signer.PrivateKey)
		})
	}
}

func TestPrintingASignerDoesNotRevealTheKey(t *testing.T) {
	v := loadVector(t)
	signer := v.signer(t)
	key := strings.TrimPrefix(v.Signer.PrivateKey, "0x")
	keyNumber, _ := new(big.Int).SetString(key, 16)

	for _, verb := range []string{"%v", "%+v", "%#v", "%s", "%x", "%d"} {
		for name, value := range map[string]any{"pointer": signer, "value": *signer} {
			printed := strings.ToLower(fmt.Sprintf(verb, value))
			if strings.Contains(printed, key) || strings.Contains(printed, keyNumber.String()) {
				t.Errorf("fmt %s of the Signer %s reveals the private key", verb, name)
			}
		}
	}
	if printed := signer.String(); !strings.Contains(printed, AddressHex(signer.Address())) {
		t.Errorf("String() = %q, expected it to name the minter address", printed)
	}
}

// assertNoSecret fails when text repeats any 8-character run of secret.
func assertNoSecret(t *testing.T, text, secret string) {
	t.Helper()
	secret = strings.TrimSpace(secret)
	secret = strings.TrimPrefix(strings.TrimPrefix(secret, "0x"), "0X")
	const window = 8
	if len(secret) < window {
		if secret != "" && len(secret) > 3 && strings.Contains(text, secret) {
			t.Errorf("the message repeats the secret input: %q", text)
		}
		return
	}
	for i := 0; i+window <= len(secret); i++ {
		if strings.Contains(strings.ToLower(text), strings.ToLower(secret[i:i+window])) {
			t.Errorf("the message repeats part of the secret input (%q…): %q", secret[i:i+window], text)
			return
		}
	}
}

func TestParseAddress(t *testing.T) {
	const checksummed = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
	want := common.HexToAddress(checksummed)

	for name, input := range map[string]string{
		"checksummed": checksummed,
		"lower-case":  strings.ToLower(checksummed),
		"upper-case":  "0x" + strings.ToUpper(checksummed[2:]),
		"with spaces": " " + checksummed + "\n",
	} {
		t.Run(name, func(t *testing.T) {
			got, err := ParseAddress(input)
			if err != nil {
				t.Fatalf("ParseAddress: %v", err)
			}
			if got != want {
				t.Fatalf("ParseAddress = %s, want %s", got, want)
			}
		})
	}

	for name, input := range map[string]string{
		"empty":                  "",
		"zero address":           "0x" + strings.Repeat("0", 40),
		"39 hex characters":      checksummed[:41],
		"41 hex characters":      checksummed + "0",
		"no prefix":              checksummed[2:],
		"upper-case prefix":      "0X" + checksummed[2:],
		"not hex":                "0xZZbDB2315678afecb367f032d93F642f64180aa3",
		"one letter in bad case": "0x5fbDB2315678afecb367f032d93F642f64180aa3",
		"ENS name":               "baofish.eth",
	} {
		t.Run(name, func(t *testing.T) {
			got, err := ParseAddress(input)
			if !errors.Is(err, ErrInvalidAddress) {
				t.Fatalf("ParseAddress = %s, %v; want ErrInvalidAddress", got, err)
			}
			assertNoSecret(t, err.Error(), input)
		})
	}

	if got := AddressHex(want); got != strings.ToLower(checksummed) {
		t.Errorf("AddressHex = %q, want %q", got, strings.ToLower(checksummed))
	}
}

func TestParseTxHash(t *testing.T) {
	const hash = "0x98908F43c27997c8e5344e75aa1817c25766a0776806e5de4ff02158d924bb36"
	got, err := ParseTxHash(" " + hash + " ")
	if err != nil {
		t.Fatalf("ParseTxHash: %v", err)
	}
	if got.Hex() != strings.ToLower(hash) {
		t.Errorf("ParseTxHash = %s, want %s", got.Hex(), strings.ToLower(hash))
	}

	for name, input := range map[string]string{
		"empty":             "",
		"no prefix":         hash[2:],
		"63 hex characters": hash[:65],
		"65 hex characters": hash + "0",
		"an address":        "0x5FbDB2315678afecb367f032d93F642f64180aa3",
		"not hex":           "0x" + strings.Repeat("g", 64),
		"injection":         hash + `","latest"]`,
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := ParseTxHash(input); !errors.Is(err, ErrInvalidTxHash) {
				t.Fatalf("ParseTxHash = %s, %v; want ErrInvalidTxHash", got, err)
			}
		})
	}
}

func TestGenes(t *testing.T) {
	v := loadVector(t)
	// The decimal form was computed independently with JavaScript's BigInt.
	const decimal = "30272441630670900764332283662402067049651745785153368133042924362431065855"

	genes, err := ParseGenes(v.Voucher.Genes)
	if err != nil {
		t.Fatalf("ParseGenes: %v", err)
	}
	if genes.String() != decimal {
		t.Errorf("ParseGenes = %s, want %s", genes, decimal)
	}
	upper, err := ParseGenes("0x" + strings.ToUpper(v.Voucher.Genes[2:]))
	if err != nil || upper.Cmp(genes) != 0 {
		t.Errorf("ParseGenes of upper-case hex = %v, %v", upper, err)
	}

	back, err := FormatGenes(genes)
	if err != nil {
		t.Fatalf("FormatGenes: %v", err)
	}
	if back != v.Voucher.Genes {
		t.Errorf("FormatGenes = %s, want %s (leading zeros kept)", back, v.Voucher.Genes)
	}
	if zero, err := FormatGenes(big.NewInt(0)); err != nil || zero != "0x"+strings.Repeat("0", 64) {
		t.Errorf("FormatGenes(0) = %q, %v", zero, err)
	}
	for name, value := range map[string]*big.Int{"nil": nil, "negative": big.NewInt(-1), "2^256": new(big.Int).Lsh(big.NewInt(1), 256)} {
		if text, err := FormatGenes(value); err == nil {
			t.Errorf("FormatGenes(%s) = %q, want an error", name, text)
		}
	}

	for name, input := range map[string]string{
		"empty":             "",
		"no prefix":         v.Voucher.Genes[2:],
		"63 hex characters": v.Voucher.Genes[:65],
		"65 hex characters": v.Voucher.Genes + "0",
		"decimal":           decimal,
		"not hex":           "0x" + strings.Repeat("x", 64),
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := ParseGenes(input); !errors.Is(err, ErrInvalidGenes) {
				t.Fatalf("ParseGenes = %v, %v; want ErrInvalidGenes", got, err)
			}
		})
	}
}

func TestVoucherPayload(t *testing.T) {
	v := loadVector(t)
	payload, err := v.voucher(t).Payload()
	if err != nil {
		t.Fatalf("Payload: %v", err)
	}
	want := VoucherPayload{
		To:       "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
		TokenID:  "42",
		Genes:    "30272441630670900764332283662402067049651745785153368133042924362431065855",
		Deadline: "1900000000",
	}
	if payload != want {
		t.Fatalf("Payload = %+v, want %+v", payload, want)
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	const wantJSON = `{"to":"0x70997970c51812dc3a010c7d01b50e0d17dc79c8","token_id":"42","genes":"30272441630670900764332283662402067049651745785153368133042924362431065855","deadline":"1900000000"}`
	if string(raw) != wantJSON {
		t.Fatalf("JSON\n got %s\nwant %s", raw, wantJSON)
	}
}

func TestNewVoucher(t *testing.T) {
	v := loadVector(t)
	deadline := time.Unix(1900000000, 0)

	voucher, err := NewVoucher(strings.ToLower(v.Voucher.To), 42, v.Voucher.Genes, deadline)
	if err != nil {
		t.Fatalf("NewVoucher: %v", err)
	}
	// Built from the game's values, it is the vector's voucher: same digest.
	digest, err := VoucherDigest(voucher, v.chainID(), v.contract())
	if err != nil {
		t.Fatalf("VoucherDigest: %v", err)
	}
	if want := mustHash(t, v.Digest); digest != want {
		t.Fatalf("digest = %s, want %s", digest, want)
	}

	type arguments struct {
		wallet   string
		fishID   uint64
		genes    string
		deadline time.Time
	}
	good := arguments{v.Voucher.To, 42, v.Voucher.Genes, deadline}
	bad := map[string]func(*arguments){
		"guest wallet (empty)": func(a *arguments) { a.wallet = "" },
		"zero wallet":          func(a *arguments) { a.wallet = "0x" + strings.Repeat("0", 40) },
		"fish id 0":            func(a *arguments) { a.fishID = 0 },
		"genes missing":        func(a *arguments) { a.genes = "" },
		"genes too short":      func(a *arguments) { a.genes = "0x1234" },
		"no deadline":          func(a *arguments) { a.deadline = time.Time{} },
		"deadline at epoch":    func(a *arguments) { a.deadline = time.Unix(0, 0) },
	}
	for name, change := range bad {
		t.Run(name, func(t *testing.T) {
			a := good
			change(&a)
			if voucher, err := NewVoucher(a.wallet, a.fishID, a.genes, a.deadline); err == nil {
				t.Fatalf("NewVoucher accepted it: %+v", voucher)
			}
		})
	}
}
