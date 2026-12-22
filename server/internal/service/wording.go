package service

import (
	"fmt"
	"strings"
	"time"
)

// Relative times are written in whole units that are counted, never rounded
// up, the way the client words its own timestamps and countdowns: 46 hours
// ago is "1 day ago", and 44 minutes 59 seconds to go is "44 minutes".

// elapsed writes how long ago something happened, in one whole unit:
// "less than a minute", "12 minutes", "3 hours", "2 days".
func elapsed(d time.Duration) string {
	switch {
	case d < time.Minute:
		return "less than a minute"
	case d < time.Hour:
		return plural(int(d/time.Minute), "minute", "minutes")
	case d < 24*time.Hour:
		return plural(int(d/time.Hour), "hour", "hours")
	default:
		return plural(int(d/(24*time.Hour)), "day", "days")
	}
}

// duration writes a length of time or a wait in whole minutes:
// "less than a minute", "45 minutes", "2 hours", "2 h 10 min".
func duration(d time.Duration) string {
	total := int(d / time.Minute)
	if total < 1 {
		return "less than a minute"
	}
	if total < 60 {
		return plural(total, "minute", "minutes")
	}
	hours, rest := total/60, total%60
	if rest == 0 {
		return plural(hours, "hour", "hours")
	}
	return fmt.Sprintf("%d h %d min", hours, rest)
}

// withArticle puts "a" or "an" in front of a name, picked by the sound the
// name starts with rather than its first letter: "an Azurefin Angelfish",
// "a Cloudscale Guppy", "an epic", "an hour", "a Unicorn Tang". Every message
// that puts an article before a species, item or other inserted name goes
// through here.
func withArticle(name string) string {
	if startsWithVowelSound(name) {
		return "an " + name
	}
	return "a " + name
}

// Words that are spelled with a vowel and said with a consonant ("a unicorn",
// "a one-off", "a European"), and the other way round ("an hour").
var (
	consonantSoundPrefixes = []string{"uni", "use", "usa", "usu", "ute", "uti", "ura", "ure", "uro", "ubi", "uku", "eu", "ewe", "one", "once"}
	vowelSoundPrefixes     = []string{"hour", "honest", "honor", "honour", "heir", "unin", "unim"}
)

// startsWithVowelSound reports whether the first word of a name is said with
// a vowel first. It knows the regular case and the common exceptions of
// English; it is not a pronunciation dictionary.
func startsWithVowelSound(name string) bool {
	fields := strings.Fields(strings.ToLower(name))
	if len(fields) == 0 {
		return false
	}
	word := strings.Trim(fields[0], "\"'“”‘’(")
	if word == "" {
		return false
	}
	// The exceptions first: "an hour", and "an uninvited" against "a unicorn".
	for _, prefix := range vowelSoundPrefixes {
		if strings.HasPrefix(word, prefix) {
			return true
		}
	}
	for _, prefix := range consonantSoundPrefixes {
		if strings.HasPrefix(word, prefix) {
			return false
		}
	}
	return strings.ContainsRune("aeiou", rune(word[0]))
}
