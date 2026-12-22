package chain

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

// The picture is a square card: lit water, the fish drawn exactly as the
// game's FishSprite draws it, and a caption. It is one static SVG document
// with no scripts, animation, external references or embedded fonts, so
// wallets and marketplaces can show it as an image.

const (
	imageSize = 600
	// fishScale is how much the 200 × 120 sprite is enlarged for an adult.
	fishScale = 2.7
	// fishCentreX, fishCentreY is where the middle of the sprite lands.
	fishCentreX = 300
	fishCentreY = 266

	fontFamily = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

	// Fallback colours for a fish whose colours are missing or malformed:
	// the mint, seafoam and aqua of Bao, the game's mascot.
	defaultPrimary   = "#94e6c8"
	defaultSecondary = "#c6f1db"
	defaultAccent    = "#42f0c4"

	captionNameRunes    = 30
	captionSpeciesRunes = 40
)

var colourPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// stageScales matches FishPlate in the client: young fish are drawn smaller.
var stageScales = map[string]float64{"fry": 0.55, "juvenile": 0.78, "adult": 1}

// rarityColours are the --rarity-* design tokens of the client.
var rarityColours = map[string]string{
	"common":    "#a6c4c6",
	"rare":      "#7fbcff",
	"epic":      "#c9a8ff",
	"legendary": "#ffc861",
}

// Positions of the pattern marks, from FishSprite.tsx.
var (
	stripeXs = []float64{150, 128, 106, 86}
	spots    = [][3]float64{{140, 47, 5}, {124, 58, 6}, {108, 46, 5}, {98, 66, 5}, {128, 74, 4.5}, {147, 69, 4}, {112, 72, 4}}
)

// SVG draws the fish as a standalone 600 × 600 SVG document.
//
// The output depends only on its argument. Every piece of text is cleaned
// and XML-escaped, and a colour that is not exactly #rrggbb is replaced by a
// default, so no field can add markup to the document.
func SVG(fish Fish) []byte {
	var b strings.Builder
	b.Grow(4096)

	b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600" role="img">`)
	b.WriteString(`<title>` + escapeXML(tokenName(fish)) + `</title>`)

	species := ""
	if fish.InGame {
		species = cleanText(fish.SpeciesName, captionSpeciesRunes)
	}
	if species != "" {
		b.WriteString(`<desc>` + escapeXML(species+", a fish from Bao for Fish") + `</desc>`)
	} else {
		b.WriteString(`<desc>A fish from Bao for Fish</desc>`)
	}

	// A fish the game does not know is drawn as the outline of a guppy,
	// whatever the other fields say.
	shape := shapeFor("guppy")
	if fish.InGame {
		shape = shapeFor(fish.Body)
	}
	secondary := colour(fish.Secondary, defaultSecondary)
	gradient := fish.InGame && fish.Pattern == "gradient"

	b.WriteString(`<defs>`)
	b.WriteString(`<linearGradient id="bf-water" x1="0" y1="0" x2="0" y2="1">` +
		`<stop offset="0" stop-color="#17899a"/><stop offset="0.58" stop-color="#0c5873"/><stop offset="1" stop-color="#093f5b"/>` +
		`</linearGradient>`)
	b.WriteString(`<radialGradient id="bf-light" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(132 -60) scale(720 540)">` +
		`<stop offset="0" stop-color="#befff4" stop-opacity="0.34"/><stop offset="0.62" stop-color="#befff4" stop-opacity="0"/>` +
		`</radialGradient>`)
	b.WriteString(`<linearGradient id="bf-shade" x1="0" y1="0" x2="0" y2="1">` +
		`<stop offset="0" stop-color="#061c26" stop-opacity="0"/><stop offset="1" stop-color="#061c26" stop-opacity="0.6"/>` +
		`</linearGradient>`)
	if fish.InGame {
		b.WriteString(`<clipPath id="bf-body"><path d="` + shape.body + `"/></clipPath>`)
	}
	if gradient {
		b.WriteString(`<linearGradient id="bf-fade" x1="60" y1="0" x2="150" y2="0" gradientUnits="userSpaceOnUse">` +
			`<stop offset="0" stop-color="` + secondary + `" stop-opacity="0.95"/><stop offset="1" stop-color="` + secondary + `" stop-opacity="0"/>` +
			`</linearGradient>`)
	}
	b.WriteString(`</defs>`)

	// Water, a shaft of lamp light from the top-left, and a few bubbles.
	b.WriteString(`<rect width="600" height="600" fill="url(#bf-water)"/>`)
	b.WriteString(`<rect width="600" height="600" fill="url(#bf-light)"/>`)
	b.WriteString(`<g fill="#ffffff" fill-opacity="0.1" stroke="#ffffff" stroke-opacity="0.34" stroke-width="1.5">` +
		`<circle cx="508" cy="186" r="7"/><circle cx="526" cy="148" r="10"/><circle cx="510" cy="112" r="5"/><circle cx="531" cy="90" r="3.5"/>` +
		`<circle cx="84" cy="424" r="6"/><circle cx="100" cy="398" r="3.5"/>` +
		`</g>`)

	if fish.InGame {
		writeFish(&b, fish, shape)
	} else {
		writePlaceholder(&b, shape)
	}

	b.WriteString(`<rect y="400" width="600" height="200" fill="url(#bf-shade)"/>`)
	writeCaption(&b, fish, species)

	b.WriteString(`</svg>`)
	return []byte(b.String())
}

// writeFish draws the sprite, element for element as FishSprite.tsx does:
// tail, fins, body with its pattern and shading, pectoral fin, eye.
func writeFish(b *strings.Builder, fish Fish, shape fishShape) {
	primary := colour(fish.Primary, defaultPrimary)
	secondary := colour(fish.Secondary, defaultSecondary)
	accent := colour(fish.Accent, defaultAccent)

	scale := fishScale
	if stage, ok := stageScales[fish.Stage]; ok {
		scale *= stage
	}
	b.WriteString(`<g transform="` + spriteTransform(scale) + `">`)

	tail := tailPath(fish.Fin, shape.tailX, shape.tailY, shape.tailScale)
	innerTail := tailPath(fish.Fin, shape.tailX-float64(3*shape.tailScale), shape.tailY, float64(shape.tailScale*0.58))
	b.WriteString(`<path d="` + tail + `" fill="` + accent + `"/>`)
	b.WriteString(`<path d="` + innerTail + `" fill="` + secondary + `" opacity="0.5"/>`)

	b.WriteString(`<path d="` + shape.dorsal + `" fill="` + accent + `"/>`)
	b.WriteString(`<path d="` + shape.ventral + `" fill="` + accent + `" opacity="0.9"/>`)
	for _, whisker := range shape.whiskers {
		b.WriteString(`<path d="` + whisker + `" fill="none" stroke="` + accent + `" stroke-width="2" stroke-linecap="round"/>`)
	}

	b.WriteString(`<path d="` + shape.body + `" fill="` + primary + `"/>`)
	b.WriteString(`<g clip-path="url(#bf-body)">`)
	switch fish.Pattern {
	case "stripes":
		for _, x := range stripeXs {
			b.WriteString(`<path d="M` + num(x) + ` 0L` + num(x-12) + ` 120L` + num(x-23) + ` 120L` + num(x-11) + ` 0Z" fill="` + secondary + `" opacity="0.62"/>`)
		}
	case "spots":
		for _, spot := range spots {
			b.WriteString(`<circle cx="` + num(spot[0]) + `" cy="` + num(spot[1]) + `" r="` + num(spot[2]) + `" fill="` + secondary + `" opacity="0.78"/>`)
		}
	case "patches":
		b.WriteString(`<g fill="` + secondary + `" opacity="0.82">` +
			`<ellipse cx="132" cy="44" rx="17" ry="11" transform="rotate(-12 132 44)"/>` +
			`<ellipse cx="102" cy="70" rx="19" ry="11" transform="rotate(10 102 70)"/>` +
			`<ellipse cx="152" cy="72" rx="9" ry="6"/>` +
			`</g>`)
	case "gradient":
		b.WriteString(`<rect x="0" y="0" width="200" height="120" fill="url(#bf-fade)"/>`)
	}
	// Light from above: a darker back and a pale belly.
	b.WriteString(`<ellipse cx="118" cy="26" rx="78" ry="20" fill="#04202b" opacity="0.2"/>`)
	b.WriteString(`<ellipse cx="120" cy="96" rx="66" ry="20" fill="#ffffff" opacity="0.2"/>`)
	if fish.Shimmer {
		b.WriteString(`<g fill="#ffffff"><path d="M100 10L116 10L92 110L76 110Z" opacity="0.2"/><path d="M122 10L128 10L104 110L98 110Z" opacity="0.14"/></g>`)
	}
	b.WriteString(`</g>`)

	// The gill line.
	b.WriteString(`<path d="M` + num(shape.eyeX-11) + ` ` + num(shape.eyeY-5) + `q-6 10 0 20" fill="none" stroke="#04202b" stroke-opacity="0.22" stroke-width="1.6" stroke-linecap="round"/>`)

	b.WriteString(`<path d="` + shape.pectoral + `" fill="` + accent + `" opacity="0.92"/>`)

	x, y, r := shape.eyeX, shape.eyeY, shape.eyeRadius
	b.WriteString(`<circle cx="` + num(x) + `" cy="` + num(y) + `" r="` + num(r) + `" fill="#ffffff"/>`)
	b.WriteString(`<circle cx="` + num(x+r*0.18) + `" cy="` + num(y) + `" r="` + num(r*0.58) + `" fill="#0a2732"/>`)
	b.WriteString(`<circle cx="` + num(x+r*0.42) + `" cy="` + num(y-r*0.3) + `" r="` + num(r*0.2) + `" fill="#ffffff"/>`)

	b.WriteString(`</g>`)
}

// writePlaceholder draws the outline of a fish the game does not know.
func writePlaceholder(b *strings.Builder, shape fishShape) {
	tail := tailPath("round", shape.tailX, shape.tailY, shape.tailScale)
	b.WriteString(`<g transform="` + spriteTransform(fishScale) + `" fill="#ffffff" fill-opacity="0.12" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="4 3" stroke-linejoin="round">`)
	b.WriteString(`<path d="` + tail + `"/>`)
	b.WriteString(`<path d="` + shape.dorsal + `"/>`)
	b.WriteString(`<path d="` + shape.ventral + `"/>`)
	b.WriteString(`<path d="` + shape.body + `"/>`)
	b.WriteString(`</g>`)
}

// writeCaption prints the rarity and token id at the top and the name and
// species at the bottom.
func writeCaption(b *strings.Builder, fish Fish, species string) {
	b.WriteString(`<g font-family="` + fontFamily + `">`)

	if rarityColour, ok := rarityColours[fish.Rarity]; ok && fish.InGame {
		b.WriteString(`<text x="40" y="62" font-size="18" font-weight="700" letter-spacing="3" fill="` + rarityColour + `">` +
			escapeXML(strings.ToUpper(fish.Rarity)) + `</text>`)
	}
	b.WriteString(`<text x="560" y="62" font-size="22" font-weight="600" text-anchor="end" fill="#ecf7f4" fill-opacity="0.82">#` +
		strconv.FormatUint(fish.TokenID, 10) + `</text>`)

	name := cleanText(fishName(fish), captionNameRunes)
	nameSize := math.Max(16, math.Min(40, math.Floor(520/textWidthEm(name))))
	b.WriteString(`<text x="300" y="520" font-size="` + num(nameSize) + `" font-weight="700" text-anchor="middle" fill="#ecf7f4">` +
		escapeXML(name) + `</text>`)

	line := species
	if !fish.InGame {
		line = "Not in the game right now"
	}
	if line != "" {
		b.WriteString(`<text x="300" y="558" font-size="21" text-anchor="middle" fill="#a6c4c6">` + escapeXML(line) + `</text>`)
	}
	b.WriteString(`</g>`)
}

// spriteTransform places the 200 × 120 sprite, enlarged by scale, with its
// middle on the fish's spot in the picture.
func spriteTransform(scale float64) string {
	return "translate(" + num(fishCentreX) + " " + num(fishCentreY) + ") scale(" + num(scale) + ") translate(" +
		num(-spriteWidth/2) + " " + num(-spriteHeight/2) + ")"
}

// colour returns value in lower case if it is exactly #rrggbb, otherwise the
// fallback. Colours are written into attributes, so nothing else may pass.
func colour(value, fallback string) string {
	if colourPattern.MatchString(value) {
		return strings.ToLower(value)
	}
	return fallback
}

// num prints a coordinate with at most three decimals and no trailing zeros.
func num(value float64) string {
	value = math.Round(value*1000) / 1000
	if value == 0 {
		return "0"
	}
	return strconv.FormatFloat(value, 'f', -1, 64)
}

// textWidthEm estimates the width of text in ems, without font metrics, so a
// long name can be printed smaller instead of running off the card.
func textWidthEm(text string) float64 {
	width := 0.0
	for _, r := range text {
		switch {
		case unicode.Is(unicode.Mn, r), r == 0x200C, r == 0x200D:
			// Combining marks and joiners take no room of their own.
		case r == ' ':
			width += 0.3
		case (r >= 0x1100 && r <= 0x115F) || r >= 0x2E80:
			// CJK, Hangul, full-width forms and emoji are about square.
			width += 1
		case unicode.IsUpper(r), unicode.IsDigit(r):
			width += 0.7
		default:
			width += 0.58
		}
	}
	return math.Max(width, 1)
}

var xmlEscaper = strings.NewReplacer(
	"&", "&amp;",
	"<", "&lt;",
	">", "&gt;",
	`"`, "&quot;",
	"'", "&#39;",
)

// escapeXML escapes text for element content and attribute values. Characters
// XML does not allow at all are removed by cleanText before this point.
func escapeXML(text string) string {
	return xmlEscaper.Replace(text)
}
