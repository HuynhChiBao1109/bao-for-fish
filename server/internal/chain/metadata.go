package chain

import (
	"net/url"
	"strconv"
	"strings"
	"unicode"
)

// Fish is everything the token metadata and image show about one fish. The
// caller fills it from the game's own records; nothing here reads a database.
//
// Text fields are treated as untrusted (the name is chosen by a keeper) and
// are cleaned and escaped before they reach JSON or SVG.
type Fish struct {
	// TokenID is the ERC-721 token id, which is the fish's id in the game.
	TokenID uint64
	// InGame is false when the game has no fish with this id. Metadata and
	// SVG then describe a placeholder and ignore every game field below
	// except Genes.
	InGame bool

	Name        string
	SpeciesName string

	// How the fish is drawn: the fields of `FishLook` in client/src/api/types.ts.
	Body      string // guppy, tetra, betta, angel, goldfish, koi, discus, arowana
	Pattern   string // plain, stripes, spots, patches, gradient
	Fin       string // round, fork, veil, spike
	Primary   string // #rrggbb
	Secondary string // #rrggbb
	Accent    string // #rrggbb
	Shimmer   bool

	Sex        string // male, female
	Generation int
	// Genes is the DNA as 0x + 64 hex characters, as stored on-chain.
	Genes string

	// Game state, which changes as the fish is cared for.
	Level  int
	Stage  string // fry, juvenile, adult
	Rarity string // common, rare, epic, legendary
}

// TokenMetadata is the ERC-721 metadata JSON that wallets and marketplaces
// read from tokenURI (the OpenSea metadata standard).
type TokenMetadata struct {
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Image       string      `json:"image,omitempty"`
	ExternalURL string      `json:"external_url,omitempty"`
	Attributes  []Attribute `json:"attributes"`
}

// Attribute is one trait. Value is a string, or an int together with
// DisplayType "number".
type Attribute struct {
	TraitType   string `json:"trait_type"`
	Value       any    `json:"value"`
	DisplayType string `json:"display_type,omitempty"`
}

const (
	maxNameRunes  = 80
	maxLabelRunes = 60
)

// Metadata builds the metadata of one fish.
//
// publicAPIURL is the public base URL of the API including its version prefix
// (PUBLIC_API_URL, for example https://fish.example/api/v1); the image is
// served at <publicAPIURL>/metadata/fish/<id>/image.svg. frontendURL is ONE
// origin of the web app (not a comma-separated list); the fish's page is
// <frontendURL>/fish/<id>. A base URL that is not an absolute http(s) URL
// leaves its field out rather than publishing a broken link.
//
// Attributes come in two groups. Derived from DNA and never changing:
// Species, Body, Pattern, Fin, Sex, Generation, Genes. Game state: Level,
// Life stage, Rarity. A value the caller left empty is omitted.
func Metadata(fish Fish, publicAPIURL, frontendURL string) TokenMetadata {
	id := strconv.FormatUint(fish.TokenID, 10)
	metadata := TokenMetadata{
		Name:       tokenName(fish),
		Attributes: []Attribute{},
	}
	if base, ok := baseURL(publicAPIURL); ok {
		metadata.Image = base + "/metadata/fish/" + id + "/image.svg"
	}
	if base, ok := baseURL(frontendURL); ok {
		metadata.ExternalURL = base + "/fish/" + id
	}

	text := func(trait, value string) {
		if value != "" {
			metadata.Attributes = append(metadata.Attributes, Attribute{TraitType: trait, Value: value})
		}
	}
	number := func(trait string, value int) {
		metadata.Attributes = append(metadata.Attributes, Attribute{TraitType: trait, Value: value, DisplayType: "number"})
	}
	genes := ""
	if hash32Pattern.MatchString(fish.Genes) {
		genes = strings.ToLower(fish.Genes)
	}

	if !fish.InGame {
		metadata.Description = "A fish from Bao for Fish, a fish-keeping game. The game has no record of this fish right now."
		text("Genes", genes)
		return metadata
	}

	species := cleanText(fish.SpeciesName, maxLabelRunes)
	subject := fishName(fish)
	if species != "" {
		subject += " (" + species + ")"
	}
	metadata.Description = subject + " lives in Bao for Fish, a fish-keeping game. " +
		"Its DNA is stored on-chain and never changes. " +
		"Its level and life stage change with the care it gets in the game."

	text("Species", species)
	text("Body", label(fish.Body))
	text("Pattern", label(fish.Pattern))
	text("Fin", label(fish.Fin))
	text("Sex", label(fish.Sex))
	if fish.Generation >= 0 {
		number("Generation", fish.Generation)
	}
	text("Genes", genes)

	if fish.Level > 0 {
		number("Level", fish.Level)
	}
	text("Life stage", label(fish.Stage))
	text("Rarity", label(fish.Rarity))
	return metadata
}

// fishName is the fish's own name, or "Bao Fish" when it has none.
func fishName(fish Fish) string {
	if fish.InGame {
		if name := cleanText(fish.Name, maxNameRunes); name != "" {
			return name
		}
	}
	return "Bao Fish"
}

// tokenName is the name of the token: the fish's name and its id, because
// names are not unique.
func tokenName(fish Fish) string {
	return fishName(fish) + " #" + strconv.FormatUint(fish.TokenID, 10)
}

// labels overrides the plain capitalisation of a code where the code is not
// the word people use.
var labels = map[string]string{
	"angel": "Angelfish",
}

// label turns one of the game's codes into words: "legendary" → "Legendary",
// "fin_rot" → "Fin rot". An empty code stays empty.
func label(code string) string {
	code = strings.ToLower(cleanText(code, maxLabelRunes))
	if known, ok := labels[code]; ok {
		return known
	}
	words := strings.Join(strings.FieldsFunc(code, func(r rune) bool { return r == '_' || r == '-' || r == ' ' }), " ")
	if words == "" {
		return ""
	}
	runes := []rune(words)
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

// baseURL validates a configured base URL and removes its trailing slashes.
func baseURL(raw string) (string, bool) {
	raw = strings.TrimRight(strings.TrimSpace(raw), "/")
	if raw == "" || strings.ContainsAny(raw, ", \t\r\n*\"<>") {
		return "", false
	}
	parsed, err := url.Parse(raw)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", false
	}
	if parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
		return "", false
	}
	return raw, true
}

// cleanText makes untrusted text safe to show: valid UTF-8, no control or
// invisible formatting characters (which could reorder or hide text), single
// spaces, and at most limit characters (limit must be at least 1; longer text
// ends in "…"). Escaping for JSON or XML is a separate step.
func cleanText(text string, limit int) string {
	text = strings.ToValidUTF8(text, "")
	out := make([]rune, 0, limit)
	pendingSpace := false
	truncated := false
	for _, r := range text {
		switch {
		case unicode.IsSpace(r):
			pendingSpace = true
			continue
		case unicode.IsControl(r), r == 0xFFFE, r == 0xFFFF:
			continue
		case unicode.Is(unicode.Cf, r) && r != 0x200C && r != 0x200D:
			// Format characters: bidi overrides, zero-width marks, tags.
			// The two joiners stay because emoji and several scripts need them.
			continue
		}
		needed := 1
		if pendingSpace && len(out) > 0 {
			needed = 2
		}
		if len(out)+needed > limit {
			truncated = true
			break
		}
		if needed == 2 {
			out = append(out, ' ')
		}
		pendingSpace = false
		out = append(out, r)
	}
	if truncated {
		if len(out) >= limit {
			out = out[:limit-1]
		}
		out = append(out, '…')
	}
	return string(out)
}
