package chain

import (
	"math"
	"strconv"
)

// The geometry below is a port of client/src/fish/shapes.ts, so the NFT image
// shows the same fish as the game. Everything is drawn on a 200 × 120 canvas
// with the fish facing right. When the client's shapes change, change these
// too: shapes_test.go compares both sides.

const (
	spriteWidth  = 200
	spriteHeight = 120
)

// The vocabularies of client/src/api/types.ts (BodyShape, PatternKind, FinKind).
var (
	bodyShapes   = []string{"guppy", "tetra", "betta", "angel", "goldfish", "koi", "discus", "arowana"}
	patternKinds = []string{"plain", "stripes", "spots", "patches", "gradient"}
	finKinds     = []string{"round", "fork", "veil", "spike"}
)

type fishShape struct {
	// body is the silhouette. Patterns and shading are clipped to it.
	body string
	// tailX, tailY is where the tail joins the body; tailScale is its size.
	tailX, tailY, tailScale float64
	eyeX, eyeY, eyeRadius   float64
	dorsal                  string
	ventral                 string
	pectoral                string
	// whiskers are thin stroked details: barbels on koi and dragonfish,
	// feelers on angelfish.
	whiskers []string
}

var fishShapes = map[string]fishShape{
	"guppy": {
		body:  "M168 60C162 47 144 40 122 41C102 42 86 50 78 60C86 70 102 78 122 79C144 80 162 73 168 60Z",
		tailX: 80, tailY: 60, tailScale: 1.2,
		eyeX: 150, eyeY: 55, eyeRadius: 6,
		dorsal:   "M130 42C124 26 106 22 96 30C104 33 108 39 110 44Z",
		ventral:  "M120 78C116 90 106 94 98 90C104 86 108 82 110 77Z",
		pectoral: "M136 64C128 66 120 74 122 80C130 78 136 72 138 66Z",
	},
	"tetra": {
		body:  "M170 60C162 44 142 35 118 36C96 37 78 48 68 60C78 72 96 83 118 84C142 85 162 76 170 60Z",
		tailX: 70, tailY: 60, tailScale: 0.9,
		eyeX: 151, eyeY: 54, eyeRadius: 6.5,
		dorsal:   "M128 37C124 22 110 18 102 24C108 28 110 34 112 38Z",
		ventral:  "M118 83C112 96 100 98 94 92C102 90 106 86 108 82Z",
		pectoral: "M134 64C126 66 120 73 121 79C129 77 134 71 136 66Z",
	},
	"betta": {
		body:  "M170 60C164 48 146 42 124 43C104 44 90 51 82 60C90 69 104 76 124 77C146 78 164 72 170 60Z",
		tailX: 86, tailY: 60, tailScale: 1.3,
		eyeX: 152, eyeY: 56, eyeRadius: 5.5,
		dorsal:   "M136 44C132 16 102 8 80 24C94 28 102 38 106 46Z",
		ventral:  "M138 76C136 104 106 112 82 96C96 92 104 84 108 76Z",
		pectoral: "M140 64C130 68 124 80 128 88C136 82 142 74 142 66Z",
	},
	"angel": {
		body:  "M166 60C158 42 142 28 122 28C104 28 90 44 84 60C90 76 104 92 122 92C142 92 158 78 166 60Z",
		tailX: 87, tailY: 60, tailScale: 0.95,
		eyeX: 148, eyeY: 54, eyeRadius: 6,
		dorsal:   "M134 31C128 10 108 3 90 7C102 13 108 23 110 32Z",
		ventral:  "M134 89C128 110 108 117 90 113C102 107 108 97 110 88Z",
		pectoral: "M136 66C128 70 124 80 126 86C133 82 138 74 138 68Z",
		whiskers: []string{"M142 88C141 98 137 108 130 117", "M146 86C147 96 145 106 140 115"},
	},
	"goldfish": {
		body:  "M170 62C168 42 148 30 124 31C100 32 80 44 74 60C80 78 100 90 124 91C148 92 168 82 170 62Z",
		tailX: 78, tailY: 60, tailScale: 1.25,
		eyeX: 152, eyeY: 54, eyeRadius: 7,
		dorsal:   "M134 32C130 16 110 12 98 20C106 24 110 30 112 34Z",
		ventral:  "M122 90C118 102 106 104 98 98C106 96 110 92 112 88Z",
		pectoral: "M138 68C128 70 122 80 124 86C132 84 138 76 140 70Z",
	},
	"koi": {
		body:  "M178 60C170 47 146 41 116 42C88 43 64 51 52 60C64 69 88 77 116 78C146 79 170 73 178 60Z",
		tailX: 55, tailY: 60, tailScale: 1,
		eyeX: 160, eyeY: 55, eyeRadius: 5.5,
		dorsal:   "M136 42C130 30 104 28 90 36C100 38 106 42 108 44Z",
		ventral:  "M112 78C108 88 98 90 92 86C98 84 102 80 104 77Z",
		pectoral: "M144 66C134 68 126 78 128 84C138 82 144 74 146 68Z",
		whiskers: []string{"M174 64Q178 70 176 75", "M170 66Q173 72 170 77"},
	},
	"discus": {
		body:  "M162 60C160 34 142 18 118 18C94 18 76 36 74 60C76 84 94 102 118 102C142 102 160 86 162 60Z",
		tailX: 77, tailY: 60, tailScale: 0.8,
		eyeX: 146, eyeY: 50, eyeRadius: 6.5,
		dorsal:   "M150 29C134 5 98 5 82 31C100 20 132 18 150 29Z",
		ventral:  "M150 91C134 115 98 115 82 89C100 100 132 102 150 91Z",
		pectoral: "M132 66C124 68 118 76 120 82C128 80 132 74 134 68Z",
	},
	"arowana": {
		body:  "M184 56C176 46 150 44 112 45C80 46 54 51 40 60C54 69 82 77 114 78C150 79 174 72 184 62C186 60 186 58 184 56Z",
		tailX: 43, tailY: 60, tailScale: 0.72,
		eyeX: 168, eyeY: 54, eyeRadius: 5,
		dorsal:   "M102 45C94 33 70 33 54 47C70 44 84 46 94 47Z",
		ventral:  "M110 78C100 93 70 93 52 73C68 78 86 80 98 78Z",
		pectoral: "M150 66C140 70 134 82 138 90C146 86 152 76 152 68Z",
		whiskers: []string{"M185 57Q192 55 194 49", "M185 61Q192 63 194 69"},
	},
}

// shapeFor returns the geometry of a body shape. Like the client, it draws an
// unknown shape as a guppy.
func shapeFor(body string) fishShape {
	if shape, ok := fishShapes[body]; ok {
		return shape
	}
	return fishShapes["guppy"]
}

// tailPath is the tail outline for a fin kind, anchored at the body's tail
// joint. An unknown fin kind is drawn as a round tail.
func tailPath(fin string, anchorX, anchorY, scale float64) string {
	// The float64() conversions stop the compiler from fusing the multiply
	// and the add, so every platform computes what JavaScript computes.
	p := func(dx, dy float64) string {
		return fixed1(anchorX+float64(dx*scale)) + " " + fixed1(anchorY+float64(dy*scale))
	}
	switch fin {
	case "fork":
		return "M" + p(5, 0) + "C" + p(-8, -10) + " " + p(-26, -26) + " " + p(-45, -29) +
			"C" + p(-37, -14) + " " + p(-31, -6) + " " + p(-28, 0) +
			"C" + p(-31, 6) + " " + p(-37, 14) + " " + p(-45, 29) +
			"C" + p(-26, 26) + " " + p(-8, 10) + " " + p(5, 0) + "Z"
	case "veil":
		return "M" + p(5, 0) + "C" + p(-14, -30) + " " + p(-44, -39) + " " + p(-58, -19) +
			"C" + p(-50, -14) + " " + p(-46, -6) + " " + p(-50, 0) +
			"C" + p(-46, 6) + " " + p(-50, 14) + " " + p(-58, 19) +
			"C" + p(-44, 39) + " " + p(-14, 30) + " " + p(5, 0) + "Z"
	case "spike":
		return "M" + p(5, 0) + "L" + p(-48, -31) +
			"C" + p(-39, -16) + " " + p(-34, -6) + " " + p(-32, 0) +
			"C" + p(-34, 6) + " " + p(-39, 16) + " " + p(-48, 31) + "Z"
	default: // "round"
		return "M" + p(5, 0) + "C" + p(-10, -22) + " " + p(-34, -27) + " " + p(-41, -5) +
			"C" + p(-42, -2) + " " + p(-42, 2) + " " + p(-41, 5) +
			"C" + p(-34, 27) + " " + p(-10, 22) + " " + p(5, 0) + "Z"
	}
}

// fixed1 formats like JavaScript's Number.prototype.toFixed(1). Go rounds an
// exact tie to the even digit (0.25 → "0.2") where JavaScript rounds it up
// (0.25 → "0.3"); with one decimal the only exact ties end in .25 or .75, and
// only .25 comes out differently.
func fixed1(value float64) string {
	magnitude := math.Abs(value)
	if magnitude-math.Floor(magnitude) == 0.25 {
		magnitude += 0.05
	}
	text := strconv.FormatFloat(magnitude, 'f', 1, 64)
	if value < 0 {
		return "-" + text
	}
	return text
}
