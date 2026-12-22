package chain

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"slices"
	"sort"
	"strings"
	"testing"
)

// shapesGolden is testdata/shapes-golden.json: the SHAPES table of
// client/src/fish/shapes.ts and the output of its tailPath() for every body
// and fin, produced by running the client's own code under Node. It is the
// reference the Go port has to reproduce exactly.
type shapesGolden struct {
	Shapes map[string]struct {
		Body      string     `json:"body"`
		Tail      [2]float64 `json:"tail"`
		TailScale float64    `json:"tailScale"`
		Eye       [3]float64 `json:"eye"`
		Dorsal    string     `json:"dorsal"`
		Ventral   string     `json:"ventral"`
		Pectoral  string     `json:"pectoral"`
		Whiskers  []string   `json:"whiskers"`
	} `json:"shapes"`
	Tails map[string]map[string]struct {
		Tail  string `json:"tail"`
		Inner string `json:"inner"`
	} `json:"tails"`
}

func loadShapesGolden(t *testing.T) shapesGolden {
	t.Helper()
	raw, err := os.ReadFile("testdata/shapes-golden.json")
	if err != nil {
		t.Fatalf("read the golden shapes: %v", err)
	}
	var golden shapesGolden
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatalf("decode the golden shapes: %v", err)
	}
	return golden
}

func TestShapesMatchTheClient(t *testing.T) {
	golden := loadShapesGolden(t)

	var goldenNames, portedNames []string
	for name := range golden.Shapes {
		goldenNames = append(goldenNames, name)
	}
	for name := range fishShapes {
		portedNames = append(portedNames, name)
	}
	sort.Strings(goldenNames)
	sort.Strings(portedNames)
	listed := slices.Clone(bodyShapes)
	sort.Strings(listed)
	if !slices.Equal(goldenNames, portedNames) || !slices.Equal(goldenNames, listed) {
		t.Fatalf("body shapes differ:\n client %v\n ported %v\n listed %v", goldenNames, portedNames, listed)
	}

	for _, name := range bodyShapes {
		want := golden.Shapes[name]
		got := fishShapes[name]
		if got.body != want.Body || got.dorsal != want.Dorsal || got.ventral != want.Ventral || got.pectoral != want.Pectoral {
			t.Errorf("%s: an outline differs from the client", name)
		}
		if got.tailX != want.Tail[0] || got.tailY != want.Tail[1] || got.tailScale != want.TailScale {
			t.Errorf("%s: tail = (%v, %v) × %v, client has (%v, %v) × %v", name, got.tailX, got.tailY, got.tailScale, want.Tail[0], want.Tail[1], want.TailScale)
		}
		if got.eyeX != want.Eye[0] || got.eyeY != want.Eye[1] || got.eyeRadius != want.Eye[2] {
			t.Errorf("%s: eye = %v %v %v, client has %v", name, got.eyeX, got.eyeY, got.eyeRadius, want.Eye)
		}
		if !slices.Equal(got.whiskers, want.Whiskers) {
			t.Errorf("%s: whiskers = %q, client has %q", name, got.whiskers, want.Whiskers)
		}
	}
}

func TestTailPathMatchesTheClient(t *testing.T) {
	golden := loadShapesGolden(t)
	checked := 0
	for _, body := range bodyShapes {
		shape := fishShapes[body]
		for _, fin := range finKinds {
			want, ok := golden.Tails[body][fin]
			if !ok {
				t.Fatalf("the golden file has no tail for %s/%s", body, fin)
			}
			if got := tailPath(fin, shape.tailX, shape.tailY, shape.tailScale); got != want.Tail {
				t.Errorf("%s/%s tail\n got %s\nwant %s", body, fin, got, want.Tail)
			}
			// The inner tail, as FishSprite.tsx calls it.
			if got := tailPath(fin, shape.tailX-float64(3*shape.tailScale), shape.tailY, float64(shape.tailScale*0.58)); got != want.Inner {
				t.Errorf("%s/%s inner tail\n got %s\nwant %s", body, fin, got, want.Inner)
			}
			checked++
		}
	}
	if checked != 32 {
		t.Fatalf("checked %d tails, want 8 bodies × 4 fins = 32", checked)
	}
}

func TestTailPathFallsBackToRound(t *testing.T) {
	round := tailPath("round", 80, 60, 1.2)
	for _, fin := range []string{"", "ROUND", "feather", `"><script>`} {
		if got := tailPath(fin, 80, 60, 1.2); got != round {
			t.Errorf("tailPath(%q) = %s, want the round tail", fin, got)
		}
	}
	shapes := map[string]bool{}
	for _, fin := range finKinds {
		shapes[tailPath(fin, 80, 60, 1.2)] = true
	}
	if len(shapes) != len(finKinds) {
		t.Errorf("the %d fin kinds draw only %d different tails", len(finKinds), len(shapes))
	}
}

func TestShapeForFallsBackToGuppy(t *testing.T) {
	guppy := fishShapes["guppy"].body
	for _, body := range []string{"", "shark", "GUPPY", `"><script>`} {
		if got := shapeFor(body).body; got != guppy {
			t.Errorf("shapeFor(%q) is not the guppy", body)
		}
	}
	outlines := map[string]bool{}
	for _, body := range bodyShapes {
		outlines[shapeFor(body).body] = true
	}
	if len(outlines) != len(bodyShapes) {
		t.Errorf("the %d body shapes draw only %d different outlines", len(bodyShapes), len(outlines))
	}
}

// The expected values are what Number.prototype.toFixed(1) returns in Node.
func TestFixed1RoundsLikeJavaScript(t *testing.T) {
	tests := []struct {
		value float64
		want  string
	}{
		{84.25, "84.3"}, // exact tie: JavaScript rounds up, Go's formatter to even
		{0.25, "0.3"},
		{1234.25, "1234.3"},
		{0.75, "0.8"},
		{91.75, "91.8"},
		{-0.25, "-0.3"},
		{-0.75, "-0.8"},
		{60, "60.0"},
		{0, "0.0"},
		{13.48, "13.5"},
		{0.05, "0.1"},
		{0.15, "0.1"}, // not ties: the nearest doubles lie just below
		{1.45, "1.4"},
		{0.35, "0.3"},
		{48.05, "48.0"},
		{2.5, "2.5"},
		{10.6, "10.6"},
		{76.4, "76.4"},
		{7.95, "8.0"},
		{99.95, "100.0"},
		{30.799999999999997, "30.8"},
		{-0.04, "-0.0"},
	}
	for _, test := range tests {
		if got := fixed1(test.value); got != test.want {
			t.Errorf("fixed1(%v) = %q, JavaScript gives %q", test.value, got, test.want)
		}
	}
}

// When the client is checked out next to the server, compare the port with
// the TypeScript source itself, so a change on one side cannot go unnoticed.
// (CI builds the server from server/ alone; the golden file covers that case.)
func TestShapesMatchTheClientSource(t *testing.T) {
	const shapesPath = "../../../client/src/fish/shapes.ts"
	raw, err := os.ReadFile(shapesPath)
	if errors.Is(err, os.ErrNotExist) {
		t.Skipf("%s is not present (building server/ alone)", shapesPath)
	}
	if err != nil {
		t.Fatalf("read %s: %v", shapesPath, err)
	}
	source := strings.ReplaceAll(string(raw), "\r\n", "\n")

	blockPattern := regexp.MustCompile(`(?m)^  (\w+): \{\n((?:    .*\n)+)  \},`)
	blocks := map[string]string{}
	for _, match := range blockPattern.FindAllStringSubmatch(source, -1) {
		blocks[match[1]] = match[2]
	}
	if len(blocks) != len(bodyShapes) {
		t.Fatalf("found %d shapes in %s, the port has %d", len(blocks), shapesPath, len(bodyShapes))
	}

	for _, name := range bodyShapes {
		block, ok := blocks[name]
		if !ok {
			t.Errorf("%s has no shape %q", shapesPath, name)
			continue
		}
		shape := fishShapes[name]
		wantLines := []string{
			fmt.Sprintf("body: %q,", shape.body),
			fmt.Sprintf("tail: [%s, %s],", num(shape.tailX), num(shape.tailY)),
			fmt.Sprintf("tailScale: %s,", num(shape.tailScale)),
			fmt.Sprintf("eye: [%s, %s, %s],", num(shape.eyeX), num(shape.eyeY), num(shape.eyeRadius)),
			fmt.Sprintf("dorsal: %q,", shape.dorsal),
			fmt.Sprintf("ventral: %q,", shape.ventral),
			fmt.Sprintf("pectoral: %q,", shape.pectoral),
		}
		if len(shape.whiskers) > 0 {
			quoted := make([]string, len(shape.whiskers))
			for i, whisker := range shape.whiskers {
				quoted[i] = fmt.Sprintf("%q", whisker)
			}
			wantLines = append(wantLines, "whiskers: ["+strings.Join(quoted, ", ")+"],")
		} else if strings.Contains(block, "whiskers:") {
			t.Errorf("%s: the client has whiskers, the port has none", name)
		}
		for _, line := range wantLines {
			if !strings.Contains(block, "    "+line+"\n") {
				t.Errorf("%s: the client source has no line %q", name, line)
			}
		}
	}

	const spritePath = "../../../client/src/fish/FishSprite.tsx"
	raw, err = os.ReadFile(spritePath)
	if err != nil {
		t.Fatalf("read %s: %v", spritePath, err)
	}
	sprite := string(raw)
	stripes := make([]string, len(stripeXs))
	for i, x := range stripeXs {
		stripes[i] = num(x)
	}
	if want := "[" + strings.Join(stripes, ", ") + "].map("; !strings.Contains(sprite, want) {
		t.Errorf("%s no longer draws stripes at %s", spritePath, want)
	}
	for _, spot := range spots {
		if want := fmt.Sprintf("[%s, %s, %s],", num(spot[0]), num(spot[1]), num(spot[2])); !strings.Contains(sprite, want) {
			t.Errorf("%s has no spot %s", spritePath, want)
		}
	}
	start, end := strings.Index(sprite, "const SPOTS"), strings.Index(sprite, "const ICH_DOTS")
	if start < 0 || end < start {
		t.Fatalf("%s no longer declares SPOTS before ICH_DOTS; update this test", spritePath)
	}
	if count := strings.Count(sprite[start:end], "],"); count != len(spots) {
		t.Errorf("%s has %d spots, the port has %d", spritePath, count, len(spots))
	}
}
