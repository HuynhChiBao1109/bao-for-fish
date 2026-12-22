package sim

import "math"

// Water is the chemistry of the display tank.
type Water struct {
	Temperature float64 // °C
	PH          float64
	Ammonia     float64 // ppm
	Nitrite     float64 // ppm
	Nitrate     float64 // ppm
	Oxygen      float64 // % saturation
	Clarity     float64 // 0–100
}

// Range is the safe band of one water parameter. Inside ideal is perfect,
// outside warn is dangerous, scale is where gauges start and end. Decimals is
// the precision the keeper reads the value at.
type Range struct {
	Param    string
	Label    string
	Unit     string
	Decimals int
	IdealMin float64
	IdealMax float64
	WarnMin  float64
	WarnMax  float64
	ScaleMin float64
	ScaleMax float64
}

// Ranges are the bands for a freshwater community tank, in display order.
var Ranges = []Range{
	{Param: "temperature", Label: "Temperature", Unit: "°C", Decimals: 1, IdealMin: 24, IdealMax: 27, WarnMin: 22, WarnMax: 29, ScaleMin: 16, ScaleMax: 34},
	{Param: "ph", Label: "pH", Unit: "", Decimals: 2, IdealMin: 6.8, IdealMax: 7.6, WarnMin: 6.4, WarnMax: 8.0, ScaleMin: 5.5, ScaleMax: 9},
	{Param: "ammonia", Label: "Ammonia", Unit: "ppm", Decimals: 2, IdealMin: 0, IdealMax: 0.25, WarnMin: 0, WarnMax: 0.5, ScaleMin: 0, ScaleMax: 4},
	{Param: "nitrite", Label: "Nitrite", Unit: "ppm", Decimals: 2, IdealMin: 0, IdealMax: 0.25, WarnMin: 0, WarnMax: 0.5, ScaleMin: 0, ScaleMax: 4},
	{Param: "nitrate", Label: "Nitrate", Unit: "ppm", Decimals: 1, IdealMin: 0, IdealMax: 20, WarnMin: 0, WarnMax: 40, ScaleMin: 0, ScaleMax: 120},
	{Param: "oxygen", Label: "Oxygen", Unit: "%", Decimals: 0, IdealMin: 80, IdealMax: 100, WarnMin: 70, WarnMax: 100, ScaleMin: 30, ScaleMax: 100},
	{Param: "clarity", Label: "Clarity", Unit: "", Decimals: 0, IdealMin: 80, IdealMax: 100, WarnMin: 50, WarnMax: 100, ScaleMin: 0, ScaleMax: 100},
}

// RangeFor returns the band of one parameter.
func RangeFor(param string) Range {
	for _, r := range Ranges {
		if r.Param == param {
			return r
		}
	}
	return Range{}
}

// Value reads one parameter by its contract name.
func (w Water) Value(param string) float64 {
	switch param {
	case "temperature":
		return w.Temperature
	case "ph":
		return w.PH
	case "ammonia":
		return w.Ammonia
	case "nitrite":
		return w.Nitrite
	case "nitrate":
		return w.Nitrate
	case "oxygen":
		return w.Oxygen
	case "clarity":
		return w.Clarity
	default:
		return 0
	}
}

// set writes one parameter by its contract name.
func (w *Water) set(param string, value float64) {
	switch param {
	case "temperature":
		w.Temperature = value
	case "ph":
		w.PH = value
	case "ammonia":
		w.Ammonia = value
	case "nitrite":
		w.Nitrite = value
	case "nitrate":
		w.Nitrate = value
	case "oxygen":
		w.Oxygen = value
	case "clarity":
		w.Clarity = value
	}
}

// Shown rounds every reading to the precision the keeper reads it at. What
// the game says about the water (its status, the concerns of a test, the
// agenda) is judged on these values, so the words never contradict the
// numbers on the gauges.
func (w Water) Shown() Water {
	for _, r := range Ranges {
		factor := math.Pow(10, float64(r.Decimals))
		w.set(r.Param, math.Round(w.Value(r.Param)*factor)/factor)
	}
	return w
}

// ParamScore rates one value: 100 inside the ideal band, 60 at the warn
// limit, and 0 once the value is as far past the warn limit as the warn limit
// is from the ideal band (or at the end of the gauge, if that comes first).
// Ammonia, for example, scores 100 up to 0.25 ppm, 60 at 0.5 and 0 from 0.75.
func ParamScore(r Range, value float64) float64 {
	switch {
	case value >= r.IdealMin && value <= r.IdealMax:
		return 100
	case value < r.IdealMin:
		return sideScore(r.IdealMin-value, r.IdealMin-r.WarnMin, r.WarnMin-r.ScaleMin)
	default:
		return sideScore(value-r.IdealMax, r.WarnMax-r.IdealMax, r.ScaleMax-r.WarnMax)
	}
}

// sideScore scores a distance outside the ideal band. cautionSpan is the
// width between ideal and warn, gaugeSpan between warn and the scale end.
// Past the warn limit the score drops to zero over that same width again, so
// a reading well inside the danger zone cannot pass for fair water.
func sideScore(distance, cautionSpan, gaugeSpan float64) float64 {
	if cautionSpan > 0 && distance <= cautionSpan {
		return 100 - 40*distance/cautionSpan
	}
	dangerSpan := gaugeSpan
	if cautionSpan > 0 && cautionSpan < dangerSpan {
		dangerSpan = cautionSpan
	}
	if dangerSpan <= 0 {
		return 0
	}
	return clamp(60-60*(distance-cautionSpan)/dangerSpan, 0, 60)
}

// Score combines every parameter into 0–100. The worst parameter weighs more
// than the average, so one toxic reading cannot hide behind six good ones.
func Score(w Water) float64 {
	total, worst := 0.0, 100.0
	for _, r := range Ranges {
		score := ParamScore(r, w.Value(r.Param))
		total += score
		if score < worst {
			worst = score
		}
	}
	average := total / float64(len(Ranges))
	return clamp(0.4*average+0.6*worst, 0, 100)
}

// Status names the water. The name follows the whole-number score the keeper
// sees, with one rule on top: water is only "pristine" when every reading is
// inside its ideal band. With a reading outside it, however slightly, the
// best the water can be is "good".
func Status(w Water) string {
	status := StatusForScore(math.Round(Score(w)))
	if status == StatusPristine && len(Concerns(w)) > 0 {
		return StatusGood
	}
	return status
}

// StatusForScore names a score on its own, without looking at the readings.
func StatusForScore(score float64) string {
	switch {
	case score >= 90:
		return StatusPristine
	case score >= 75:
		return StatusGood
	case score >= 55:
		return StatusFair
	case score >= 35:
		return StatusPoor
	default:
		return StatusToxic
	}
}

// Concern is one parameter outside its ideal band.
type Concern struct {
	Range  Range
	Value  float64 // as the keeper reads it
	Danger bool    // outside the warn band
	Low    bool    // below the band rather than above it
}

// Concerns lists the parameters outside their ideal band, worst first. They
// are judged on the readings as the keeper sees them.
func Concerns(w Water) []Concern {
	var result []Concern
	shown := w.Shown()
	for _, r := range Ranges {
		value := shown.Value(r.Param)
		if value >= r.IdealMin && value <= r.IdealMax {
			continue
		}
		result = append(result, Concern{
			Range:  r,
			Value:  value,
			Danger: value < r.WarnMin || value > r.WarnMax,
			Low:    value < r.IdealMin,
		})
	}
	// Small list: insertion sort by score keeps this dependency free.
	for i := 1; i < len(result); i++ {
		for j := i; j > 0 && ParamScore(result[j].Range, result[j].Value) < ParamScore(result[j-1].Range, result[j-1].Value); j-- {
			result[j], result[j-1] = result[j-1], result[j]
		}
	}
	return result
}

// ChangeWater replaces a share (0–1) of the water with tap water: waste is
// diluted, clarity jumps, pH, temperature and oxygen move toward the tap's.
func ChangeWater(w Water, share float64) Water {
	share = clamp(share, 0, 1)
	keep := 1 - share
	w.Ammonia *= keep
	w.Nitrite *= keep
	w.Nitrate *= keep
	w.Clarity += (100 - w.Clarity) * clamp(0.4+share, 0, 1)
	w.PH += (TapPH - w.PH) * share
	w.Temperature += (TapTemperature - w.Temperature) * share
	w.Oxygen += (TapOxygen - w.Oxygen) * share
	return w
}

// Overfeed fouls the water with rotting leftovers.
func Overfeed(w Water) Water {
	w.Ammonia += OverfeedAmmonia
	return w
}

// Bioload is the percentage of the tank's carrying capacity in use. Above
// 100 the tank is overstocked.
func Bioload(totalFishCM, volumeLitres float64, filterLevel int) float64 {
	if volumeLitres <= 0 {
		return 0
	}
	return totalFishCM / (volumeLitres * CMPerLitre * FilterBoost(filterLevel)) * 100
}
