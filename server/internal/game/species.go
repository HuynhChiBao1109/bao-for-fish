package game

import "strings"

// Species is one kind of fish a keeper can own.
type Species struct {
	Code        string
	Name        string
	Body        string
	Rarity      string
	AdultSizeCM float64
	TempMin     float64
	TempMax     float64
	PHMin       float64
	PHMax       float64
	Diet        string
	Temperament string
	Description string
}

const (
	SpeciesGuppy     = "cloudscale_guppy"
	SpeciesTetra     = "deepwood_tetra"
	SpeciesBetta     = "firetail_betta"
	SpeciesAngelfish = "azurefin_angelfish"
	SpeciesGoldfish  = "moonlit_goldfish"
	SpeciesKoi       = "coral_koi"
	SpeciesDiscus    = "pearl_discus"
	SpeciesDragon    = "bao_dragonfish"
)

// SpeciesList is every species in catalog order. All temperature ranges
// overlap at 25–26 °C, so one well-kept community tank suits every fish.
var SpeciesList = []Species{
	{
		Code: SpeciesGuppy, Name: "Cloudscale Guppy", Body: "guppy", Rarity: RarityCommon,
		AdultSizeCM: 5, TempMin: 21, TempMax: 28, PHMin: 6.8, PHMax: 7.8,
		Diet: "omnivore", Temperament: "peaceful",
		Description: "A hardy little fish with a fan tail that forgives a beginner's mistakes.",
	},
	{
		Code: SpeciesTetra, Name: "Deepwood Tetra", Body: "tetra", Rarity: RarityCommon,
		AdultSizeCM: 4, TempMin: 21, TempMax: 27, PHMin: 6.0, PHMax: 7.4,
		Diet: "omnivore", Temperament: "shy",
		Description: "A small schooling fish that feels safest among plants and tank mates.",
	},
	{
		Code: SpeciesBetta, Name: "Firetail Betta", Body: "betta", Rarity: RarityRare,
		AdultSizeCM: 7, TempMin: 24, TempMax: 30, PHMin: 6.5, PHMax: 7.5,
		Diet: "carnivore", Temperament: "semi-aggressive",
		Description: "A proud fish with flowing fins that needs warm, calm water.",
	},
	{
		Code: SpeciesAngelfish, Name: "Azurefin Angelfish", Body: "angel", Rarity: RarityRare,
		AdultSizeCM: 15, TempMin: 24, TempMax: 29, PHMin: 6.2, PHMax: 7.5,
		Diet: "omnivore", Temperament: "semi-aggressive",
		Description: "A tall, graceful fish that glides slowly and wants room to turn.",
	},
	{
		Code: SpeciesGoldfish, Name: "Moonlit Goldfish", Body: "goldfish", Rarity: RarityEpic,
		AdultSizeCM: 18, TempMin: 18, TempMax: 26, PHMin: 7.0, PHMax: 8.0,
		Diet: "omnivore", Temperament: "peaceful",
		Description: "A round, friendly fish that eats a lot and dirties the water quickly.",
	},
	{
		Code: SpeciesKoi, Name: "Coral Koi", Body: "koi", Rarity: RarityEpic,
		AdultSizeCM: 30, TempMin: 18, TempMax: 26, PHMin: 7.0, PHMax: 8.0,
		Diet: "omnivore", Temperament: "peaceful",
		Description: "A large, calm fish with bold patches that needs a big tank and a strong filter.",
	},
	{
		Code: SpeciesDiscus, Name: "Pearl Discus", Body: "discus", Rarity: RarityLegendary,
		AdultSizeCM: 16, TempMin: 25, TempMax: 30, PHMin: 6.0, PHMax: 7.2,
		Diet: "carnivore", Temperament: "shy",
		Description: "A disc-shaped showpiece that only thrives in warm, very clean water.",
	},
	{
		Code: SpeciesDragon, Name: "Bao Dragonfish", Body: "arowana", Rarity: RarityLegendary,
		AdultSizeCM: 45, TempMin: 24, TempMax: 30, PHMin: 6.5, PHMax: 7.5,
		Diet: "carnivore", Temperament: "semi-aggressive",
		Description: "A long, armoured surface hunter that outgrows every tank but the largest.",
	},
}

var speciesByCode = func() map[string]Species {
	index := make(map[string]Species, len(SpeciesList))
	for _, s := range SpeciesList {
		index[s.Code] = s
	}
	return index
}()

// SpeciesByCode looks a species up.
func SpeciesByCode(code string) (Species, bool) {
	s, ok := speciesByCode[code]
	return s, ok
}

// MustSpecies returns the species, or the first catalog species for an
// unknown code so a corrupt row can never break a snapshot.
func MustSpecies(code string) Species {
	if s, ok := speciesByCode[code]; ok {
		return s
	}
	return SpeciesList[0]
}

// legacySpeciesNames maps the species names stored by the first version of
// the game to today's codes.
var legacySpeciesNames = map[string]string{
	"cloudscale fish": SpeciesGuppy,
	"azurefin fish":   SpeciesAngelfish,
	"firetail fish":   SpeciesBetta,
	"deepwood fish":   SpeciesTetra,
}

// SpeciesCodeForLegacyName finds the species for a free-text species name
// from an old database row. Unknown names become the hardiest species.
func SpeciesCodeForLegacyName(name string) string {
	normal := strings.ToLower(strings.TrimSpace(name))
	if code, ok := legacySpeciesNames[normal]; ok {
		return code
	}
	for _, s := range SpeciesList {
		if strings.ToLower(s.Name) == normal || s.Code == normal {
			return s.Code
		}
	}
	// Same brand word, different suffix ("Moonlit Fish" → Moonlit Goldfish).
	if first, _, _ := strings.Cut(normal, " "); first != "" {
		for _, s := range SpeciesList {
			if strings.HasPrefix(strings.ToLower(s.Name), first+" ") {
				return s.Code
			}
		}
	}
	return SpeciesGuppy
}

// Disease describes one illness.
type Disease struct {
	Code         string
	Name         string
	Symptoms     string
	Cause        string
	Treatment    string
	Contagious   bool
	MedicineCode string
}

var Diseases = []Disease{
	{
		Code: "ich", Name: "Ich (white spot)",
		Symptoms:   "White dots like grains of salt on the body and fins. The fish rubs itself against plants and stones.",
		Cause:      "Water colder or warmer than the species can stand. It spreads to other fish in the same tank.",
		Treatment:  "Move the fish to quarantine, give it Ich Remedy, and bring the tank back into the species' temperature range.",
		Contagious: true, MedicineCode: "ich_remedy",
	},
	{
		Code: "fin_rot", Name: "Fin rot",
		Symptoms:   "Frayed, milky fin edges that get shorter day by day.",
		Cause:      "Ammonia or nitrite above 0.5 ppm, or very cloudy water.",
		Treatment:  "Give the fish Fin Tonic, then change the water and clean the filter so it does not come back.",
		Contagious: false, MedicineCode: "fin_tonic",
	},
	{
		Code: "bloat", Name: "Bloat",
		Symptoms:   "A swollen belly. The fish floats awkwardly and loses interest in food.",
		Cause:      "Feeding a fish that is already full.",
		Treatment:  "Give the fish an Epsom Salt Bath and feed it only when its fullness is below 90.",
		Contagious: false, MedicineCode: "epsom_salt",
	},
}

// DiseaseByCode looks a disease up.
func DiseaseByCode(code string) (Disease, bool) {
	for _, d := range Diseases {
		if d.Code == code {
			return d, true
		}
	}
	return Disease{}, false
}

// DiseaseLabel is the disease name used inside sentences ("ich", "fin rot").
func DiseaseLabel(code string) string {
	switch code {
	case "ich":
		return "ich"
	case "fin_rot":
		return "fin rot"
	case "bloat":
		return "bloat"
	default:
		return code
	}
}

// TankTier is one size of display tank.
type TankTier struct {
	Tier         string
	Name         string
	VolumeLitres int
	Capacity     int
	ItemCode     string
}

const (
	TierNano     = "nano"
	TierStandard = "standard"
	TierLarge    = "large"
	TierReef     = "reef"
)

// TankTiers in upgrade order. Every keeper starts with the standard tank;
// the nano tier is kept for completeness and has no keeper today.
var TankTiers = []TankTier{
	{Tier: TierNano, Name: "Nano Tank", VolumeLitres: 20, Capacity: 4},
	{Tier: TierStandard, Name: "Standard Tank", VolumeLitres: 60, Capacity: 8},
	{Tier: TierLarge, Name: "Large Tank", VolumeLitres: 120, Capacity: 14, ItemCode: "tank_large"},
	{Tier: TierReef, Name: "Reef Tank", VolumeLitres: 240, Capacity: 24, ItemCode: "tank_reef"},
}

// TierIndex is the position of a tier in the upgrade order (-1 if unknown).
func TierIndex(tier string) int {
	for i, t := range TankTiers {
		if t.Tier == tier {
			return i
		}
	}
	return -1
}

// TierByCode returns a tier, falling back to the standard tank.
func TierByCode(tier string) TankTier {
	if i := TierIndex(tier); i >= 0 {
		return TankTiers[i]
	}
	return TankTiers[1]
}
