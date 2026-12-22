package chain

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const svgNamespace = "http://www.w3.org/2000/svg"

// What the picture is allowed to be made of. Anything else — a script, an
// image, a link, an event handler, a style sheet — fails the test.
var (
	allowedElements = map[string]bool{
		"svg": true, "title": true, "desc": true, "defs": true,
		"linearGradient": true, "radialGradient": true, "stop": true, "clipPath": true,
		"g": true, "path": true, "rect": true, "circle": true, "ellipse": true, "text": true,
	}
	allowedAttributes = map[string]bool{
		"xmlns": true, "width": true, "height": true, "viewBox": true, "role": true, "id": true,
		"x": true, "y": true, "x1": true, "y1": true, "x2": true, "y2": true,
		"cx": true, "cy": true, "r": true, "rx": true, "ry": true, "d": true,
		"fill": true, "fill-opacity": true, "opacity": true,
		"stroke": true, "stroke-opacity": true, "stroke-width": true, "stroke-linecap": true,
		"stroke-linejoin": true, "stroke-dasharray": true,
		"transform": true, "clip-path": true,
		"offset": true, "stop-color": true, "stop-opacity": true, "gradientUnits": true, "gradientTransform": true,
		"font-family": true, "font-size": true, "font-weight": true, "letter-spacing": true, "text-anchor": true,
	}
	paintPattern     = regexp.MustCompile(`^(#[0-9a-f]{6}|none|url\(#bf-[a-z]+\))$`)
	referencePattern = regexp.MustCompile(`url\(#([^)]*)\)`)
	pathDataPattern  = regexp.MustCompile(`^[MLCQZaq0-9 .\-]+$`)
	numberPattern    = regexp.MustCompile(`^-?[0-9]+(\.[0-9]+)?$`)
)

type svgElement struct {
	name       string
	attributes map[string]string
	text       string
}

type svgDocument struct {
	elements []svgElement
}

func (d svgDocument) count(name string) int {
	total := 0
	for _, element := range d.elements {
		if element.name == name {
			total++
		}
	}
	return total
}

func (d svgDocument) all(name string) []svgElement {
	var found []svgElement
	for _, element := range d.elements {
		if element.name == name {
			found = append(found, element)
		}
	}
	return found
}

// texts returns the character data of every element with this name.
func (d svgDocument) texts(name string) []string {
	var found []string
	for _, element := range d.all(name) {
		found = append(found, element.text)
	}
	return found
}

// parseSVG parses the document strictly and checks everything a safe, static,
// self-contained picture must satisfy. It fails the test otherwise.
func parseSVG(t *testing.T, document []byte) svgDocument {
	t.Helper()
	decoder := xml.NewDecoder(bytes.NewReader(document))
	decoder.Strict = true

	var parsed svgDocument
	var open []int // indexes into parsed.elements
	roots := 0
	ids := map[string]bool{}
	var references []string

	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("the SVG is not well-formed XML: %v\n%s", err, document)
		}
		switch token := token.(type) {
		case xml.StartElement:
			if len(open) == 0 {
				roots++
			}
			if token.Name.Space != svgNamespace {
				t.Errorf("element <%s> is in namespace %q, not SVG", token.Name.Local, token.Name.Space)
			}
			if !allowedElements[token.Name.Local] {
				t.Errorf("unexpected element <%s>", token.Name.Local)
			}
			element := svgElement{name: token.Name.Local, attributes: map[string]string{}}
			for _, attribute := range token.Attr {
				key := attribute.Name.Local
				if attribute.Name.Space != "" {
					key = attribute.Name.Space + ":" + key
				}
				if !allowedAttributes[key] {
					t.Errorf("unexpected attribute %s=%q on <%s>", key, attribute.Value, element.name)
				}
				if _, duplicate := element.attributes[key]; duplicate {
					t.Errorf("attribute %s appears twice on <%s>", key, element.name)
				}
				element.attributes[key] = attribute.Value

				switch key {
				case "fill", "stroke", "stop-color":
					if !paintPattern.MatchString(attribute.Value) {
						t.Errorf("%s=%q on <%s> is not a plain colour", key, attribute.Value, element.name)
					}
				case "d":
					if !pathDataPattern.MatchString(attribute.Value) {
						t.Errorf("path data %q contains unexpected characters", attribute.Value)
					}
				case "id":
					if ids[attribute.Value] {
						t.Errorf("id %q is defined twice", attribute.Value)
					}
					ids[attribute.Value] = true
				case "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height",
					"opacity", "fill-opacity", "stroke-opacity", "stop-opacity", "stroke-width", "offset",
					"font-size", "font-weight", "letter-spacing":
					if !numberPattern.MatchString(attribute.Value) {
						t.Errorf("%s=%q on <%s> is not a number", key, attribute.Value, element.name)
					}
				}
				for _, match := range referencePattern.FindAllStringSubmatch(attribute.Value, -1) {
					references = append(references, match[1])
				}
			}
			parsed.elements = append(parsed.elements, element)
			open = append(open, len(parsed.elements)-1)
		case xml.EndElement:
			open = open[:len(open)-1]
		case xml.CharData:
			if len(open) == 0 {
				if strings.TrimSpace(string(token)) != "" {
					t.Errorf("text outside the root element: %q", token)
				}
				continue
			}
			current := &parsed.elements[open[len(open)-1]]
			current.text += string(token)
			if current.name != "title" && current.name != "desc" && current.name != "text" && strings.TrimSpace(string(token)) != "" {
				t.Errorf("text %q inside <%s>", token, current.name)
			}
		default:
			t.Errorf("unexpected XML construct %T: comments, processing instructions and DOCTYPEs do not belong here", token)
		}
	}

	if roots != 1 || len(parsed.elements) == 0 || parsed.elements[0].name != "svg" {
		t.Fatalf("the document must have exactly one <svg> root\n%s", document)
	}
	root := parsed.elements[0].attributes
	if root["xmlns"] != svgNamespace || root["viewBox"] != "0 0 600 600" || root["width"] != "600" || root["height"] != "600" {
		t.Errorf("root attributes = %v, want a 600 × 600 SVG", root)
	}
	for _, reference := range references {
		if !ids[reference] {
			t.Errorf("url(#%s) points at an id that is not defined", reference)
		}
	}
	return parsed
}

// fishDrawing cuts the fish itself out of a picture: the content of the group
// that places the sprite on the card.
func fishDrawing(t *testing.T, document []byte) string {
	t.Helper()
	const groupStart, afterGroup = `<g transform="translate(300 266) scale(2.7) translate(-100 -60)">`, `</g><rect y="400"`
	text := string(document)
	start := strings.Index(text, groupStart)
	end := strings.Index(text, afterGroup)
	if start < 0 || end < start {
		t.Fatalf("cannot find the fish in the picture:\n%s", text)
	}
	return text[start+len(groupStart) : end]
}

// fishDefs cuts the sprite's own definitions out of a picture: what follows
// the card's three gradients inside <defs>.
func fishDefs(t *testing.T, document []byte) string {
	t.Helper()
	const start, end = `<clipPath id="bf-body">`, `</defs>`
	text := string(document)
	from := strings.Index(text, start)
	to := strings.Index(text, end)
	if from < 0 || to < from {
		t.Fatalf("cannot find the fish's definitions in the picture:\n%s", text)
	}
	return text[from:to]
}

// spriteGolden is testdata/sprite-golden.json: what the client's own
// <FishSprite> component renders, reduced to the picture (see
// testdata/golden.cjs), and a hash of the component's source files.
type spriteGolden struct {
	Sources map[string]string `json:"sources"`
	Colours struct {
		Primary   string `json:"primary"`
		Secondary string `json:"secondary"`
		Accent    string `json:"accent"`
	} `json:"colours"`
	Sprites map[string]struct {
		Defs    string `json:"defs"`
		Drawing string `json:"drawing"`
	} `json:"sprites"`
}

func loadSpriteGolden(t *testing.T) spriteGolden {
	t.Helper()
	raw, err := os.ReadFile("testdata/sprite-golden.json")
	if err != nil {
		t.Fatalf("read the golden sprites: %v", err)
	}
	var golden spriteGolden
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatalf("decode the golden sprites: %v", err)
	}
	return golden
}

// The strongest check that the NFT shows the game's fish: the drawing, and
// the gradients and clip path it uses, must be exactly what the client's own
// <FishSprite> component renders.
func TestSVGMatchesTheClientSprite(t *testing.T) {
	golden := loadSpriteGolden(t)

	bodies, patterns, fins := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for key, want := range golden.Sprites {
		parts := strings.Split(key, "/")
		if len(parts) != 4 {
			t.Fatalf("unexpected golden key %q", key)
		}
		fish := sampleFish()
		fish.Stage = "adult"
		fish.Body, fish.Pattern, fish.Fin, fish.Shimmer = parts[0], parts[1], parts[2], parts[3] == "shimmer"
		fish.Primary, fish.Secondary, fish.Accent = golden.Colours.Primary, golden.Colours.Secondary, golden.Colours.Accent
		bodies[fish.Body], patterns[fish.Pattern], fins[fish.Fin] = true, true, true

		document := SVG(fish)
		if got := fishDrawing(t, document); got != want.Drawing {
			t.Errorf("%s is not drawn like the client draws it\n got %s\nwant %s", key, got, want.Drawing)
		}
		if got := fishDefs(t, document); got != want.Defs {
			t.Errorf("%s does not have the client's gradients\n got %s\nwant %s", key, got, want.Defs)
		}
	}

	// The golden file must cover the whole vocabulary: every body with every
	// fin and with every pattern.
	if len(bodies) != len(bodyShapes) || len(patterns) != len(patternKinds) || len(fins) != len(finKinds) {
		t.Fatalf("the golden sprites cover %d bodies, %d patterns, %d fins", len(bodies), len(patterns), len(fins))
	}
	for _, body := range bodyShapes {
		for _, fin := range finKinds {
			if _, ok := golden.Sprites[body+"/plain/"+fin+"/matte"]; !ok {
				t.Errorf("the golden sprites lack %s with a %s tail", body, fin)
			}
		}
		for _, pattern := range patternKinds {
			if _, ok := golden.Sprites[body+"/"+pattern+"/round/shimmer"]; !ok {
				t.Errorf("the golden sprites lack %s with %s", body, pattern)
			}
		}
	}
}

func TestSVGDrawsEveryCombination(t *testing.T) {
	golden := loadShapesGolden(t)
	seen := map[string]string{}

	for _, body := range bodyShapes {
		for _, pattern := range patternKinds {
			for _, fin := range finKinds {
				for _, shimmer := range []bool{false, true} {
					name := fmt.Sprintf("%s/%s/%s/shimmer=%v", body, pattern, fin, shimmer)
					fish := sampleFish()
					fish.Body, fish.Pattern, fish.Fin, fish.Shimmer = body, pattern, fin, shimmer
					fish.Stage = "adult"
					fish.Primary, fish.Secondary, fish.Accent = "#ff7d68", "#fff4d6", "#7fbcff"

					document := SVG(fish)
					text := string(document)
					parsed := parseSVG(t, document)
					if t.Failed() {
						t.Fatalf("%s: stopping at the first broken document", name)
					}

					if previous, duplicate := seen[text]; duplicate {
						t.Errorf("%s and %s are drawn identically", name, previous)
					}
					seen[text] = name

					// The client's geometry, from the golden file.
					shape := golden.Shapes[body]
					tails := golden.Tails[body][fin]
					whiskers := len(shape.Whiskers)
					const membrane = ` stroke="#7fbcff" stroke-opacity="0.9" stroke-width="0.8" stroke-linejoin="round"/>`
					mustContain := map[string]string{
						"clip of the body":   `<clipPath id="bf-body"><path d="` + shape.Body + `"/></clipPath>`,
						"body in primary":    `<path d="` + shape.Body + `" fill="#ff7d68"/>`,
						"light on the body":  `<path d="` + shape.Body + `" fill="url(#bf-form)"/><path d="` + shape.Body + `" fill="url(#bf-gloss)"/>`,
						"tail in accent":     `<path d="` + tails.Tail + `" fill="url(#bf-tail)"` + membrane,
						"inner tail":         `<path d="` + tails.Inner + `" fill="url(#bf-core)"/>`,
						"dorsal fin":         `<path d="` + shape.Dorsal + `" fill="url(#bf-up)"` + membrane,
						"ventral fin":        `<path d="` + shape.Ventral + `" fill="url(#bf-down)"` + membrane,
						"pectoral fin":       `<path d="` + shape.Pectoral + `" fill="url(#bf-down)"` + membrane,
						"fins fade":          `<linearGradient id="bf-up" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#2e6dc4" stop-opacity="0.97"/><stop offset="0.4" stop-color="#7fbcff" stop-opacity="0.9"/><stop offset="1" stop-color="#add4ff" stop-opacity="0.68"/></linearGradient>`,
						"inner tail fades":   `<linearGradient id="bf-core" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#fff4d6" stop-opacity="0.5"/>`,
						"a deep back":        `<linearGradient id="bf-form" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9352a" stop-opacity="0.82"/>`,
						"rim of the eye":     `<circle cx="` + num(shape.Eye[0]) + `" cy="` + num(shape.Eye[1]) + `" r="` + fixed1(shape.Eye[2]*1.05) + `" fill="#0a2731"/>`,
						"iris of the eye":    `<circle cx="` + num(shape.Eye[0]) + `" cy="` + num(shape.Eye[1]) + `" r="` + fixed1(shape.Eye[2]*0.96) + `" fill="url(#bf-iris)"/>`,
						"gold of the iris":   `<linearGradient id="bf-iris" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7eecb"/><stop offset="1" stop-color="#cfa64e"/></linearGradient>`,
						"adult-size sprite":  `<g transform="translate(300 266) scale(2.7) translate(-100 -60)">`,
						"pattern is clipped": `<g clip-path="url(#bf-body)">`,
					}
					for _, whisker := range shape.Whiskers {
						mustContain["whisker "+whisker] = `<path d="` + whisker + `" fill="none" stroke="#7fbcff" stroke-width="1.8" stroke-linecap="round"/>`
					}
					for what, fragment := range mustContain {
						if !strings.Contains(text, fragment) {
							t.Errorf("%s: missing the %s: %s", name, what, fragment)
						}
					}

					// Element counts pin the pattern logic of FishSprite.tsx.
					want := map[string]int{
						// clip; tail, inner tail, tail rays; dorsal, ventral, fin rays; body,
						// scales, form, gloss, gill, mouth; pectoral fin and its rays
						"path":           15 + whiskers,
						"circle":         6 + 5, // bubbles, eye
						"ellipse":        0,
						"rect":           3,     // water, light, caption shade
						"linearGradient": 2 + 6, // water, caption shade; tail, inner tail, two fin fades, form, iris
						"radialGradient": 1 + 1, // lamp light; gloss
						"stop":           3 + 2 + 2 + 3*3 + 2 + 5 + 3 + 2,
						"clipPath":       1,
						"text":           4, // rarity, token id, name, species
						"title":          1,
						"desc":           1,
					}
					switch pattern {
					case "stripes":
						want["path"]++
						want["linearGradient"]++
						want["stop"] += 3
						if !strings.Contains(text, `" fill="url(#bf-bars)" stroke="url(#bf-bars)" stroke-opacity="0.34" stroke-width="2.4"/>`) ||
							!strings.Contains(text, `<linearGradient id="bf-bars" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff4d6" stop-opacity="0.92"/>`) {
							t.Errorf("%s: the stripes are not painted like the client paints them", name)
						}
					case "spots":
						want["path"]++
						if !strings.Contains(text, `" fill="#fff4d6" fill-opacity="0.9" stroke="#fff4d6" stroke-opacity="0.32" stroke-width="2.6"/>`) {
							t.Errorf("%s: the spots are not painted like the client paints them", name)
						}
					case "patches":
						want["path"]++
						if !strings.Contains(text, `<path d="`+patchesPath+`" transform="translate(`) || !strings.Contains(text, `" fill="#fff4d6" fill-opacity="0.92"/>`) {
							t.Errorf("%s: the patches are not painted like the client paints them", name)
						}
					case "gradient":
						want["path"]++
						want["linearGradient"]++
						want["stop"] += 3
						if !strings.Contains(text, `<path d="`+shape.Body+`" fill="url(#bf-blend)"/>`) ||
							!strings.Contains(text, `<linearGradient id="bf-blend" x1="0" y1="0.3" x2="0.82" y2="0.6"><stop offset="0" stop-color="#fff4d6" stop-opacity="0.96"/><stop offset="0.45" stop-color="#fff4d6" stop-opacity="0.62"/><stop offset="1" stop-color="#fff4d6" stop-opacity="0"/></linearGradient>`) {
							t.Errorf("%s: the gradient is not the client's", name)
						}
					}
					if shimmer {
						want["path"] += 2 // sheen, glints
						want["linearGradient"]++
						want["stop"] += 8
						if !strings.Contains(text, `<linearGradient id="bf-sheen" x1="`) || !strings.Contains(text, `<path d="`+shape.Body+`" fill="url(#bf-sheen)"/>`) {
							t.Errorf("%s: the shimmer is missing", name)
						}
					}
					for element, count := range want {
						if got := parsed.count(element); got != count {
							t.Errorf("%s: %d <%s> elements, want %d", name, got, element, count)
						}
					}
				}
			}
		}
	}

	if want := len(bodyShapes) * len(patternKinds) * len(finKinds) * 2; len(seen) != want {
		t.Fatalf("drew %d different pictures, want %d", len(seen), want)
	}
}

func TestSVGCaption(t *testing.T) {
	parsed := parseSVG(t, SVG(sampleFish()))

	if got := parsed.texts("title"); len(got) != 1 || got[0] != "Bao #42" {
		t.Errorf("title = %q, want Bao #42", got)
	}
	if got := parsed.texts("desc"); len(got) != 1 || got[0] != "Cloudscale Guppy, a fish from Bao for Fish" {
		t.Errorf("desc = %q", got)
	}
	want := []string{"LEGENDARY", "#42", "Bao", "Cloudscale Guppy"}
	if got := parsed.texts("text"); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("caption = %q, want %q", got, want)
	}
	if rarity := parsed.all("text")[0]; rarity.attributes["fill"] != "#ffc861" {
		t.Errorf("legendary is printed in %s, want the game's #ffc861", rarity.attributes["fill"])
	}

	t.Run("a long name is printed smaller and cut", func(t *testing.T) {
		short := parseSVG(t, SVG(sampleFish())).all("text")[2]
		fish := sampleFish()
		fish.Name = "Bao the Magnificent, Guardian of the Seven Reefs"
		long := parseSVG(t, SVG(fish)).all("text")[2]
		if long.text != "Bao the Magnificent, Guardian…" {
			t.Errorf("caption name = %q", long.text)
		}
		if short.attributes["font-size"] != "40" {
			t.Errorf("a short name is printed at %s, want 40", short.attributes["font-size"])
		}
		var size float64
		fmt.Sscan(long.attributes["font-size"], &size)
		if size < 16 || size >= 40 {
			t.Errorf("a 30-character name is printed at %v, want smaller than 40 and at least 16", size)
		}
	})

	t.Run("no rarity, no species", func(t *testing.T) {
		fish := sampleFish()
		fish.Rarity, fish.SpeciesName = "mythic", ""
		got := parseSVG(t, SVG(fish))
		if texts := got.texts("text"); fmt.Sprint(texts) != fmt.Sprint([]string{"#42", "Bao"}) {
			t.Errorf("caption = %q, want only the id and the name", texts)
		}
		if desc := got.texts("desc"); desc[0] != "A fish from Bao for Fish" {
			t.Errorf("desc = %q", desc)
		}
	})
}

func TestSVGScalesYoungFish(t *testing.T) {
	for stage, scale := range map[string]string{"fry": "1.485", "juvenile": "2.106", "adult": "2.7", "": "2.7", "elder": "2.7"} {
		fish := sampleFish()
		fish.Stage = stage
		want := `<g transform="translate(300 266) scale(` + scale + `) translate(-100 -60)">`
		if !strings.Contains(string(SVG(fish)), want) {
			t.Errorf("stage %q: missing %s", stage, want)
		}
	}
}

func TestSVGIsDeterministic(t *testing.T) {
	first := SVG(sampleFish())
	for i := 0; i < 20; i++ {
		if again := SVG(sampleFish()); !bytes.Equal(first, again) {
			t.Fatalf("run %d produced a different document", i)
		}
	}
	changed := sampleFish()
	changed.Primary = "#123456"
	if bytes.Equal(first, SVG(changed)) {
		t.Fatal("the primary colour does not show in the picture")
	}
}

// The name is typed by a keeper and shown to strangers on marketplaces.
func TestSVGWithAHostileName(t *testing.T) {
	plain := parseSVG(t, SVG(sampleFish()))

	names := map[string]string{
		"markup":              hostileName,
		"attribute breakout":  `Bao" onload="alert(1)`,
		"single quotes":       `Bao' onload='alert(1)`,
		"entity":              `Bao &lt;script&gt; &#60;script&#62; &amp;`,
		"entity declaration":  `<!DOCTYPE svg [<!ENTITY x "boom">]>&x;`,
		"CDATA":               `]]><script>alert(1)</script><![CDATA[`,
		"comment":             `--><script>alert(1)</script><!--`,
		"processing":          `<?xml-stylesheet href="https://evil.example/x.css"?>`,
		"control characters":  "Bao\x00\x01\x08\x0b\x0c\x1b\x7f<script>",
		"XML noncharacters":   "Bao\ufffe\uffff<script>",
		"invalid UTF-8":       "Bao\xff\xfe<script>\xc0\xaf",
		"foreign object":      `<foreignObject><iframe src="https://evil.example"/></foreignObject>`,
		"image and animation": `<image href="https://evil.example/t.gif"/><animate attributeName="x"/>`,
	}
	for label, name := range names {
		t.Run(label, func(t *testing.T) {
			fish := sampleFish()
			fish.Name = name
			fish.SpeciesName = name
			document := SVG(fish)
			parsed := parseSVG(t, document) // fails on any element or attribute that is not allowed

			if len(parsed.elements) != len(plain.elements) {
				t.Errorf("the name changed the structure: %d elements instead of %d", len(parsed.elements), len(plain.elements))
			}
			for i := range parsed.elements {
				if i < len(plain.elements) && parsed.elements[i].name != plain.elements[i].name {
					t.Errorf("element %d is <%s>, want <%s>", i, parsed.elements[i].name, plain.elements[i].name)
					break
				}
			}
			lower := strings.ToLower(string(document))
			for _, forbidden := range []string{"<script", "<foreignobject", "<iframe", "<image", "<animate", "<!doctype", "<!entity", "<![cdata[", "<?", "<!--"} {
				if strings.Contains(lower, forbidden) {
					t.Errorf("the document contains %q", forbidden)
				}
			}
		})
	}

	t.Run("the text itself is shown, as text", func(t *testing.T) {
		fish := sampleFish()
		fish.Name = hostileName
		parsed := parseSVG(t, SVG(fish))
		if got := parsed.texts("title")[0]; got != hostileName+" #42" {
			t.Errorf("title = %q, want the name as plain text", got)
		}
		// The caption shows the first 30 characters.
		if got := parsed.texts("text")[2]; got != `</text><script>alert(1)</scri…` {
			t.Errorf("caption = %q", got)
		}
	})
}

func TestSVGWithHostileFields(t *testing.T) {
	const payload = `"/><script>alert(1)</script><g x="`
	plain := sampleFish()
	plain.Rarity = "mythic" // not a known rarity: no rarity label, like the hostile case below

	t.Run("colours fall back to the defaults", func(t *testing.T) {
		badColours := []string{
			"", "red", "#fff", "#12345", "#1234567", "#12345g", "123456", " #123456", "#123456 ",
			`#123456" onload="alert(1)`, "url(https://evil.example/x.svg#a)", "url(javascript:alert(1))",
			"#123456;background:url(x)", payload, "rgb(0,0,0)", "#123456\n",
		}
		defaults := sampleFish()
		defaults.Primary, defaults.Secondary, defaults.Accent = defaultPrimary, defaultSecondary, defaultAccent
		want := SVG(defaults)

		for _, bad := range badColours {
			fish := sampleFish()
			fish.Primary, fish.Secondary, fish.Accent = bad, bad, bad
			document := SVG(fish)
			parseSVG(t, document)
			if !bytes.Equal(document, want) {
				t.Errorf("colour %q is not replaced by the default colours", bad)
			}
		}
		for _, used := range []string{`fill="` + defaultPrimary + `"`, `stop-color="` + defaultSecondary + `"`, `stroke="` + defaultAccent + `"`} {
			if !strings.Contains(string(want), used) {
				t.Errorf("the default colours are not in the picture: no %s", used)
			}
		}
	})

	t.Run("a valid colour is used, in lower case", func(t *testing.T) {
		fish := sampleFish()
		fish.Primary = "#AB12EF"
		text := string(SVG(fish))
		if !strings.Contains(text, `fill="#ab12ef"`) || strings.Contains(text, "#AB12EF") {
			t.Errorf("#AB12EF should be written as #ab12ef")
		}
	})

	t.Run("codes that are not in the vocabulary", func(t *testing.T) {
		fallback := plain
		fallback.Body, fallback.Pattern, fallback.Fin, fallback.Stage = "guppy", "plain", "round", "adult"
		want := SVG(fallback)

		fish := plain
		fish.Body, fish.Pattern, fish.Fin, fish.Stage, fish.Rarity = payload, payload, payload, payload, payload
		fish.Sex, fish.Genes = payload, payload
		document := SVG(fish)
		parseSVG(t, document)
		if !bytes.Equal(document, want) {
			t.Errorf("unknown codes must draw a plain adult guppy with a round tail and no rarity label\n got %s\nwant %s", document, want)
		}
	})
}

func TestSVGOfAFishTheGameDoesNotKnow(t *testing.T) {
	fish := sampleFish()
	fish.InGame = false
	fish.Name = hostileName
	fish.SpeciesName = hostileName
	fish.Primary = "#ff0000"

	document := SVG(fish)
	parsed := parseSVG(t, document)
	text := string(document)

	if got := parsed.texts("title")[0]; got != "Bao Fish #42" {
		t.Errorf("title = %q, want Bao Fish #42", got)
	}
	if got, want := parsed.texts("text"), []string{"#42", "Bao Fish", "Not in the game right now"}; fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("caption = %q, want %q", got, want)
	}
	if strings.Contains(text, "#ff0000") || strings.Contains(text, "script") {
		t.Errorf("the placeholder must ignore the fish's fields")
	}
	if !strings.Contains(text, `stroke-dasharray="4 3"`) {
		t.Errorf("the placeholder should be a dashed outline")
	}
	if bytes.Equal(document, SVG(sampleFish())) {
		t.Errorf("the placeholder looks like the real fish")
	}
	// And it is the same whatever the caller left in the other fields.
	if !bytes.Equal(document, SVG(Fish{TokenID: 42})) {
		t.Errorf("the placeholder depends on fields it should ignore")
	}
	other := Fish{TokenID: 42, Body: "discus", Pattern: "gradient", Fin: "veil", Stage: "fry", Rarity: "legendary", Shimmer: true}
	if !bytes.Equal(document, SVG(other)) {
		t.Errorf("the placeholder depends on the look of a fish the game does not know")
	}
}

func TestEscapeXML(t *testing.T) {
	got := escapeXML(`<a href="x" title='y'>&amp;</a>`)
	const want = `&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;amp;&lt;/a&gt;`
	if got != want {
		t.Fatalf("escapeXML = %s, want %s", got, want)
	}
}

func TestNum(t *testing.T) {
	for value, want := range map[float64]string{
		0: "0", 300: "300", -100: "-100", 2.7: "2.7", 1.4850000000000003: "1.485", 2.1060000000000003: "2.106",
		3.1899999999999995: "3.19", 151.07999999999998: "151.08", 0.0004: "0", -0.0004: "0", 4.5: "4.5",
	} {
		if got := num(value); got != want {
			t.Errorf("num(%v) = %q, want %q", value, got, want)
		}
	}
}

// Set CHAIN_SVG_SAMPLES to a directory to write a gallery of pictures there:
//
//	CHAIN_SVG_SAMPLES=/tmp/fish go test ./internal/chain -run TestWriteSVGSamples
//
// It is how the drawings are reviewed by eye; it writes nothing otherwise.
func TestWriteSVGSamples(t *testing.T) {
	directory := os.Getenv("CHAIN_SVG_SAMPLES")
	if directory == "" {
		t.Skip("CHAIN_SVG_SAMPLES is not set")
	}
	if err := os.MkdirAll(directory, 0o755); err != nil {
		t.Fatalf("create %s: %v", directory, err)
	}

	type sample struct {
		file string
		fish Fish
	}
	look := func(id uint64, name, species, body, pattern, fin, primary, secondary, accent string, shimmer bool, stage, rarity string) Fish {
		return Fish{
			TokenID: id, InGame: true, Name: name, SpeciesName: species,
			Body: body, Pattern: pattern, Fin: fin, Primary: primary, Secondary: secondary, Accent: accent, Shimmer: shimmer,
			Sex: "female", Genes: "0x" + strings.Repeat("ab", 32), Level: 3, Stage: stage, Rarity: rarity,
		}
	}
	samples := []sample{
		{"guppy-gradient-veil", look(1, "Bao", "Cloudscale Guppy", "guppy", "gradient", "veil", "#94e6c8", "#c6f1db", "#42f0c4", true, "adult", "common")},
		{"tetra-plain-fork", look(2, "Moss", "Deepwood Tetra", "tetra", "plain", "fork", "#79d98c", "#c6f1db", "#7bd651", false, "adult", "common")},
		{"betta-gradient-veil", look(3, "Sunny", "Firetail Betta", "betta", "gradient", "veil", "#fbb733", "#ffe7c2", "#f8574a", false, "adult", "rare")},
		{"angel-stripes-spike", look(4, "Cloud", "Azurefin Angelfish", "angel", "stripes", "spike", "#5e9df7", "#cce6ff", "#3dadff", false, "adult", "rare")},
		{"goldfish-patches-round", look(5, "Mochi", "Moonlit Goldfish", "goldfish", "patches", "round", "#f9813c", "#fff4d6", "#ffc61a", true, "adult", "epic")},
		{"koi-spots-fork", look(6, "Cá Vàng Nhỏ", "Coral Koi", "koi", "spots", "fork", "#f1ece0", "#ffb38a", "#f5434f", false, "adult", "epic")},
		{"discus-stripes-round", look(7, "Yuzu", "Pearl Discus", "discus", "stripes", "round", "#b79cf5", "#ecdcff", "#f54ea2", false, "adult", "legendary")},
		{"arowana-plain-spike", look(8, "Long", "Bao Dragonfish", "arowana", "plain", "spike", "#f5d04a", "#fff0ad", "#f8574a", true, "adult", "legendary")},
		{"fry-guppy", look(9, "Pip", "Cloudscale Guppy", "guppy", "spots", "round", "#f08a7a", "#ffe9d6", "#9d8bf9", false, "fry", "common")},
		{"juvenile-betta", look(10, "Nori", "Firetail Betta", "betta", "patches", "spike", "#8aa2f7", "#dbe8ff", "#f54ea2", false, "juvenile", "rare")},
		{"long-name", look(11, "Bao the Magnificent, Guardian of the Seven Reefs", "Azurefin Angelfish", "angel", "gradient", "veil", "#f07fb0", "#ffd6e6", "#aa6cf5", true, "adult", "rare")},
		{"hostile-name", look(12, hostileName, `"><img src=x onerror=alert(1)>`, "koi", "patches", "veil", "#94e6c8", "#c6f1db", "#42f0c4", false, "adult", "epic")},
		{"unknown-fish", Fish{TokenID: 404}},
	}
	for _, body := range bodyShapes {
		for _, fin := range finKinds {
			samples = append(samples, sample{"grid-" + body + "-" + fin, look(100, strings.ToUpper(body[:1])+body[1:], fin+" tail", body, "plain", fin, "#f9813c", "#fff4d6", "#3dadff", false, "adult", "common")})
		}
	}

	var page strings.Builder
	page.WriteString("<!doctype html><meta charset=\"utf-8\"><title>BaoFish NFT images</title>\n" +
		"<style>body{margin:16px;background:#061c26;display:grid;grid-template-columns:repeat(4,300px);gap:12px}img{width:300px;height:300px;display:block}</style>\n")
	for _, item := range samples {
		document := SVG(item.fish)
		parseSVG(t, document)
		path := filepath.Join(directory, item.file+".svg")
		if err := os.WriteFile(path, document, 0o644); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		fmt.Fprintf(&page, "<img src=%q alt=%q>\n", item.file+".svg", item.file)
	}
	if err := os.WriteFile(filepath.Join(directory, "index.html"), []byte(page.String()), 0o644); err != nil {
		t.Fatalf("write the index: %v", err)
	}
	t.Logf("wrote %d pictures and index.html to %s", len(samples), directory)
}
