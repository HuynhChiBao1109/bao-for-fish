package sim

import (
	"encoding/binary"
	"hash/fnv"
)

// Source is the deterministic random source of the game. The same fish, time
// bucket and salt always give the same roll in [0, 1), so replaying a tick
// (after a rolled-back transaction, or in a test) gives the same world.
type Source interface {
	Roll(fishID uint, bucket int64, salt string) float64
}

// HashSource derives rolls from a hash of (seed, fish, bucket, salt).
type HashSource struct {
	Seed uint64
}

func (h HashSource) Roll(fishID uint, bucket int64, salt string) float64 {
	hasher := fnv.New64a()
	var buffer [24]byte
	binary.LittleEndian.PutUint64(buffer[0:8], h.Seed)
	binary.LittleEndian.PutUint64(buffer[8:16], uint64(fishID))
	binary.LittleEndian.PutUint64(buffer[16:24], uint64(bucket))
	_, _ = hasher.Write(buffer[:])
	_, _ = hasher.Write([]byte(salt))
	// FNV alone leaves the high bits weak for short inputs; finish with a
	// splitmix64 round so the top 53 bits are well mixed.
	x := hasher.Sum64()
	x ^= x >> 30
	x *= 0xbf58476d1ce4e5b9
	x ^= x >> 27
	x *= 0x94d049bb133111eb
	x ^= x >> 31
	return float64(x>>11) / float64(1<<53)
}

// FixedSource always returns the same roll. FixedSource(0) makes every chance
// hit, FixedSource(1) makes every chance miss.
type FixedSource float64

func (f FixedSource) Roll(uint, int64, string) float64 {
	return float64(f)
}

// Salts keep independent rolls for the same fish and bucket apart.
const (
	SaltIch       = "ich"
	SaltIchSpread = "ich-spread"
	SaltFinRot    = "fin-rot"
	SaltBloat     = "bloat"
)
