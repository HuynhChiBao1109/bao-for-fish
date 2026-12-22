package sim

import "time"

// Tank is everything about the display tank the simulation needs.
type Tank struct {
	VolumeLitres      float64
	FilterLevel       int
	FilterCondition   float64 // 0–100
	HeaterLevel       int
	TargetTemperature float64
	AirPumpLevel      int
	LightOn           bool
	PlantLevel        int // 0 none, 1–3 by plant theme
	ToyBonus          int // passive happiness bonus of the active toy
	Water             Water
	// LastAutoReadingAt is when the last "auto" reading was recorded
	// (zero if never).
	LastAutoReadingAt time.Time
}

// Fish is one fish as the simulation sees it. Species traits are copied in so
// the package stays independent of the catalog.
type Fish struct {
	ID       uint
	Location string
	Stage    string
	Growth   float64 // 0–100 toward the next stage

	Fullness  float64
	Happiness float64
	Health    float64

	Disease      string
	DiseaseSince time.Time

	XP    int
	Level int

	AdultSizeCM float64
	SizeFactor  float64 // individual size, around 1
	TempMin     float64
	TempMax     float64
}

// State is the world of one keeper.
type State struct {
	Tank Tank
	Fish []Fish
}

type EventKind string

const (
	EventDisease EventKind = "disease"
	EventGrowth  EventKind = "growth"
	EventLevelUp EventKind = "level_up"
)

// Event is something notable the simulation did to a fish.
type Event struct {
	Kind    EventKind
	FishID  uint
	At      time.Time
	Disease string // EventDisease
	Spread  bool   // EventDisease: caught from a tank mate
	Stage   string // EventGrowth: the stage reached
	Level   int    // EventLevelUp: the level reached
}

// Reading is a water log entry produced during the tick.
type Reading struct {
	At    time.Time
	Water Water
	Score float64
}

// Result is the outcome of Advance.
type Result struct {
	State    State
	Events   []Event
	Readings []Reading
	// From is where the simulation really started after the catch-up cap.
	From time.Time
	// Capped is true when part of the elapsed time was skipped.
	Capped bool
}

func (s State) clone() State {
	fish := make([]Fish, len(s.Fish))
	copy(fish, s.Fish)
	return State{Tank: s.Tank, Fish: fish}
}

// TankFishCM adds up the size of the fish swimming in the display tank.
func TankFishCM(fish []Fish) float64 {
	total := 0.0
	for _, f := range fish {
		if f.Location == LocationTank {
			total += f.SizeCM()
		}
	}
	return total
}

// Density is centimetres of fish per litre of water.
func (s State) Density() float64 {
	if s.Tank.VolumeLitres <= 0 {
		return 0
	}
	return TankFishCM(s.Fish) / s.Tank.VolumeLitres
}
