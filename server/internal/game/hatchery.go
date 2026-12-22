package game

// Chance is one option of a weighted roll. Weights of a table add up to 1.
type Chance struct {
	Key    string
	Chance float64
}

// pick rolls a weighted table. The last entry absorbs rounding.
func pick(table []Chance, r Rand) string {
	if len(table) == 0 {
		return ""
	}
	roll := r.Float64()
	for _, option := range table {
		if roll < option.Chance {
			return option.Key
		}
		roll -= option.Chance
	}
	return table[len(table)-1].Key
}

// EggPool is what a shop egg can hatch into.
type EggPool struct {
	// RarityOdds is the chance of each fish rarity.
	RarityOdds []Chance
	// SpeciesWeight is the relative weight of a species by the species' own rarity.
	SpeciesWeight map[string]float64
}

var eggPools = map[string]EggPool{
	ItemMysteryEgg: {
		RarityOdds:    []Chance{{RarityCommon, 0.70}, {RarityRare, 0.22}, {RarityEpic, 0.07}, {RarityLegendary, 0.01}},
		SpeciesWeight: map[string]float64{RarityCommon: 50, RarityRare: 30, RarityEpic: 15, RarityLegendary: 5},
	},
	ItemRareEgg: {
		RarityOdds:    []Chance{{RarityRare, 0.65}, {RarityEpic, 0.28}, {RarityLegendary, 0.07}},
		SpeciesWeight: map[string]float64{RarityCommon: 20, RarityRare: 40, RarityEpic: 30, RarityLegendary: 10},
	},
	ItemRoyalEgg: {
		RarityOdds:    []Chance{{RarityEpic, 0.70}, {RarityLegendary, 0.30}},
		SpeciesWeight: map[string]float64{RarityCommon: 5, RarityRare: 25, RarityEpic: 40, RarityLegendary: 30},
	},
}

// EggPoolFor returns the pool of a shop egg.
func EggPoolFor(itemCode string) (EggPool, bool) {
	pool, ok := eggPools[itemCode]
	return pool, ok
}

// SpeciesOdds turns the pool's weights into a chance per species.
func (p EggPool) SpeciesOdds() []Chance {
	total := 0.0
	for _, s := range SpeciesList {
		total += p.SpeciesWeight[s.Rarity]
	}
	odds := make([]Chance, 0, len(SpeciesList))
	for _, s := range SpeciesList {
		if weight := p.SpeciesWeight[s.Rarity]; weight > 0 && total > 0 {
			odds = append(odds, Chance{Key: s.Code, Chance: weight / total})
		}
	}
	return odds
}

// Roll picks the species and the rarity of a shop egg.
func (p EggPool) Roll(r Rand) (speciesCode, rarity string) {
	return pick(p.SpeciesOdds(), r), pick(p.RarityOdds, r)
}

// HousePool is what Bao's Hatchery stocks on the market.
var HousePool = EggPool{
	RarityOdds:    []Chance{{RarityCommon, 0.50}, {RarityRare, 0.30}, {RarityEpic, 0.15}, {RarityLegendary, 0.05}},
	SpeciesWeight: map[string]float64{RarityCommon: 35, RarityRare: 30, RarityEpic: 22, RarityLegendary: 13},
}

// BreedingSpeciesOdds: the egg takes the species of one of its parents.
func BreedingSpeciesOdds(motherSpecies, fatherSpecies string) []Chance {
	if motherSpecies == fatherSpecies {
		return []Chance{{Key: motherSpecies, Chance: 1}}
	}
	return []Chance{{Key: motherSpecies, Chance: 0.5}, {Key: fatherSpecies, Chance: 0.5}}
}

// BreedingRarityOdds: 42% the mother's rarity, 42% the father's, 6% one step
// above the rarer parent and 10% one step below the more common one. Steps
// that fall off the scale stay with that parent.
func BreedingRarityOdds(motherRarity, fatherRarity string) []Chance {
	mother, father := RarityRank(motherRarity), RarityRank(fatherRarity)
	high, low := max(mother, father), min(mother, father)
	weights := make([]float64, len(Rarities))
	weights[mother] += 0.42
	weights[father] += 0.42
	weights[min(high+1, len(Rarities)-1)] += 0.06
	weights[max(low-1, 0)] += 0.10

	odds := make([]Chance, 0, len(Rarities))
	for i, weight := range weights {
		if weight > 0 {
			odds = append(odds, Chance{Key: Rarities[i], Chance: weight})
		}
	}
	return odds
}

// RollBreeding picks the species and rarity of a bred egg.
func RollBreeding(motherSpecies, fatherSpecies, motherRarity, fatherRarity string, r Rand) (speciesCode, rarity string) {
	return pick(BreedingSpeciesOdds(motherSpecies, fatherSpecies), r), pick(BreedingRarityOdds(motherRarity, fatherRarity), r)
}

// HousePrice is the asking price of a fish stocked by Bao's Hatchery.
func HousePrice(speciesRarity, fishRarity, stage string, r Rand) int {
	base := map[string]float64{RarityCommon: 40, RarityRare: 110, RarityEpic: 280, RarityLegendary: 700}[fishRarity]
	if base == 0 {
		base = 40
	}
	speciesFactor := map[string]float64{RarityCommon: 1, RarityRare: 1.15, RarityEpic: 1.35, RarityLegendary: 1.6}[speciesRarity]
	if speciesFactor == 0 {
		speciesFactor = 1
	}
	stageFactor := 1.0
	if stage != "adult" {
		stageFactor = 0.8
	}
	price := base * speciesFactor * stageFactor * (0.9 + 0.2*r.Float64())
	rounded := int(price/5+0.5) * 5
	return max(MarketMinPrice, min(MarketMaxPrice, rounded))
}
