package game

// TaskDef is one daily task. A full day pays 20 pearls.
type TaskDef struct {
	Code         string
	Title        string
	Target       int
	RewardPearls int
}

const (
	TaskFeed     = "feed_three"
	TaskPlay     = "play_twice"
	TaskTest     = "test_water"
	TaskMaintain = "maintain_water"
)

var DailyTasks = []TaskDef{
	{Code: TaskFeed, Title: "Feed your fish three times", Target: 3, RewardPearls: 5},
	{Code: TaskPlay, Title: "Play with a fish twice", Target: 2, RewardPearls: 4},
	{Code: TaskTest, Title: "Test the water", Target: 1, RewardPearls: 4},
	{Code: TaskMaintain, Title: "Change the water or clean the filter", Target: 1, RewardPearls: 7},
}

// IsDailyTask reports whether a task code belongs to today's task set.
func IsDailyTask(code string) bool {
	for _, task := range DailyTasks {
		if task.Code == code {
			return true
		}
	}
	return false
}

// Progress is the lifetime record achievements are measured against.
type Progress struct {
	Feedings      int
	WaterChanges  int
	PristineTests int
	EggsHatched   int
	SpeciesOwned  int
	Treatments    int
	BestStreak    int
	FishSold      int
	FishMinted    int
}

// Achievement is a lifetime goal that pays pearls once.
type Achievement struct {
	Code         string
	Title        string
	Description  string
	RewardPearls int
	Target       int
	// Measure reads the current progress toward Target.
	Measure func(Progress) int
}

const AchievementFirstMint = "first_mint"

var Achievements = []Achievement{
	{Code: "first_feeding", Title: "First Meal", Description: "Feed a hungry fish.", RewardPearls: 5, Target: 1,
		Measure: func(p Progress) int { return p.Feedings }},
	{Code: "feedings_50", Title: "Well Fed", Description: "Feed hungry fish 50 times.", RewardPearls: 20, Target: 50,
		Measure: func(p Progress) int { return p.Feedings }},
	{Code: "first_water_change", Title: "Fresh Start", Description: "Change the water for the first time.", RewardPearls: 5, Target: 1,
		Measure: func(p Progress) int { return p.WaterChanges }},
	{Code: "water_changes_10", Title: "Tide Keeper", Description: "Change the water 10 times.", RewardPearls: 20, Target: 10,
		Measure: func(p Progress) int { return p.WaterChanges }},
	{Code: "pristine_tests_5", Title: "Crystal Clear", Description: "Test the water and find it pristine 5 times, at least 6 hours apart.", RewardPearls: 20, Target: 5,
		Measure: func(p Progress) int { return p.PristineTests }},
	{Code: "first_hatch", Title: "New Life", Description: "Hatch your first egg.", RewardPearls: 10, Target: 1,
		Measure: func(p Progress) int { return p.EggsHatched }},
	{Code: "hatches_5", Title: "Nursery Hand", Description: "Hatch 5 eggs.", RewardPearls: 30, Target: 5,
		Measure: func(p Progress) int { return p.EggsHatched }},
	{Code: "species_6", Title: "Curator", Description: "Keep 6 different species at the same time.", RewardPearls: 25, Target: 6,
		Measure: func(p Progress) int { return p.SpeciesOwned }},
	{Code: "cures_3", Title: "Fish Doctor", Description: "Cure 3 sick fish.", RewardPearls: 20, Target: 3,
		Measure: func(p Progress) int { return p.Treatments }},
	{Code: "streak_7", Title: "Steady Hands", Description: "Care for your tank 7 days in a row.", RewardPearls: 40, Target: 7,
		Measure: func(p Progress) int { return p.BestStreak }},
	{Code: "first_sale", Title: "Open for Business", Description: "Sell a fish on the market.", RewardPearls: 15, Target: 1,
		Measure: func(p Progress) int { return p.FishSold }},
	{Code: AchievementFirstMint, Title: "On the Record", Description: "Mint a fish as an NFT.", RewardPearls: 25, Target: 1,
		Measure: func(p Progress) int { return p.FishMinted }},
}
