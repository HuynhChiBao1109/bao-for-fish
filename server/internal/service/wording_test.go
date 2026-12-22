package service

import (
	"testing"
	"time"

	"server/internal/game"
)

// Every relative time the server writes is counted in whole units and never
// rounded up, like the client's own "… ago" and countdown wording.
func TestElapsedCountsWholeUnits(t *testing.T) {
	cases := []struct {
		d    time.Duration
		want string
	}{
		{0, "less than a minute"},
		{59 * time.Second, "less than a minute"},
		{time.Minute, "1 minute"},
		{119 * time.Second, "1 minute"},
		{10*time.Minute + 30*time.Second, "10 minutes"},
		{59*time.Minute + 59*time.Second, "59 minutes"},
		{time.Hour, "1 hour"},
		{time.Hour + 59*time.Minute, "1 hour"},
		{23*time.Hour + 59*time.Minute, "23 hours"},
		{24 * time.Hour, "1 day"},
		{46 * time.Hour, "1 day"},
		{47*time.Hour + 59*time.Minute + 59*time.Second, "1 day"},
		{48 * time.Hour, "2 days"},
		{71 * time.Hour, "2 days"},
		{10 * 24 * time.Hour, "10 days"},
	}
	for _, c := range cases {
		if got := elapsed(c.d); got != c.want {
			t.Errorf("elapsed(%s) = %q, want %q", c.d, got, c.want)
		}
	}
}

func TestDurationCountsWholeMinutes(t *testing.T) {
	cases := []struct {
		d    time.Duration
		want string
	}{
		{0, "less than a minute"},
		{59 * time.Second, "less than a minute"},
		{time.Minute, "1 minute"},
		{44*time.Minute + 59*time.Second, "44 minutes"},
		{45 * time.Minute, "45 minutes"},
		{59*time.Minute + 59*time.Second, "59 minutes"},
		{time.Hour, "1 hour"},
		{time.Hour + 5*time.Minute + 40*time.Second, "1 h 5 min"},
		{2 * time.Hour, "2 hours"},
		{23*time.Hour + 59*time.Minute + 59*time.Second, "23 h 59 min"},
		{24 * time.Hour, "24 hours"},
	}
	for _, c := range cases {
		if got := duration(c.d); got != c.want {
			t.Errorf("duration(%s) = %q, want %q", c.d, got, c.want)
		}
	}
}

// The article follows the sound of the next word, not its first letter.
func TestWithArticle(t *testing.T) {
	cases := map[string]string{
		"Azurefin Angelfish": "an Azurefin Angelfish",
		"Cloudscale Guppy":   "a Cloudscale Guppy",
		"Emberdisc":          "an Emberdisc",
		"Deepwood Tetra":     "a Deepwood Tetra",
		"epic":               "an epic",
		"rare":               "a rare",
		"legendary":          "a legendary",
		"common":             "a common",
		"adult":              "an adult",
		"fry":                "a fry",
		"Air Stone":          "an Air Stone",
		"Ich Remedy":         "an Ich Remedy",
		"Epsom Salt Bath":    "an Epsom Salt Bath",
		"Mystery Egg":        "a Mystery Egg",
		"Oscar":              "an Oscar",
		"Umbrella Coral":     "an Umbrella Coral",
		"Unicorn Tang":       "a Unicorn Tang",
		"uniform":            "a uniform",
		"uninvited guest":    "an uninvited guest",
		"European Carp":      "a European Carp",
		"One-Spot Rasbora":   "a One-Spot Rasbora",
		"hour":               "an hour",
		"Heater":             "a Heater",
		"":                   "a ",
	}
	for name, want := range cases {
		if got := withArticle(name); got != want {
			t.Errorf("withArticle(%q) = %q, want %q", name, got, want)
		}
	}

	// Every name the game can put behind an article reads correctly: the
	// species, the items, the rarities and the growth stages.
	vowels := map[string]bool{
		"Azurefin Angelfish": true, "Air Stone": true, "Aqua Glow": true, "Ich Remedy": true, "Epsom Salt Bath": true,
		"epic": true, "adult": true,
	}
	var names []string
	for _, species := range game.SpeciesList {
		names = append(names, species.Name)
	}
	for _, item := range game.Items {
		names = append(names, item.Name)
	}
	names = append(names, "common", "rare", "epic", "legendary", "fry", "juvenile", "adult")
	for _, name := range names {
		want := "a " + name
		if vowels[name] {
			want = "an " + name
		}
		if got := withArticle(name); got != want {
			t.Errorf("withArticle(%q) = %q, want %q", name, got, want)
		}
	}
}
