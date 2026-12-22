package model

import "time"

// Tank is the display tank of one keeper. The table keeps its original name
// `aquaria`; water chemistry and equipment were added as defaulted columns.
type Tank struct {
	ID       uint   `gorm:"primaryKey"`
	PlayerID uint   `gorm:"uniqueIndex;not null"`
	Name     string `gorm:"size:100;not null"`
	Tier     string `gorm:"size:16;not null;default:standard"`

	// Water chemistry. The defaults describe clean, freshly filled water.
	Temperature float64 `gorm:"not null;default:26"`
	PH          float64 `gorm:"column:ph;not null;default:7.2"`
	Ammonia     float64 `gorm:"not null;default:0"`
	Nitrite     float64 `gorm:"not null;default:0"`
	Nitrate     float64 `gorm:"not null;default:0"`
	Oxygen      float64 `gorm:"not null;default:84"`
	Clarity     float64 `gorm:"not null;default:100"`

	// Equipment.
	FilterLevel       int     `gorm:"not null;default:1"`
	FilterCondition   float64 `gorm:"not null;default:100"`
	HeaterLevel       int     `gorm:"not null;default:0"`
	TargetTemperature float64 `gorm:"not null;default:25"`
	AirPumpLevel      int     `gorm:"not null;default:0"`
	LightOn           bool    `gorm:"not null;default:true"`

	// Decor.
	LightTheme     string `gorm:"size:32;not null;default:aqua"`
	PlantTheme     string `gorm:"size:32;not null;default:kelp"`
	ToyTheme       string `gorm:"size:32;not null;default:hoop"`
	BubblesEnabled bool   `gorm:"not null;default:true"`

	LastChangeAt *time.Time
	LastTestAt   *time.Time
	// LastTestRewardAt is the last water test that paid XP.
	LastTestRewardAt  *time.Time
	LastAutoReadingAt *time.Time
	// SimulatedAt is how far the simulation has advanced (nil = never ticked).
	SimulatedAt *time.Time

	CreatedAt time.Time
	UpdatedAt time.Time
}

func (Tank) TableName() string { return "aquaria" }

// WaterReading is one entry of the water log.
type WaterReading struct {
	ID          uint      `gorm:"primaryKey"`
	TankID      uint      `gorm:"index:idx_water_reading,priority:1;not null"`
	Temperature float64   `gorm:"not null"`
	PH          float64   `gorm:"column:ph;not null"`
	Ammonia     float64   `gorm:"not null"`
	Nitrite     float64   `gorm:"not null"`
	Nitrate     float64   `gorm:"not null"`
	Oxygen      float64   `gorm:"not null"`
	Clarity     float64   `gorm:"not null"`
	Score       float64   `gorm:"not null"`
	Source      string    `gorm:"size:16;not null"`
	RecordedAt  time.Time `gorm:"index:idx_water_reading,priority:2;not null"`
}

const (
	ReadingAuto        = "auto"
	ReadingTest        = "test"
	ReadingWaterChange = "water_change"
)
