// Package clock makes time injectable so the game can be tested by jumping
// hours ahead instead of sleeping.
package clock

import (
	"sync"
	"time"
)

// Clock is the only source of "now" for the game services.
type Clock interface {
	Now() time.Time
}

// System reads the machine clock in UTC, truncated to the microsecond so a
// value survives a round trip through PostgreSQL unchanged.
type System struct{}

func (System) Now() time.Time {
	return time.Now().UTC().Truncate(time.Microsecond)
}

// Fake is a manually advanced clock for tests.
type Fake struct {
	mu  sync.Mutex
	now time.Time
}

func NewFake(start time.Time) *Fake {
	return &Fake{now: start.UTC()}
}

func (f *Fake) Now() time.Time {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.now
}

func (f *Fake) Advance(d time.Duration) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.now = f.now.Add(d)
}

func (f *Fake) Set(t time.Time) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.now = t.UTC()
}
