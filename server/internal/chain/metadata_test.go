package chain

import (
	"bytes"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"
)

// sampleFish is Bao, the game's mascot, as token 42.
func sampleFish() Fish {
	return Fish{
		TokenID:     42,
		InGame:      true,
		Name:        "Bao",
		SpeciesName: "Cloudscale Guppy",
		Body:        "guppy",
		Pattern:     "gradient",
		Fin:         "veil",
		Primary:     "#94e6c8",
		Secondary:   "#c6f1db",
		Accent:      "#42f0c4",
		Shimmer:     true,
		Sex:         "male",
		Generation:  2,
		Genes:       "0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
		Level:       7,
		Stage:       "juvenile",
		Rarity:      "legendary",
	}
}

const hostileName = `</text><script>alert(1)</script>`

func marshal(t *testing.T, value any) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return string(raw)
}

// attributeMap decodes metadata JSON generically, the way a marketplace
// would, and indexes the attributes by trait_type.
func attributeMap(t *testing.T, metadata TokenMetadata) map[string]map[string]any {
	t.Helper()
	var decoded struct {
		Attributes []map[string]any `json:"attributes"`
	}
	if err := json.Unmarshal([]byte(marshal(t, metadata)), &decoded); err != nil {
		t.Fatalf("decode: %v", err)
	}
	attributes := map[string]map[string]any{}
	for _, attribute := range decoded.Attributes {
		trait, _ := attribute["trait_type"].(string)
		if _, duplicate := attributes[trait]; duplicate || trait == "" {
			t.Fatalf("attribute %q is duplicated or unnamed: %v", trait, decoded.Attributes)
		}
		attributes[trait] = attribute
	}
	return attributes
}

func TestMetadataJSON(t *testing.T) {
	metadata := Metadata(sampleFish(), "https://fish.example/api/v1", "https://fish.example")

	const want = `{` +
		`"name":"Bao #42",` +
		`"description":"Bao (Cloudscale Guppy) lives in Bao for Fish, a fish-keeping game. Its DNA is stored on-chain and never changes. Its level and life stage change with the care it gets in the game.",` +
		`"image":"https://fish.example/api/v1/metadata/fish/42/image.svg",` +
		`"external_url":"https://fish.example/fish/42",` +
		`"attributes":[` +
		`{"trait_type":"Species","value":"Cloudscale Guppy"},` +
		`{"trait_type":"Body","value":"Guppy"},` +
		`{"trait_type":"Pattern","value":"Gradient"},` +
		`{"trait_type":"Fin","value":"Veil"},` +
		`{"trait_type":"Sex","value":"Male"},` +
		`{"trait_type":"Generation","value":2,"display_type":"number"},` +
		`{"trait_type":"Genes","value":"0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"},` +
		`{"trait_type":"Level","value":7,"display_type":"number"},` +
		`{"trait_type":"Life stage","value":"Juvenile"},` +
		`{"trait_type":"Rarity","value":"Legendary"}` +
		`]}`
	if got := marshal(t, metadata); got != want {
		t.Fatalf("metadata JSON\n got %s\nwant %s", got, want)
	}

	// Numbers must be JSON numbers, not strings: marketplaces sort by them.
	attributes := attributeMap(t, metadata)
	for _, trait := range []string{"Generation", "Level"} {
		if _, isNumber := attributes[trait]["value"].(float64); !isNumber || attributes[trait]["display_type"] != "number" {
			t.Errorf("%s = %v, want a JSON number with display_type number", trait, attributes[trait])
		}
	}
	for _, trait := range []string{"Species", "Body", "Pattern", "Fin", "Sex", "Genes", "Life stage", "Rarity"} {
		if _, isText := attributes[trait]["value"].(string); !isText {
			t.Errorf("%s = %v, want a string", trait, attributes[trait])
		}
		if _, has := attributes[trait]["display_type"]; has {
			t.Errorf("%s has a display_type; only numbers do", trait)
		}
	}
}

func TestMetadataIsDeterministic(t *testing.T) {
	first := marshal(t, Metadata(sampleFish(), "https://fish.example/api/v1", "https://fish.example"))
	for i := 0; i < 20; i++ {
		if again := marshal(t, Metadata(sampleFish(), "https://fish.example/api/v1", "https://fish.example")); again != first {
			t.Fatalf("run %d differs:\n%s\n%s", i, first, again)
		}
	}
}

func TestMetadataURLs(t *testing.T) {
	tests := []struct {
		name            string
		api, frontend   string
		image, external string
	}{
		{"plain", "https://fish.example/api/v1", "https://fish.example",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", "https://fish.example/fish/42"},
		{"trailing slashes and spaces", " https://fish.example/api/v1// ", "https://fish.example/ ",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", "https://fish.example/fish/42"},
		{"local development", "http://localhost:4001/api/v1", "http://localhost:5173",
			"http://localhost:4001/api/v1/metadata/fish/42/image.svg", "http://localhost:5173/fish/42"},
		{"frontend under a path", "https://fish.example/api/v1", "https://example.org/fish-game",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", "https://example.org/fish-game/fish/42"},
		{"nothing configured", "", "", "", ""},
		{"a list of origins is not one URL", "https://fish.example/api/v1", "https://a.example,https://b.example",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", ""},
		{"a list with spaces", "https://fish.example/api/v1", "https://a.example, https://b.example",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", ""},
		{"CORS wildcard", "https://fish.example/api/v1", "*",
			"https://fish.example/api/v1/metadata/fish/42/image.svg", ""},
		{"no scheme", "fish.example/api/v1", "fish.example", "", ""},
		{"javascript scheme", "javascript:alert(1)//", "javascript:alert(1)", "", ""},
		{"data scheme", "data:text/html,<script>alert(1)</script>", "data:text/html,x", "", ""},
		{"credentials in the URL", "https://user:pass@fish.example/api/v1", "https://user@fish.example", "", ""},
		{"query string", "https://fish.example/api/v1?x=1", "https://fish.example/#top", "", ""},
		{"markup", `https://fish.example/"><script>`, "https://fish.example/<b>", "", ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			metadata := Metadata(sampleFish(), test.api, test.frontend)
			if metadata.Image != test.image {
				t.Errorf("image = %q, want %q", metadata.Image, test.image)
			}
			if metadata.ExternalURL != test.external {
				t.Errorf("external_url = %q, want %q", metadata.ExternalURL, test.external)
			}
			raw := marshal(t, metadata)
			if strings.Contains(raw, `"image":""`) || strings.Contains(raw, `"external_url":""`) {
				t.Errorf("an unknown URL must be left out, not published empty: %s", raw)
			}
		})
	}

	big := sampleFish()
	big.TokenID = 18446744073709551615
	if got, want := Metadata(big, "https://fish.example/api/v1", "").Image, "https://fish.example/api/v1/metadata/fish/18446744073709551615/image.svg"; got != want {
		t.Errorf("image = %q, want %q", got, want)
	}
}

func TestMetadataAttributeValues(t *testing.T) {
	tests := []struct {
		name   string
		change func(*Fish)
		trait  string
		want   any // nil = the attribute must be absent
	}{
		{"angel body", func(f *Fish) { f.Body = "angel" }, "Body", "Angelfish"},
		{"arowana body", func(f *Fish) { f.Body = "arowana" }, "Body", "Arowana"},
		{"body code in capitals", func(f *Fish) { f.Body = "KOI" }, "Body", "Koi"},
		{"unknown future body", func(f *Fish) { f.Body = "sea_horse" }, "Body", "Sea horse"},
		{"no body", func(f *Fish) { f.Body = "" }, "Body", nil},
		{"stripes", func(f *Fish) { f.Pattern = "stripes" }, "Pattern", "Stripes"},
		{"no pattern", func(f *Fish) { f.Pattern = " " }, "Pattern", nil},
		{"fork fin", func(f *Fish) { f.Fin = "fork" }, "Fin", "Fork"},
		{"female", func(f *Fish) { f.Sex = "female" }, "Sex", "Female"},
		{"unknown sex", func(f *Fish) { f.Sex = "" }, "Sex", nil},
		{"fry", func(f *Fish) { f.Stage = "fry" }, "Life stage", "Fry"},
		{"adult", func(f *Fish) { f.Stage = "adult" }, "Life stage", "Adult"},
		{"epic", func(f *Fish) { f.Rarity = "epic" }, "Rarity", "Epic"},
		{"snake-case code", func(f *Fish) { f.Rarity = "fin_rot" }, "Rarity", "Fin rot"},
		{"kebab-case code", func(f *Fish) { f.Rarity = "semi-aggressive" }, "Rarity", "Semi aggressive"},
		{"first generation", func(f *Fish) { f.Generation = 0 }, "Generation", float64(0)},
		{"negative generation", func(f *Fish) { f.Generation = -1 }, "Generation", nil},
		{"level 1", func(f *Fish) { f.Level = 1 }, "Level", float64(1)},
		{"level unknown", func(f *Fish) { f.Level = 0 }, "Level", nil},
		{"no species", func(f *Fish) { f.SpeciesName = "" }, "Species", nil},
		{"species with odd spacing", func(f *Fish) { f.SpeciesName = "  Pearl \t Discus\n" }, "Species", "Pearl Discus"},
		{"genes in capitals", func(f *Fish) { f.Genes = "0x" + strings.Repeat("AB", 32) }, "Genes", "0x" + strings.Repeat("ab", 32)},
		{"genes missing", func(f *Fish) { f.Genes = "" }, "Genes", nil},
		{"genes too short", func(f *Fish) { f.Genes = "0x1234" }, "Genes", nil},
		{"genes not hex", func(f *Fish) { f.Genes = "0x" + strings.Repeat("zz", 32) }, "Genes", nil},
		{"genes with markup", func(f *Fish) { f.Genes = `0x"><script>alert(1)</script>` + strings.Repeat("a", 36) }, "Genes", nil},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fish := sampleFish()
			test.change(&fish)
			attribute, present := attributeMap(t, Metadata(fish, "", ""))[test.trait]
			if test.want == nil {
				if present {
					t.Fatalf("%s = %v, want the attribute left out", test.trait, attribute)
				}
				return
			}
			if !present {
				t.Fatalf("%s is missing, want %v", test.trait, test.want)
			}
			if !reflect.DeepEqual(attribute["value"], test.want) {
				t.Fatalf("%s = %#v, want %#v", test.trait, attribute["value"], test.want)
			}
		})
	}
}

func TestMetadataOfAFishTheGameDoesNotKnow(t *testing.T) {
	fish := sampleFish()
	fish.InGame = false
	fish.Name = hostileName // must be ignored entirely

	got := marshal(t, Metadata(fish, "https://fish.example/api/v1", "https://fish.example"))
	const want = `{` +
		`"name":"Bao Fish #42",` +
		`"description":"A fish from Bao for Fish, a fish-keeping game. The game has no record of this fish right now.",` +
		`"image":"https://fish.example/api/v1/metadata/fish/42/image.svg",` +
		`"external_url":"https://fish.example/fish/42",` +
		`"attributes":[{"trait_type":"Genes","value":"0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"}]}`
	if got != want {
		t.Fatalf("metadata JSON\n got %s\nwant %s", got, want)
	}

	// With nothing known at all, attributes is an empty list, never null.
	empty := marshal(t, Metadata(Fish{TokenID: 7}, "", ""))
	if !strings.Contains(empty, `"attributes":[]`) || !strings.Contains(empty, `"name":"Bao Fish #7"`) {
		t.Fatalf("metadata of an unknown fish = %s", empty)
	}
}

func TestMetadataNameFallback(t *testing.T) {
	for _, name := range []string{"", "   ", "\x00\x1b\n", "\u202e\u200b"} {
		fish := sampleFish()
		fish.Name = name
		if got := Metadata(fish, "", "").Name; got != "Bao Fish #42" {
			t.Errorf("name for %q = %q, want the fallback", name, got)
		}
	}
}

// A keeper picks the name. It goes into JSON that marketplaces render and
// into text shown to other people, so it must arrive as inert text.
func TestMetadataWithAHostileName(t *testing.T) {
	names := map[string]string{
		"markup":          hostileName,
		"JSON breakout":   `Bao","image":"https://evil.example/x.svg","x":"`,
		"backslashes":     `Bao\",\"x\":\"`,
		"line separators": "Bao\u2028\u2029</script>",
		"invalid UTF-8":   "Bao\xff\xfe\xc0",
	}
	for label, name := range names {
		t.Run(label, func(t *testing.T) {
			fish := sampleFish()
			fish.Name = name
			fish.SpeciesName = name
			metadata := Metadata(fish, "https://fish.example/api/v1", "https://fish.example")
			raw := marshal(t, metadata)

			if strings.ContainsAny(raw, "<>&") {
				t.Errorf("the JSON contains raw markup characters: %s", raw)
			}
			if !utf8.ValidString(raw) {
				t.Errorf("the JSON is not valid UTF-8")
			}

			var decoded map[string]json.RawMessage
			if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
				t.Fatalf("the JSON no longer parses: %v\n%s", err, raw)
			}
			wantKeys := []string{"attributes", "description", "external_url", "image", "name"}
			if len(decoded) != len(wantKeys) {
				t.Errorf("top-level keys = %d, want exactly %v: %s", len(decoded), wantKeys, raw)
			}
			for _, key := range wantKeys {
				if _, ok := decoded[key]; !ok {
					t.Errorf("key %q is missing: %s", key, raw)
				}
			}
			var image string
			if err := json.Unmarshal(decoded["image"], &image); err != nil || image != "https://fish.example/api/v1/metadata/fish/42/image.svg" {
				t.Errorf("image = %q (%v); the name must not be able to replace it", image, err)
			}
			if got := len(attributeMap(t, metadata)); got != 10 {
				t.Errorf("%d attributes, want 10", got)
			}
		})
	}

	t.Run("the text itself survives, as text", func(t *testing.T) {
		fish := sampleFish()
		fish.Name = hostileName
		var decoded TokenMetadata
		if err := json.Unmarshal([]byte(marshal(t, Metadata(fish, "", ""))), &decoded); err != nil {
			t.Fatalf("decode: %v", err)
		}
		if want := hostileName + " #42"; decoded.Name != want {
			t.Errorf("name = %q, want %q", decoded.Name, want)
		}
		if !strings.HasPrefix(decoded.Description, hostileName+" (Cloudscale Guppy) lives in") {
			t.Errorf("description = %q", decoded.Description)
		}
	})
}

func TestCleanText(t *testing.T) {
	tests := []struct {
		name  string
		input string
		limit int
		want  string
	}{
		{"plain", "Bao", 80, "Bao"},
		{"Vietnamese", "Cá Vàng Nhỏ", 80, "Cá Vàng Nhỏ"},
		{"emoji with joiners", "👨‍👩‍👧 Bao", 80, "👨‍👩‍👧 Bao"},
		{"markup is text, not removed", "<b>Bao</b> & co", 80, "<b>Bao</b> & co"},
		{"outer spaces", "  Bao  ", 80, "Bao"},
		{"inner whitespace collapses", "Bao \t\r\n  the   fish", 80, "Bao the fish"},
		{"non-breaking and ideographic spaces", "Bao\u00a0\u3000fish", 80, "Bao fish"},
		{"control characters", "B\x00a\x1bo\x7f\u0085", 80, "Bao"},
		{"bidi override", "Bao\u202egnp.exe", 80, "Baognp.exe"},
		{"bidi isolates and marks", "\u2066B\u200fa\u2069o\u061c", 80, "Bao"},
		{"zero-width space and BOM", "B\u200ba\ufeffo", 80, "Bao"},
		{"language tags", "Bao\U000e0001\U000e0062", 80, "Bao"},
		{"noncharacters", "Ba\ufffe\uffffo", 80, "Bao"},
		{"invalid UTF-8", "Ba\xffo\xc0", 80, "Bao"},
		{"only junk", "\x00 \u202e\n", 80, ""},
		{"exactly at the limit", "abcde", 5, "abcde"},
		{"one over the limit", "abcdef", 5, "abcd…"},
		{"limit counts characters, not bytes", "ééééé", 5, "ééééé"},
		{"cut at a space", "ab cdef", 3, "ab…"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := cleanText(test.input, test.limit)
			if got != test.want {
				t.Fatalf("cleanText(%q, %d) = %q, want %q", test.input, test.limit, got, test.want)
			}
			if count := utf8.RuneCountInString(got); count > test.limit {
				t.Fatalf("result has %d characters, the limit is %d", count, test.limit)
			}
		})
	}

	long := cleanText(strings.Repeat("x", 500), maxNameRunes)
	if utf8.RuneCountInString(long) != maxNameRunes || !strings.HasSuffix(long, "…") {
		t.Errorf("a 500-character name became %d characters: %q", utf8.RuneCountInString(long), long)
	}
}

func TestMetadataBoundsTheNameLength(t *testing.T) {
	fish := sampleFish()
	fish.Name = strings.Repeat("x", 100_000)
	raw := marshal(t, Metadata(fish, "https://fish.example/api/v1", "https://fish.example"))
	if len(raw) > 2000 {
		t.Fatalf("a huge name made %d bytes of metadata", len(raw))
	}
	if bytes.Count([]byte(raw), []byte("x")) < maxNameRunes {
		t.Errorf("expected the first %d characters of the name to remain", maxNameRunes)
	}
}
