package chain

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// This file is a port of client/src/fish/fishArt.ts: the marks the game's
// FishSprite draws on top of the outlines in shapes.go (fin rays, scales, the
// gill cover and the mouth, the gene patterns) and the tones of its shading.
// Everything is worked out from the outlines, in the same order of arithmetic
// as the TypeScript, so both sides print the same text. When fishArt.ts
// changes, change this file too: svg_test.go compares the picture with what
// the client's own component renders.
//
// The float64() conversions around products stop the compiler from fusing a
// multiply and an add into one instruction, so every platform computes what
// JavaScript computes.

type box struct{ x, y, w, h float64 }

type fishArt struct {
	// box is the box around the body's outline.
	box box
	// scales is a hint of scales on the flank, behind the gill cover.
	scales string
	// gill is the edge of the gill cover.
	gill string
	// mouth is a short notch back from the tip of the nose.
	mouth string
	// finRays are the rays of the dorsal and ventral fins.
	finRays      string
	pectoralRays string
	// stripes and spots are the marks of those two patterns.
	stripes string
	spots   string
	// patches is the transform that lays patchesPath over this body.
	patches string
	// glints are the two glints of a fish that shimmers. They are drawn
	// unclipped, so they must lie inside the outline.
	glints string
}

// The eye, in shares of the eye's radius: EYE in fishArt.ts.
const (
	eyeRimRadius   = 1.05
	eyeRimColour   = "#0a2731"
	eyeIrisRadius  = 0.96
	eyeIrisTop     = "#f7eecb"
	eyeIrisBottom  = "#cfa64e"
	eyePupilShift  = 0.1
	eyePupilRadius = 0.6
	eyePupilColour = "#04141b"
	eyeLightShiftX = 0.36
	eyeLightShiftY = -0.32
	eyeLightRadius = 0.2
	eyeEchoShiftX  = -0.1
	eyeEchoShiftY  = 0.36
	eyeEchoRadius  = 0.075
	eyeEchoOpacity = "0.6"
)

var pathNumber = regexp.MustCompile(`-?\d+(?:\.\d+)?`)

// pathNumbers returns every number of an outline, in order.
func pathNumbers(path string) []float64 {
	matches := pathNumber.FindAllString(path, -1)
	numbers := make([]float64, len(matches))
	for i, match := range matches {
		numbers[i], _ = strconv.ParseFloat(match, 64)
	}
	return numbers
}

// boxOf is the box around an outline's points, control points included.
func boxOf(n []float64) box {
	left, right, top, bottom := n[0], n[0], n[1], n[1]
	for i := 2; i < len(n); i += 2 {
		left = math.Min(left, n[i])
		right = math.Max(right, n[i])
		top = math.Min(top, n[i+1])
		bottom = math.Max(bottom, n[i+1])
	}
	return box{x: left, y: top, w: right - left, h: bottom - top}
}

// curveAt is a point on the cubic curve whose four points start at n[offset].
func curveAt(n []float64, offset int, t float64) (float64, float64) {
	u := 1 - t
	a := u * u * u
	b := 3 * u * u * t
	c := 3 * u * t * t
	d := t * t * t
	x := float64(a*n[offset]) + float64(b*n[offset+2]) + float64(c*n[offset+4]) + float64(d*n[offset+6])
	y := float64(a*n[offset+1]) + float64(b*n[offset+3]) + float64(c*n[offset+5]) + float64(d*n[offset+7])
	return x, y
}

// ray is a straight ray from one point toward another, stopping at reach of
// the way.
func ray(fromX, fromY, toX, toY, reach float64) string {
	return "M" + fixed1(fromX) + " " + fixed1(fromY) +
		"L" + fixed1(fromX+float64((toX-fromX)*reach)) + " " + fixed1(fromY+float64((toY-fromY)*reach))
}

// finRays are the rays of a dorsal or ventral fin, from its base to its
// margin. The discus closes its fins with the second curve, along the body,
// instead of a straight base.
func finRays(path string) string {
	n := pathNumbers(path)
	closed := n[12] == n[0] && n[13] == n[1]
	span := math.Abs(n[12] - n[0])
	if closed {
		span = math.Abs(n[6] - n[0])
	}
	count := int(math.Max(4, math.Min(10, math.Round(span/5))))
	var d strings.Builder
	for i := 0; i < count; i++ {
		t := (float64(i) + 0.7) / (float64(count) + 0.4)
		baseX, baseY := n[0]+float64((n[12]-n[0])*t), n[1]+float64((n[13]-n[1])*t)
		if closed {
			baseX, baseY = curveAt(n, 6, 1-t)
		}
		edgeX, edgeY := curveAt(n, 0, t)
		d.WriteString(ray(baseX, baseY, edgeX, edgeY, 0.94))
	}
	return d.String()
}

// leafRays are the rays of a pectoral fin, which fan out from its root to the
// tip.
func leafRays(path string) string {
	n := pathNumbers(path)
	rootX, rootY := (n[0]+n[12])/2, (n[1]+n[13])/2
	frontX, frontY := curveAt(n, 0, 0.62)
	backX, backY := curveAt(n, 6, 0.38)
	return ray(rootX, rootY, frontX, frontY, 0.9) + ray(rootX, rootY, n[6], n[7], 0.86) + ray(rootX, rootY, backX, backY, 0.9)
}

type rayEnd struct {
	// offset is the index of the first number of a curve in the tail's outline.
	offset int
	// t is the position on that curve.
	t float64
}

// tailRayEnds is TAIL_RAYS in fishArt.ts: where the rays of each tail end.
var tailRayEnds = map[string][]rayEnd{
	"round": {{0, 0.5}, {0, 0.66}, {0, 0.82}, {0, 0.95}, {6, 0.5}, {12, 0.05}, {12, 0.18}, {12, 0.34}, {12, 0.5}},
	"fork":  {{0, 0.62}, {0, 0.86}, {6, 0.3}, {6, 0.6}, {6, 0.86}, {6, 1}, {12, 0.14}, {12, 0.4}, {12, 0.7}, {18, 0.14}, {18, 0.38}},
	"veil":  {{0, 0.55}, {0, 0.75}, {0, 0.92}, {6, 0.3}, {6, 0.65}, {6, 1}, {12, 0.35}, {12, 0.7}, {18, 0.08}, {18, 0.25}, {18, 0.45}},
	"spike": {{2, 0.12}, {2, 0.35}, {2, 0.6}, {2, 0.85}, {2, 1}, {8, 0.15}, {8, 0.4}, {8, 0.65}, {8, 0.88}},
}

// tailRays are the rays of a tail made by tailPath, fanning from its root to
// the trailing edge. An unknown fin kind has the rays of a round tail, as it
// has its outline.
func tailRays(fin, tail string) string {
	ends, ok := tailRayEnds[fin]
	if !ok {
		ends = tailRayEnds["round"]
	}
	n := pathNumbers(tail)
	var d strings.Builder
	for _, end := range ends {
		x, y := curveAt(n, end.offset, end.t)
		d.WriteString(ray(n[0], n[1], x, y, 0.95))
	}
	return d.String()
}

// scalesPath draws columns of small arcs on the flank, each column half a
// scale off the last. Bigger fish wear bigger scales.
func scalesPath(b box, gillX float64) string {
	depth := 3.0
	if b.w*b.h > 4000 {
		depth = 4
	}
	rows := int(math.Floor((b.h - 2) / (depth * 2)))
	arc := "q" + num(-depth*2) + " " + num(depth) + " 0 " + num(depth*2)
	var d strings.Builder
	for column, x := 0, gillX-2; x > b.x+10; column, x = column+1, x-depth {
		d.WriteString("M" + num(x) + " " + num(b.y+1+float64(column%2)*depth) + strings.Repeat(arc, rows))
	}
	return d.String()
}

// noseOf is the foremost point of an outline. The dragonfish has a blunt
// snout: its nose is the middle of it.
func noseOf(n []float64) (float64, float64) {
	x, y, found := n[0], n[1], 1.0
	for i := 2; i < len(n); i += 2 {
		if n[i] > x {
			x, y, found = n[i], n[i+1], 1
		} else if n[i] == x {
			y += n[i+1]
			found++
		}
	}
	return x, y / found
}

// stripesPath draws bars across the flank, bowed like the gill cover and a
// little slimmer toward the belly. They run past the outline; the body clips
// them.
func stripesPath(b box, gillX float64) string {
	first := gillX - 8
	last := b.x + 13
	gaps := math.Max(2, math.Round((first-last)/17))
	step := (first - last) / gaps
	top := b.y - 2
	bottom := b.y + b.h + 2
	middle := (top + bottom) / 2
	half := 3.2 + float64(b.h*0.03)
	bow := 2 + float64(b.h*0.07)
	var d strings.Builder
	for i := 0.0; i <= gaps; i++ {
		x := first - float64(i*step)
		d.WriteString("M" + fixed1(x-half) + " " + fixed1(top) +
			"Q" + fixed1(x-half-bow) + " " + fixed1(middle) + " " + fixed1(x-float64(half*0.6)) + " " + fixed1(bottom) +
			"L" + fixed1(x+float64(half*0.6)) + " " + fixed1(bottom) +
			"Q" + fixed1(x+half-bow) + " " + fixed1(middle) + " " + fixed1(x+half) + " " + fixed1(top) + "Z")
	}
	return d.String()
}

// spotMarks is SPOTS in fishArt.ts: along the flank from the gill cover (0)
// to the tail (1), down the body from back (0) to belly (1), size.
var spotMarks = [][3]float64{
	{0.1, 0.33, 1},
	{0.32, 0.6, 1.2},
	{0.5, 0.3, 0.9},
	{0.68, 0.55, 0.8},
	{0.2, 0.8, 0.65},
	{0.84, 0.42, 0.6},
	{0.52, 0.76, 0.6},
	{0.02, 0.63, 0.6},
	{0.34, 0.16, 0.6},
	{0.72, 0.26, 0.5},
	{0.93, 0.6, 0.42},
	{0.4, 0.42, 0.45},
}

// dot is one closed circle as path data.
func dot(cx, cy, r float64) string {
	return "M" + fixed1(cx-r) + " " + fixed1(cy) +
		"a" + fixed1(r) + " " + fixed1(r) + " 0 1 0 " + fixed1(r*2) + " 0" +
		"a" + fixed1(r) + " " + fixed1(r) + " 0 1 0 " + fixed1(-r*2) + " 0Z"
}

// spotsPath draws the spots: a longer or deeper body carries more of them, a
// taller one larger spots.
func spotsPath(b box, gillX float64) string {
	front := gillX - 5
	length := front - (b.x + 10)
	count := int(math.Max(7, math.Min(float64(len(spotMarks)), math.Round(length*b.h/420))))
	radius := math.Max(3.6, math.Min(6, b.h*0.105))
	var d strings.Builder
	for _, mark := range spotMarks[:count] {
		d.WriteString(dot(front-float64(mark[0]*length), b.y+float64(mark[1]*b.h), radius*mark[2]))
	}
	return d.String()
}

// patchesPath is PATCHES in fishArt.ts: the blotches of a koi on a 100 × 100
// box that fishArt.patches stretches over the body.
const patchesPath = "M44 -6C52 -10 66 -9 72 -3C76 5 71 14 72 24C73 36 66 44 61 52C57 58 50 57 48 49C46 41 50 34 46 26C42 18 39 4 44 -6Z" +
	"M13 14C19 6 31 8 36 17C40 25 35 33 37 43C39 54 33 66 25 67C17 68 13 59 14 50C15 42 10 36 10 28C10 22 10 18 13 14Z" +
	"M41 66C46 61 55 63 57 70C59 77 52 85 45 82C39 79 37 71 41 66Z"

// glint is a four-pointed glint.
func glint(cx, cy, r float64) string {
	centre := fixed1(cx) + " " + fixed1(cy)
	return "M" + fixed1(cx) + " " + fixed1(cy-r) +
		"Q" + centre + " " + fixed1(cx+r) + " " + fixed1(cy) +
		"Q" + centre + " " + fixed1(cx) + " " + fixed1(cy+r) +
		"Q" + centre + " " + fixed1(cx-r) + " " + fixed1(cy) +
		"Q" + centre + " " + fixed1(cx) + " " + fixed1(cy-r) + "Z"
}

// deepWater is the colour the shade on a fish leans toward.
var deepWater = [3]int{4, 32, 43}

// mixChannel goes percent of the way from one channel to another, in whole
// numbers.
func mixChannel(from, to, percent int) int {
	return (from*(100-percent) + to*percent + 50) / 100
}

// recolour rewrites each channel of a colour that colour() has let through:
// #rrggbb in lower case.
func recolour(value string, change func(channel, index int) int) string {
	const digits = "0123456789abcdef"
	out := []byte("#000000")
	for i := 0; i < 3; i++ {
		channel, _ := strconv.ParseUint(value[1+i*2:3+i*2], 16, 8)
		changed := change(int(channel), i)
		out[1+i*2], out[2+i*2] = digits[changed>>4], digits[changed&15]
	}
	return string(out)
}

// shadowOf is the tone of a colour in shade: of the body along the back, of
// a fin where it leaves the body. The colour is multiplied by itself, which
// deepens it without greying it, and then leans a little toward deep water.
func shadowOf(value string) string {
	return recolour(value, func(channel, index int) int {
		return mixChannel((channel*channel+127)/255, deepWater[index], 28)
	})
}

// glowOf is the tone of a fin's edge, with light coming through it.
func glowOf(value string) string {
	return recolour(value, func(channel, _ int) int { return mixChannel(channel, 255, 36) })
}

// fishArts holds the marks of every body shape, worked out once.
var fishArts = func() map[string]fishArt {
	arts := make(map[string]fishArt, len(fishShapes))
	for name, shape := range fishShapes {
		outline := pathNumbers(shape.body)
		b := boxOf(outline)
		// The gill cover's edge is a little behind the eye; scales and
		// patterns start behind it.
		gillX := shape.eyeX - 11
		noseX, noseY := noseOf(outline)
		arts[name] = fishArt{
			box:          b,
			scales:       scalesPath(b, gillX),
			gill:         "M" + num(gillX) + " " + num(shape.eyeY-6) + "q-6 11 0 22",
			mouth:        "M" + fixed1(noseX-0.8) + " " + fixed1(noseY+0.4) + "L" + fixed1(noseX-5.2) + " " + fixed1(noseY+0.8),
			finRays:      finRays(shape.dorsal) + finRays(shape.ventral),
			pectoralRays: leafRays(shape.pectoral),
			stripes:      stripesPath(b, gillX),
			spots:        spotsPath(b, gillX),
			// On a tall body the patches keep to the back and the upper flank.
			patches: "translate(" + num(b.x) + " " + num(b.y) + ") scale(" + num(b.w/100) + " " + num(math.Min(b.h, math.Floor(b.w*11/20))/100) + ")",
			glints:  glint(b.x+float64(b.w*0.6), b.y+float64(b.h*0.24), 4.4) + glint(b.x+float64(b.w*0.3), b.y+float64(b.h*0.46), 2.6),
		}
	}
	return arts
}()

// artFor returns the marks of a body shape. Like shapeFor, it treats an
// unknown shape as a guppy.
func artFor(body string) fishArt {
	if art, ok := fishArts[body]; ok {
		return art
	}
	return fishArts["guppy"]
}
