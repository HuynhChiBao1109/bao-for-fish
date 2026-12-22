package game

import (
	"math"
	"math/rand/v2"
	"regexp"
	"strings"
	"testing"
)

func newRand(seed uint64) *rand.Rand {
	return rand.New(rand.NewPCG(seed, seed+1))
}

func TestGenesRoundTripAsHex(t *testing.T) {
	genes := RandomGenes(newRand(1))
	text := genes.Hex()
	if !regexp.MustCompile(`^0x[0-9a-f]{64}$`).MatchString(text) {
		t.Fatalf("genes = %q, want 0x and 64 hex characters", text)
	}
	parsed, ok := ParseGenes(text)
	if !ok || parsed != genes {
		t.Fatalf("ParseGenes(%q) = %v, %v", text, parsed, ok)
	}
	if _, ok := ParseGenes("0x1234"); ok {
		t.Fatal("short genes must not parse")
	}
	if _, ok := ParseGenes(""); ok {
		t.Fatal("empty genes must not parse")
	}
}

func TestLookIsDerivedFromGenesAlone(t *testing.T) {
	colour := regexp.MustCompile(`^#[0-9a-f]{6}$`)
	// The enums of client/src/api/types.ts.
	patterns := map[string]bool{"plain": true, "stripes": true, "spots": true, "patches": true, "gradient": true}
	fins := map[string]bool{"round": true, "fork": true, "veil": true, "spike": true}

	r := newRand(2)
	for i := 0; i < 500; i++ {
		genes := RandomGenes(r)
		look := LookOf(genes, "koi")
		if look != LookOf(genes, "koi") {
			t.Fatal("the same genes must always give the same look")
		}
		if look.Body != "koi" || !patterns[look.Pattern] || !fins[look.Fin] {
			t.Fatalf("look = %+v, want contract enums", look)
		}
		for _, value := range []string{look.Primary, look.Secondary, look.Accent} {
			if !colour.MatchString(value) {
				t.Fatalf("colour = %q, want #rrggbb", value)
			}
		}
		if factor := genes.SizeFactor(); factor < 0.9 || factor > 1.1 {
			t.Fatalf("size factor = %.3f, want 0.90–1.10", factor)
		}
	}
}

func TestSexGene(t *testing.T) {
	genes := RandomGenes(newRand(3))
	if got := genes.WithSex(SexMale).Sex(); got != SexMale {
		t.Fatalf("sex = %s, want male", got)
	}
	if got := genes.WithSex(SexFemale).Sex(); got != SexFemale {
		t.Fatalf("sex = %s, want female", got)
	}
	changed := genes.WithSex(SexMale)
	for i := 0; i < 31; i++ {
		if changed[i] != genes[i] {
			t.Fatal("setting the sex must not touch other genes")
		}
	}
}

func TestSeededGenesAreStable(t *testing.T) {
	if GenesFromSeed("2-0183/5") != GenesFromSeed("2-0183/5") {
		t.Fatal("the same seed must give the same genes")
	}
	if GenesFromSeed("2-0183/5") == GenesFromSeed("2-0183/6") {
		t.Fatal("different seeds must give different genes")
	}
}

func TestCrossoverInheritsWholeTraits(t *testing.T) {
	var mother, father Genes
	for i := range mother {
		mother[i], father[i] = 0x11, 0xEE
	}
	r := newRand(4)
	fromMother, fromFather, mutated := 0, 0, 0
	for i := 0; i < 400; i++ {
		child := CrossGenes(mother, father, r)
		for _, group := range geneGroups {
			allMother, allFather := true, true
			for j := group[0]; j < group[1]; j++ {
				allMother = allMother && child[j] == mother[j]
				allFather = allFather && child[j] == father[j]
			}
			switch {
			case allMother:
				fromMother++
			case allFather:
				fromFather++
			default:
				mutated++
			}
		}
	}
	total := float64(fromMother + fromFather + mutated)
	if share := float64(mutated) / total; share < 0.02 || share > 0.06 {
		t.Fatalf("mutation share = %.3f, want about %.2f", share, GeneMutationChance)
	}
	if ratio := float64(fromMother) / float64(fromFather); ratio < 0.9 || ratio > 1.1 {
		t.Fatalf("mother/father ratio = %.2f, want about 1", ratio)
	}
}

func TestBrandCastKeepsItsLook(t *testing.T) {
	base := RandomGenes(newRand(5))
	bao, ok := BrandGenes("Bao", SpeciesGuppy, base)
	if !ok {
		t.Fatal("Bao the guppy is part of the brand cast")
	}
	again, _ := BrandGenes("Bao", SpeciesGuppy, RandomGenes(newRand(6)))
	if LookOf(bao, "guppy") != LookOf(again, "guppy") {
		t.Fatal("Bao must look the same whatever the base genes are")
	}
	if _, ok := BrandGenes("Nemo", SpeciesGuppy, base); ok {
		t.Fatal("an unknown name is not a brand fish")
	}
}

func TestOddsTablesAddUpToOne(t *testing.T) {
	sum := func(table []Chance) float64 {
		total := 0.0
		for _, option := range table {
			total += option.Chance
		}
		return total
	}
	for code := range eggPools {
		pool, _ := EggPoolFor(code)
		if math.Abs(sum(pool.RarityOdds)-1) > 1e-9 || math.Abs(sum(pool.SpeciesOdds())-1) > 1e-9 {
			t.Fatalf("%s: odds do not add up to 1", code)
		}
	}
	for _, mother := range Rarities {
		for _, father := range Rarities {
			if total := sum(BreedingRarityOdds(mother, father)); math.Abs(total-1) > 1e-9 {
				t.Fatalf("breeding %s × %s: odds add up to %.3f", mother, father, total)
			}
		}
	}
	odds := BreedingRarityOdds(RarityCommon, RarityRare)
	want := map[string]float64{RarityCommon: 0.52, RarityRare: 0.42, RarityEpic: 0.06}
	for _, option := range odds {
		if math.Abs(option.Chance-want[option.Key]) > 1e-9 {
			t.Fatalf("common × rare: %s = %.2f, want %.2f", option.Key, option.Chance, want[option.Key])
		}
	}
	if got := BreedingSpeciesOdds(SpeciesGuppy, SpeciesGuppy); len(got) != 1 || got[0].Chance != 1 {
		t.Fatalf("same-species odds = %+v, want one certain species", got)
	}
}

func TestKeeperLevels(t *testing.T) {
	cases := []struct{ xp, level, into, next int }{
		{0, 1, 0, 100}, {99, 1, 99, 100}, {100, 2, 0, 150}, {249, 2, 149, 150}, {250, 3, 0, 200}, {-5, 1, 0, 100},
	}
	for _, c := range cases {
		level, into, next := KeeperLevel(c.xp)
		if level != c.level || into != c.into || next != c.next {
			t.Fatalf("KeeperLevel(%d) = %d, %d, %d; want %d, %d, %d", c.xp, level, into, next, c.level, c.into, c.next)
		}
	}
}

func TestCatalogIsConsistent(t *testing.T) {
	seen := map[string]bool{}
	for _, item := range Items {
		if seen[item.Code] {
			t.Fatalf("duplicate item code %s", item.Code)
		}
		seen[item.Code] = true
		if item.PackSize < 1 {
			t.Fatalf("%s: pack size must be at least 1", item.Code)
		}
		if item.Category == CategoryEgg {
			if _, ok := EggPoolFor(item.Code); !ok {
				t.Fatalf("%s: egg has no pool", item.Code)
			}
		}
		if item.Category == CategoryEquipment && item.EquipmentKind == EquipTank && TierIndex(item.TankTier) != item.EquipmentLevel {
			t.Fatalf("%s: tank level %d does not match tier %s", item.Code, item.EquipmentLevel, item.TankTier)
		}
	}
	for _, disease := range Diseases {
		medicine, ok := MedicineFor(disease.Code)
		if !ok || medicine.Code != disease.MedicineCode {
			t.Fatalf("%s: medicine %q is not in the catalog", disease.Code, disease.MedicineCode)
		}
	}
	for _, code := range DefaultDecor {
		if item, ok := ItemByCode(code); !ok || item.PearlCost != 0 {
			t.Fatalf("default decor %s must exist and be free", code)
		}
	}
	if len(SpeciesList) != 8 {
		t.Fatalf("species = %d, want 8", len(SpeciesList))
	}
	// Every species must be able to share a tank at some temperature.
	low, high := 0.0, 100.0
	for _, species := range SpeciesList {
		low, high = math.Max(low, species.TempMin), math.Min(high, species.TempMax)
	}
	if low > high {
		t.Fatalf("no temperature suits every species (%.0f > %.0f)", low, high)
	}
}

func TestLegacySpeciesNames(t *testing.T) {
	for name, want := range map[string]string{
		"Cloudscale Fish": SpeciesGuppy, "Azurefin Fish": SpeciesAngelfish,
		"Firetail Fish": SpeciesBetta, "Deepwood Fish": SpeciesTetra,
	} {
		if got := SpeciesCodeForLegacyName(name); got != want {
			t.Fatalf("SpeciesCodeForLegacyName(%q) = %s, want %s", name, got, want)
		}
	}
	if _, ok := SpeciesByCode(SpeciesCodeForLegacyName("Something Unknown")); !ok {
		t.Fatal("an unknown legacy name must still map to a real species")
	}
}

func TestFreeName(t *testing.T) {
	genes := GenesFromSeed("free-name")
	usual := NameFor(genes)

	taken := map[string]bool{}
	if got := FreeName(genes, taken); got != usual || !taken[NameKey(usual)] {
		t.Fatalf("FreeName with nothing taken = %q (taken %v), want %q and the name marked", got, taken, usual)
	}

	// The usual name is gone: the next ones on the list are handed out, each once.
	seen := map[string]bool{NameKey(usual): true}
	for i := 1; i < len(fryNames); i++ {
		name := FreeName(genes, taken)
		if seen[NameKey(name)] {
			t.Fatalf("FreeName handed out %q twice", name)
		}
		seen[NameKey(name)] = true
	}
	if len(seen) != len(fryNames) {
		t.Fatalf("%d names handed out, want all %d", len(seen), len(fryNames))
	}
	// Every name taken: the genes' own name again, rather than none.
	if got := FreeName(genes, taken); got != usual {
		t.Fatalf("FreeName with every name taken = %q, want %q", got, usual)
	}

	// Names are compared without regard to case or surrounding spaces.
	if got := FreeName(genes, map[string]bool{NameKey("  " + strings.ToUpper(usual) + " "): true}); got == usual {
		t.Fatalf("FreeName returned %q although it is taken in another case", got)
	}

	// The list itself has no repeats, or keeping names apart could not work.
	listed := map[string]bool{}
	for _, name := range fryNames {
		if listed[NameKey(name)] {
			t.Fatalf("the name list has %q twice", name)
		}
		listed[NameKey(name)] = true
	}
}
