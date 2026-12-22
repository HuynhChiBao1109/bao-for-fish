package game

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"strings"
)

// Genes is the DNA of a fish: 32 bytes that become the on-chain uint256
// `genes` value when the fish is minted. The look, the sex and the individual
// size are all derived from it and never stored separately as truth.
//
// Layout (one trait per group; crossover inherits a whole group from one parent):
//
//	byte 0      pattern
//	byte 1      fin
//	bytes 2–3   primary colour (palette entry, shade)
//	bytes 4–5   secondary colour (palette entry, shade)
//	bytes 6–7   accent colour (palette entry, shade)
//	byte 8      shimmer
//	byte 9      individual size
//	bytes 10–30 reserved, inherited byte by byte
//	byte 31     sex (odd = male, even = female)
type Genes [32]byte

const (
	genePattern   = 0
	geneFin       = 1
	genePrimary   = 2
	geneSecondary = 4
	geneAccent    = 6
	geneShimmer   = 8
	geneSize      = 9
	geneSex       = 31

	shimmerBelow = 48 // of 256: about 19% of fish shimmer
)

// geneGroups are the byte ranges inherited together during crossover.
var geneGroups = func() [][2]int {
	groups := [][2]int{{0, 1}, {1, 2}, {2, 4}, {4, 6}, {6, 8}, {8, 9}, {9, 10}}
	for i := 10; i < 32; i++ {
		groups = append(groups, [2]int{i, i + 1})
	}
	return groups
}()

// Hex renders the genes as 0x + 64 hex characters.
func (g Genes) Hex() string {
	return "0x" + hex.EncodeToString(g[:])
}

// ParseGenes reads the 0x + 64 hex form.
func ParseGenes(value string) (Genes, bool) {
	var genes Genes
	value = strings.TrimPrefix(strings.TrimSpace(value), "0x")
	if len(value) != 64 {
		return genes, false
	}
	raw, err := hex.DecodeString(value)
	if err != nil {
		return genes, false
	}
	copy(genes[:], raw)
	return genes, true
}

// RandomGenes rolls fresh DNA.
func RandomGenes(r Rand) Genes {
	var genes Genes
	for i := 0; i < len(genes); i += 8 {
		word := r.Uint64()
		for j := 0; j < 8; j++ {
			genes[i+j] = byte(word >> (8 * j))
		}
	}
	return genes
}

// GenesFromSeed derives stable DNA from text, used to give old database rows
// the same genes on every run.
func GenesFromSeed(seed string) Genes {
	return Genes(sha256.Sum256([]byte("bao-for-fish/genes/" + seed)))
}

// CrossGenes builds the DNA of an egg: every trait comes from the mother or
// the father with equal chance, and occasionally mutates into something new.
func CrossGenes(mother, father Genes, r Rand) Genes {
	var child Genes
	for _, group := range geneGroups {
		source := mother
		if r.IntN(2) == 1 {
			source = father
		}
		copy(child[group[0]:group[1]], source[group[0]:group[1]])
		if r.Float64() < GeneMutationChance {
			for i := group[0]; i < group[1]; i++ {
				child[i] = byte(r.IntN(256))
			}
		}
	}
	return child
}

// Sex reads the sex gene.
func (g Genes) Sex() string {
	if g[geneSex]&1 == 1 {
		return SexMale
	}
	return SexFemale
}

// WithSex returns the genes with the sex gene set.
func (g Genes) WithSex(sex string) Genes {
	g[geneSex] &^= 1
	if sex == SexMale {
		g[geneSex] |= 1
	}
	return g
}

// SizeFactor is the individual size of the fish relative to its species:
// 0.90 to 1.10.
func (g Genes) SizeFactor() float64 {
	return 0.9 + 0.2*float64(g[geneSize])/255
}

// Look is how a fish is drawn.
type Look struct {
	Body      string
	Pattern   string
	Fin       string
	Primary   string
	Secondary string
	Accent    string
	Shimmer   bool
}

var (
	Patterns = []string{"plain", "stripes", "spots", "patches", "gradient"}
	Fins     = []string{"round", "fork", "veil", "spike"}
)

// hsl is one palette entry: hue 0–360, saturation and lightness 0–100.
type hsl struct{ h, s, l float64 }

// The palettes are tuned for the dark teal water of the game: every colour is
// light or vivid enough to stay readable on it, and no body colour sits in
// the teal hue band.
var (
	// Body colours.
	primaryPalette = []hsl{
		{8, 86, 66},   // coral
		{16, 90, 61},  // vermilion
		{28, 94, 61},  // tangerine
		{40, 95, 60},  // amber
		{48, 96, 62},  // sunflower
		{54, 90, 74},  // lemon cream
		{82, 68, 62},  // lime
		{135, 58, 66}, // spring green
		{158, 62, 74}, // mint
		{200, 88, 68}, // sky
		{214, 90, 67}, // azure
		{232, 86, 73}, // periwinkle
		{262, 82, 73}, // violet
		{290, 70, 71}, // orchid
		{336, 86, 71}, // rose
		{352, 82, 62}, // crimson
		{40, 32, 90},  // pearl
		{210, 20, 80}, // silver
	}
	// Soft tints for the belly and the pattern.
	secondaryPalette = []hsl{
		{36, 100, 88},  // cream
		{50, 100, 84},  // butter
		{16, 100, 86},  // peach
		{340, 100, 90}, // blush
		{190, 80, 86},  // ice
		{210, 100, 90}, // frost
		{150, 60, 86},  // seafoam
		{270, 80, 90},  // lilac
		{0, 0, 96},     // white
		{30, 42, 80},   // sand
		{48, 95, 70},   // gold
		{204, 30, 76},  // pewter
	}
	// Vivid colours for fins and markings.
	accentPalette = []hsl{
		{4, 92, 62},    // flame
		{22, 100, 58},  // orange
		{45, 100, 55},  // gold
		{330, 92, 64},  // hot pink
		{280, 85, 68},  // purple
		{205, 100, 62}, // electric blue
		{165, 85, 60},  // aqua
		{95, 72, 56},   // leaf
		{350, 90, 61},  // ruby
		{240, 90, 73},  // indigo
		{0, 0, 98},     // white
	}
)

// LookOf derives the drawing of a fish from its genes. The body shape comes
// from the species.
func LookOf(genes Genes, body string) Look {
	return Look{
		Body:      body,
		Pattern:   Patterns[int(genes[genePattern])%len(Patterns)],
		Fin:       Fins[int(genes[geneFin])%len(Fins)],
		Primary:   colourGene(primaryPalette, genes[genePrimary], genes[genePrimary+1], 5),
		Secondary: colourGene(secondaryPalette, genes[geneSecondary], genes[geneSecondary+1], 3),
		Accent:    colourGene(accentPalette, genes[geneAccent], genes[geneAccent+1], 4),
		Shimmer:   genes[geneShimmer] < shimmerBelow,
	}
}

// colourGene picks a palette entry and nudges its lightness by up to ±spread.
func colourGene(palette []hsl, entry, shade byte, spread int) string {
	colour := palette[int(entry)%len(palette)]
	offset := float64(int(shade)%(2*spread+1) - spread)
	return hslToHex(colour.h, colour.s, math.Max(0, math.Min(100, colour.l+offset)))
}

func hslToHex(h, s, l float64) string {
	s /= 100
	l /= 100
	chroma := (1 - math.Abs(2*l-1)) * s
	sector := math.Mod(h, 360) / 60
	x := chroma * (1 - math.Abs(math.Mod(sector, 2)-1))
	var r, g, b float64
	switch {
	case sector < 1:
		r, g, b = chroma, x, 0
	case sector < 2:
		r, g, b = x, chroma, 0
	case sector < 3:
		r, g, b = 0, chroma, x
	case sector < 4:
		r, g, b = 0, x, chroma
	case sector < 5:
		r, g, b = x, 0, chroma
	default:
		r, g, b = chroma, 0, x
	}
	m := l - chroma/2
	channel := func(v float64) int { return int(math.Round(math.Max(0, math.Min(1, v+m)) * 255)) }
	return fmt.Sprintf("#%02x%02x%02x", channel(r), channel(g), channel(b))
}

// brandLook is the fixed look of one member of the demo cast.
type brandLook struct {
	species                    string
	sex                        string
	pattern, fin               byte
	primary, secondary, accent byte
	shimmer                    bool
}

// The demo cast keeps the brand's colours: Bao mint and aqua, Cloud blue,
// Sunny amber and flame, Moss green.
var brandCast = map[string]brandLook{
	"Bao":   {species: SpeciesGuppy, sex: SexMale, pattern: 4, fin: 2, primary: 8, secondary: 6, accent: 6, shimmer: true},
	"Cloud": {species: SpeciesAngelfish, sex: SexFemale, pattern: 1, fin: 3, primary: 10, secondary: 5, accent: 5},
	"Sunny": {species: SpeciesBetta, sex: SexMale, pattern: 4, fin: 2, primary: 3, secondary: 0, accent: 0},
	"Moss":  {species: SpeciesTetra, sex: SexFemale, pattern: 0, fin: 1, primary: 7, secondary: 6, accent: 7},
}

// BrandGenes stamps the brand look of a demo cast member onto base genes.
// The reserved bytes of base are kept, so every keeper's Bao has its own DNA
// but the same face. ok is false when the name and species are not a cast member.
func BrandGenes(name, speciesCode string, base Genes) (Genes, bool) {
	look, ok := brandCast[name]
	if !ok || look.species != speciesCode {
		return base, false
	}
	base[genePattern] = look.pattern
	base[geneFin] = look.fin
	base[genePrimary], base[genePrimary+1] = look.primary, 5       // shade 5 = no lightness change
	base[geneSecondary], base[geneSecondary+1] = look.secondary, 3 // shade 3 = no lightness change
	base[geneAccent], base[geneAccent+1] = look.accent, 4          // shade 4 = no lightness change
	base[geneShimmer] = 255
	if look.shimmer {
		base[geneShimmer] = 0
	}
	base[geneSize] = 128
	return base.WithSex(look.sex), true
}

// fryNames are given to hatchlings the keeper does not name.
var fryNames = []string{
	"Pebble", "Miso", "Nori", "Bubbles", "Mochi", "Pip", "Finn", "Coral", "Dumpling", "Sesame",
	"Ripple", "Tofu", "Wasabi", "Boba", "Ginger", "Lotus", "Momo", "Yuzu", "Taro", "Koko",
	"Pearl", "Sprout", "Marble", "Biscuit", "Sushi", "Plum", "Reed", "Dew", "Clover", "Nugget",
}

// NameFor picks a default name from the genes, so the same egg always
// hatches with the same suggestion.
func NameFor(genes Genes) string {
	return fryNames[nameIndex(genes)]
}

func nameIndex(genes Genes) int {
	return (int(genes[10])<<8 | int(genes[11])) % len(fryNames)
}

// NameKey is how names are compared when a new one must not repeat: without
// regard to case or surrounding spaces.
func NameKey(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}

// FreeName picks the default name for these genes, or the next one on the
// list when that name is taken, so two fish side by side do not share a name.
// taken holds NameKey values; the name picked is added to it. When every name
// on the list is taken the genes' own name is returned.
func FreeName(genes Genes, taken map[string]bool) string {
	start := nameIndex(genes)
	for step := range fryNames {
		name := fryNames[(start+step)%len(fryNames)]
		if !taken[NameKey(name)] {
			taken[NameKey(name)] = true
			return name
		}
	}
	return fryNames[start]
}
