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
		writeFishDefs(&b, fish, shape)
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

// writeFishDefs writes the sprite's clip path and gradients, as FishSprite.tsx
// defines them: the fins' fade, the light on the body, the pattern's and the
// shimmer's paint.
func writeFishDefs(b *strings.Builder, fish Fish, shape fishShape) {
	primary := colour(fish.Primary, defaultPrimary)
	secondary := colour(fish.Secondary, defaultSecondary)
	accent := colour(fish.Accent, defaultAccent)
	art := artFor(fish.Body)
	back := shadowOf(primary)

	b.WriteString(`<clipPath id="bf-body"><path d="` + shape.body + `"/></clipPath>`)

	// A membrane is dense and deep where it leaves the body, and clear and
	// bright at its edge. The tail fades from its root on the right, the
	// dorsal fin upward, the ventral and pectoral fins downward.
	fade := `<stop offset="0" stop-color="` + shadowOf(accent) + `" stop-opacity="0.97"/>` +
		`<stop offset="0.4" stop-color="` + accent + `" stop-opacity="0.9"/>` +
		`<stop offset="1" stop-color="` + glowOf(accent) + `" stop-opacity="0.68"/>`
	b.WriteString(`<linearGradient id="bf-tail" x1="1" y1="0" x2="0" y2="0">` + fade + `</linearGradient>`)
	b.WriteString(`<linearGradient id="bf-core" x1="1" y1="0" x2="0" y2="0">` +
		`<stop offset="0" stop-color="` + secondary + `" stop-opacity="0.5"/><stop offset="1" stop-color="` + secondary + `" stop-opacity="0.06"/>` +
		`</linearGradient>`)
	b.WriteString(`<linearGradient id="bf-up" x1="0" y1="1" x2="0" y2="0">` + fade + `</linearGradient>`)
	b.WriteString(`<linearGradient id="bf-down" x1="0" y1="0" x2="0" y2="1">` + fade + `</linearGradient>`)

	// Light from above: a deep back, a pale belly, and a soft highlight on
	// the upper flank.
	b.WriteString(`<linearGradient id="bf-form" x1="0" y1="0" x2="0" y2="1">` +
		`<stop offset="0" stop-color="` + back + `" stop-opacity="0.82"/><stop offset="0.22" stop-color="` + back + `" stop-opacity="0.4"/>` +
		`<stop offset="0.48" stop-color="` + back + `" stop-opacity="0"/>` +
		`<stop offset="0.6" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.44"/>` +
		`</linearGradient>`)
	b.WriteString(`<radialGradient id="bf-gloss" cx="0" cy="0" r="1" gradientTransform="translate(0.57 0.29) scale(0.32 0.13)">` +
		`<stop offset="0" stop-color="#ffffff" stop-opacity="0.64"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.26"/>` +
		`<stop offset="1" stop-color="#ffffff" stop-opacity="0"/>` +
		`</radialGradient>`)
	// The iris: pale gold metal, lighter at the top.
	b.WriteString(`<linearGradient id="bf-iris" x1="0" y1="0" x2="0" y2="1">` +
		`<stop offset="0" stop-color="` + eyeIrisTop + `"/><stop offset="1" stop-color="` + eyeIrisBottom + `"/>` +
		`</linearGradient>`)

	switch fish.Pattern {
	case "stripes":
		b.WriteString(`<linearGradient id="bf-bars" x1="0" y1="0" x2="0" y2="1">` +
			`<stop offset="0" stop-color="` + secondary + `" stop-opacity="0.92"/><stop offset="0.5" stop-color="` + secondary + `" stop-opacity="0.8"/>` +
			`<stop offset="0.9" stop-color="` + secondary + `" stop-opacity="0"/>` +
			`</linearGradient>`)
	case "gradient":
		b.WriteString(`<linearGradient id="bf-blend" x1="0" y1="0.3" x2="0.82" y2="0.6">` +
			`<stop offset="0" stop-color="` + secondary + `" stop-opacity="0.96"/><stop offset="0.45" stop-color="` + secondary + `" stop-opacity="0.62"/>` +
			`<stop offset="1" stop-color="` + secondary + `" stop-opacity="0"/>` +
			`</linearGradient>`)
	}

	// Shimmer: a band of pearl across the flank, aqua on one side and rose
	// on the other, with a thin echo behind it.
	if fish.Shimmer {
		box := art.box
		b.WriteString(`<linearGradient id="bf-sheen" x1="` + fixed1(box.x+float64(box.w*0.24)) + `" y1="` + num(box.y) +
			`" x2="` + fixed1(box.x+float64(box.w*0.76)) + `" y2="` + num(box.y+box.h) + `" gradientUnits="userSpaceOnUse">` +
			`<stop offset="0.14" stop-color="#8dfff0" stop-opacity="0"/><stop offset="0.3" stop-color="#8dfff0" stop-opacity="0.4"/>` +
			`<stop offset="0.4" stop-color="#ffffff" stop-opacity="0.6"/><stop offset="0.5" stop-color="#ffc4f0" stop-opacity="0.42"/>` +
			`<stop offset="0.62" stop-color="#ffe7a0" stop-opacity="0"/><stop offset="0.72" stop-color="#ffffff" stop-opacity="0"/>` +
			`<stop offset="0.77" stop-color="#ffffff" stop-opacity="0.38"/><stop offset="0.82" stop-color="#ffffff" stop-opacity="0"/>` +
			`</linearGradient>`)
	}
}

// writeFish draws the sprite, element for element as FishSprite.tsx does:
// tail, fins, body with its pattern and the light on it, pectoral fin, eye.
// The picture is always drawn in full detail and shows a healthy fish.
func writeFish(b *strings.Builder, fish Fish, shape fishShape) {
	primary := colour(fish.Primary, defaultPrimary)
	secondary := colour(fish.Secondary, defaultSecondary)
	accent := colour(fish.Accent, defaultAccent)
	art := artFor(fish.Body)
	back := shadowOf(primary)

	// How a fin's membrane is edged, and how its rays are drawn.
	membrane := ` stroke="` + accent + `" stroke-opacity="0.9" stroke-width="0.8" stroke-linejoin="round"/>`
	rays := ` fill="none" stroke="` + accent + `" stroke-opacity="0.8" stroke-width="0.6" stroke-linecap="round"/>`

	scale := fishScale
	if stage, ok := stageScales[fish.Stage]; ok {
		scale *= stage
	}
	b.WriteString(`<g transform="` + spriteTransform(scale) + `">`)

	tail := tailPath(fish.Fin, shape.tailX, shape.tailY, shape.tailScale)
	innerTail := tailPath(fish.Fin, shape.tailX-float64(3*shape.tailScale), shape.tailY, float64(shape.tailScale*0.58))
	b.WriteString(`<path d="` + tail + `" fill="url(#bf-tail)"` + membrane)
	b.WriteString(`<path d="` + innerTail + `" fill="url(#bf-core)"/>`)
	b.WriteString(`<path d="` + tailRays(fish.Fin, tail) + `"` + rays)

	b.WriteString(`<path d="` + shape.dorsal + `" fill="url(#bf-up)"` + membrane)
	b.WriteString(`<path d="` + shape.ventral + `" fill="url(#bf-down)"` + membrane)
	b.WriteString(`<path d="` + art.finRays + `"` + rays)
	for _, whisker := range shape.whiskers {
		b.WriteString(`<path d="` + whisker + `" fill="none" stroke="` + accent + `" stroke-width="1.8" stroke-linecap="round"/>`)
	}

	b.WriteString(`<path d="` + shape.body + `" fill="` + primary + `"/>`)
	b.WriteString(`<g clip-path="url(#bf-body)">`)
	switch fish.Pattern {
	case "stripes":
		b.WriteString(`<path d="` + art.stripes + `" fill="url(#bf-bars)" stroke="url(#bf-bars)" stroke-opacity="0.34" stroke-width="2.4"/>`)
	case "spots":
		b.WriteString(`<path d="` + art.spots + `" fill="` + secondary + `" fill-opacity="0.9" stroke="` + secondary + `" stroke-opacity="0.32" stroke-width="2.6"/>`)
	case "patches":
		b.WriteString(`<path d="` + patchesPath + `" transform="` + art.patches + `" fill="` + secondary + `" fill-opacity="0.92"/>`)
	case "gradient":
		b.WriteString(`<path d="` + shape.body + `" fill="url(#bf-blend)"/>`)
	}
	b.WriteString(`<path d="` + art.scales + `" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="0.5"/>`)
	b.WriteString(`<path d="` + shape.body + `" fill="url(#bf-form)"/>`)
	b.WriteString(`<path d="` + shape.body + `" fill="url(#bf-gloss)"/>`)
	// The gill cover and the mouth.
	b.WriteString(`<path d="` + art.gill + `" fill="none" stroke="` + back + `" stroke-opacity="0.6" stroke-width="1.3" stroke-linecap="round"/>`)
	b.WriteString(`<path d="` + art.mouth + `" fill="none" stroke="` + back + `" stroke-opacity="0.5" stroke-width="1.2" stroke-linecap="round"/>`)
	b.WriteString(`</g>`)
	// The sheen and its glints lie over the whole body.
	if fish.Shimmer {
		b.WriteString(`<path d="` + shape.body + `" fill="url(#bf-sheen)"/>`)
		b.WriteString(`<path d="` + art.glints + `" fill="#ffffff" fill-opacity="0.92"/>`)
	}

	b.WriteString(`<path d="` + shape.pectoral + `" fill="url(#bf-down)"` + membrane)
	b.WriteString(`<path d="` + art.pectoralRays + `"` + rays)

	// The eye: a dark rim, an iris of pale gold that fills it, a pupil that
	// looks ahead, a catchlight and its small echo.
	x, y, r := shape.eyeX, shape.eyeY, shape.eyeRadius
	pupilX := fixed1(x + float64(r*eyePupilShift))
	b.WriteString(`<circle cx="` + num(x) + `" cy="` + num(y) + `" r="` + fixed1(r*eyeRimRadius) + `" fill="` + eyeRimColour + `"/>`)
	b.WriteString(`<circle cx="` + num(x) + `" cy="` + num(y) + `" r="` + fixed1(r*eyeIrisRadius) + `" fill="url(#bf-iris)"/>`)
	b.WriteString(`<circle cx="` + pupilX + `" cy="` + num(y) + `" r="` + fixed1(r*eyePupilRadius) + `" fill="` + eyePupilColour + `"/>`)
	b.WriteString(`<circle cx="` + fixed1(x+float64(r*eyeLightShiftX)) + `" cy="` + fixed1(y+float64(r*eyeLightShiftY)) + `" r="` + fixed1(r*eyeLightRadius) + `" fill="#ffffff"/>`)
	b.WriteString(`<circle cx="` + fixed1(x+float64(r*eyeEchoShiftX)) + `" cy="` + fixed1(y+float64(r*eyeEchoShiftY)) + `" r="` + fixed1(r*eyeEchoRadius) + `" fill="#ffffff" opacity="` + eyeEchoOpacity + `"/>`)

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
