package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"server/internal/apperror"
	"server/internal/dto"
	"server/internal/game"
	"server/internal/gamestate"
	"server/internal/model"
	"server/internal/repository"
	"server/internal/sim"
)

// World is one keeper's whole game, loaded inside a transaction with the
// keeper's row locked and already ticked up to Now. Actions change the
// loaded rows in memory; everything is written back when the action ends.
type World struct {
	svc *Service
	ctx context.Context
	tx  *repository.Repository

	Now    time.Time
	Player *model.Player
	Tank   *model.Tank
	// Fish is every fish the keeper owns, in every location, by id.
	Fish []*model.Fish
	// Eggs are the eggs still in the hatchery.
	Eggs  []*model.Egg
	Stats *model.PlayerStats
	// Tasks are today's daily tasks in catalog order.
	Tasks []*model.DailyTask

	// earlierTasks are finished, unclaimed tasks from before today.
	earlierTasks []*model.DailyTask
	tasksDirty   map[*model.DailyTask]bool

	inventory      map[string]*model.InventoryItem
	inventoryDirty map[string]bool
	unlocked       map[string]*model.PlayerAchievement

	journal  []*model.JournalEntry
	readings []*model.WaterReading
	dirty    bool

	startPearls int
	out         outcome
}

// outcome collects what an action did, for the toast.
type outcome struct {
	message  string
	warnings []string
	fishXP   int
	keeperXP int
	levelUp  bool
	unlocked []string
	fishID   *uint
	eggID    *uint
}

// Mutate runs one keeper action: it locks the keeper, loads and ticks the
// world, runs the action, pays out achievements, saves and returns the new
// snapshot with the action's outcome. If the action returns an error nothing
// is saved, not even the tick; the tick is deterministic, so the next
// request replays it identically.
func (s *Service) Mutate(ctx context.Context, playerID uint, action func(w *World) error) (*dto.Mutation, error) {
	return s.mutateLocking(ctx, playerID, nil, action)
}

// mutateLocking is Mutate for actions that also change other keepers (a
// market sale). Their rows are locked together with the acting keeper's.
func (s *Service) mutateLocking(ctx context.Context, playerID uint, others []uint, action func(w *World) error) (*dto.Mutation, error) {
	var result *dto.Mutation
	err := s.repo.Transaction(ctx, func(tx *repository.Repository) error {
		world, err := s.loadWorld(ctx, tx, playerID, others...)
		if err != nil {
			return err
		}
		if err := action(world); err != nil {
			return err
		}
		world.dirty = true
		if err := world.unlockAchievements(); err != nil {
			return err
		}
		if err := world.save(); err != nil {
			return err
		}
		result = &dto.Mutation{Snapshot: world.Snapshot(), Outcome: world.outcome()}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// View loads and ticks the keeper's world for reading. The tick is saved.
func (s *Service) View(ctx context.Context, playerID uint, read func(w *World) error) error {
	return s.repo.Transaction(ctx, func(tx *repository.Repository) error {
		world, err := s.loadWorld(ctx, tx, playerID)
		if err != nil {
			return err
		}
		if err := read(world); err != nil {
			return err
		}
		return world.save()
	})
}

func (s *Service) loadWorld(ctx context.Context, tx *repository.Repository, playerID uint, others ...uint) (*World, error) {
	locked, err := tx.LockPlayers(ctx, append([]uint{playerID}, others...)...)
	if err != nil {
		return nil, err
	}
	player := locked[playerID]
	if player == nil || player.IsHouse {
		return nil, apperror.ErrUnauthorized
	}

	world := &World{
		svc: s, ctx: ctx, tx: tx,
		Now:            s.Now(),
		Player:         player,
		tasksDirty:     map[*model.DailyTask]bool{},
		inventory:      map[string]*model.InventoryItem{},
		inventoryDirty: map[string]bool{},
		unlocked:       map[string]*model.PlayerAchievement{},
	}

	world.Tank, err = tx.TankByPlayer(ctx, playerID)
	if errors.Is(err, apperror.ErrNotFound) {
		// Every keeper gets a tank at sign-up; this repairs a row lost by hand.
		world.Tank = s.newTank(player, world.Now)
		err = tx.CreateTank(ctx, world.Tank)
	}
	if err != nil {
		return nil, err
	}
	if world.Fish, err = tx.FishByOwner(ctx, playerID); err != nil {
		return nil, err
	}
	if world.Eggs, err = tx.PendingEggs(ctx, playerID); err != nil {
		return nil, err
	}
	if world.Stats, err = tx.Stats(ctx, playerID); err != nil {
		return nil, err
	}
	items, err := tx.Inventory(ctx, playerID)
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		world.inventory[item.ItemCode] = item
	}
	achievements, err := tx.Achievements(ctx, playerID)
	if err != nil {
		return nil, err
	}
	for _, achievement := range achievements {
		world.unlocked[achievement.Code] = achievement
	}
	if err := world.loadTasks(); err != nil {
		return nil, err
	}

	// A heater target saved before targets were held to the heater's limit is
	// brought down to it: that is where the water has been settling all along.
	if limit := sim.HeaterMaxTemperature(world.Tank.HeaterLevel); world.Tank.HeaterLevel > 0 && world.Tank.TargetTemperature > limit {
		world.Tank.TargetTemperature = limit
		world.dirty = true
	}

	world.resetBrokenStreak()
	world.tick()
	world.out = outcome{} // level-ups during the tick are not the action's doing
	world.startPearls = player.Pearls
	return world, nil
}

// loadTasks loads today's tasks, creating the ones that do not exist yet.
func (w *World) loadTasks() error {
	today := dayOf(w.Now)
	existing, err := w.tx.DailyTasksOn(w.ctx, w.Player.ID, today)
	if err != nil {
		return err
	}
	byCode := make(map[string]*model.DailyTask, len(existing))
	for _, task := range existing {
		byCode[task.Code] = task
	}
	for _, def := range game.DailyTasks {
		task := byCode[def.Code]
		if task == nil {
			task = &model.DailyTask{
				PlayerID: w.Player.ID, TaskDate: today, Code: def.Code,
				Title: def.Title, Target: def.Target, RewardPearls: def.RewardPearls,
			}
			if err := w.tx.CreateDailyTask(w.ctx, task); err != nil {
				return err
			}
		}
		w.Tasks = append(w.Tasks, task)
	}

	claimable, err := w.tx.ClaimableTasks(w.ctx, w.Player.ID)
	if err != nil {
		return err
	}
	current := make(map[uint]bool, len(w.Tasks))
	for _, task := range w.Tasks {
		current[task.ID] = true
	}
	for _, task := range claimable {
		if !current[task.ID] {
			w.earlierTasks = append(w.earlierTasks, task)
		}
	}
	return nil
}

// tick advances the world from where the simulation stopped to Now.
func (w *World) tick() {
	tank := w.Tank
	if tank.SimulatedAt == nil {
		now := w.Now
		tank.SimulatedAt = &now
		w.dirty = true
		return
	}
	if w.Now.Sub(*tank.SimulatedAt) < time.Minute {
		return // too little time to matter; keep the request read-only
	}

	state := sim.State{Tank: gamestate.TankState(tank), Fish: make([]sim.Fish, len(w.Fish))}
	names := make(map[uint]*model.Fish, len(w.Fish))
	for i, fish := range w.Fish {
		state.Fish[i] = gamestate.FishState(fish)
		names[fish.ID] = fish
	}

	result := sim.Advance(state, *tank.SimulatedAt, w.Now, w.svc.rolls)

	gamestate.ApplyTank(tank, result.State.Tank)
	for i, fish := range w.Fish {
		gamestate.ApplyFish(fish, result.State.Fish[i])
	}
	for _, reading := range result.Readings {
		w.readings = append(w.readings, gamestate.Reading(tank.ID, reading.Water, model.ReadingAuto, reading.At))
	}
	for _, event := range result.Events {
		fish := names[event.FishID]
		if fish == nil {
			continue
		}
		switch event.Kind {
		case sim.EventDisease:
			summary := fmt.Sprintf("%s came down with %s.", fish.Name, game.DiseaseLabel(event.Disease))
			if event.Spread {
				summary = fmt.Sprintf("%s caught %s from a tank mate.", fish.Name, game.DiseaseLabel(event.Disease))
			}
			w.LogAt(event.At, "disease", summary, fish, 0, 0)
		case sim.EventGrowth:
			summary := fmt.Sprintf("%s grew into a juvenile.", fish.Name)
			if event.Stage == sim.StageAdult {
				summary = fmt.Sprintf("%s is fully grown: an adult now.", fish.Name)
			}
			w.LogAt(event.At, "growth", summary, fish, 0, sim.GrowthStageXP)
		case sim.EventLevelUp:
			w.LogAt(event.At, "level_up", fmt.Sprintf("%s reached level %d.", fish.Name, event.Level), fish, 0, 0)
		}
	}

	now := w.Now
	tank.SimulatedAt = &now
	w.dirty = true
}

// save writes everything the request changed.
func (w *World) save() error {
	if !w.dirty {
		return nil
	}
	w.Player.Level, _, _ = game.KeeperLevel(w.Player.XP)
	if err := w.tx.SavePlayer(w.ctx, w.Player); err != nil {
		return err
	}
	if err := w.tx.SaveTank(w.ctx, w.Tank); err != nil {
		return err
	}
	for _, fish := range w.Fish {
		if err := w.tx.SaveFish(w.ctx, fish); err != nil {
			return err
		}
	}
	if err := w.tx.SaveStats(w.ctx, w.Stats); err != nil {
		return err
	}
	for task := range w.tasksDirty {
		if err := w.tx.SaveDailyTask(w.ctx, task); err != nil {
			return err
		}
	}
	for code := range w.inventoryDirty {
		if err := w.tx.SaveInventoryItem(w.ctx, w.inventory[code]); err != nil {
			return err
		}
	}
	if err := w.tx.AddJournal(w.ctx, w.journal); err != nil {
		return err
	}
	if err := w.tx.AddReadings(w.ctx, w.readings); err != nil {
		return err
	}
	if len(w.readings) > 0 {
		if err := w.tx.PruneReadings(w.ctx, w.Tank.ID, w.Now.Add(-game.ReadingRetention)); err != nil {
			return err
		}
	}
	w.journal, w.readings = nil, nil
	w.tasksDirty, w.inventoryDirty = map[*model.DailyTask]bool{}, map[string]bool{}
	w.dirty = false
	return nil
}

// Repository is the transaction-bound data layer of this request.
func (w *World) Repository() *repository.Repository { return w.tx }

// Context is the request context.
func (w *World) Context() context.Context { return w.ctx }

// ---------------------------------------------------------------------------
// Outcome
// ---------------------------------------------------------------------------

// Say sets the one sentence the action reports.
func (w *World) Say(format string, args ...any) {
	w.out.message = fmt.Sprintf(format, args...)
}

// Warn adds a caution to the outcome.
func (w *World) Warn(format string, args ...any) {
	w.out.warnings = append(w.out.warnings, fmt.Sprintf(format, args...))
}

// About names the fish or egg the outcome is about.
func (w *World) About(fish *model.Fish, egg *model.Egg) {
	if fish != nil {
		id := fish.ID
		w.out.fishID = &id
	}
	if egg != nil {
		id := egg.ID
		w.out.eggID = &id
	}
}

// xpGain is the XP an action reports: the fish's XP for fish care, the
// keeper's XP for everything else.
func (w *World) xpGain() int {
	if w.out.fishXP > 0 {
		return w.out.fishXP
	}
	return w.out.keeperXP
}

func (w *World) outcome() dto.ActionOutcome {
	result := dto.ActionOutcome{
		Message:              w.out.message,
		Warnings:             w.out.warnings,
		XPGain:               w.xpGain(),
		PearlsDelta:          w.Player.Pearls - w.startPearls,
		LevelUp:              w.out.levelUp,
		UnlockedAchievements: w.out.unlocked,
		FishID:               w.out.fishID,
		EggID:                w.out.eggID,
	}
	if result.Warnings == nil {
		result.Warnings = []string{}
	}
	if result.UnlockedAchievements == nil {
		result.UnlockedAchievements = []string{}
	}
	return result
}

// ---------------------------------------------------------------------------
// Logbook, XP, pearls
// ---------------------------------------------------------------------------

// Log writes a logbook entry dated now.
func (w *World) Log(kind, summary string, fish *model.Fish, pearlsDelta, xpDelta int) {
	w.LogAt(w.Now, kind, summary, fish, pearlsDelta, xpDelta)
}

// LogAt writes a logbook entry with its own date.
func (w *World) LogAt(at time.Time, kind, summary string, fish *model.Fish, pearlsDelta, xpDelta int) {
	w.journal = append(w.journal, journalEntry(w.Player.ID, at, kind, summary, fish, pearlsDelta, xpDelta))
	w.dirty = true
}

func journalEntry(playerID uint, at time.Time, kind, summary string, fish *model.Fish, pearlsDelta, xpDelta int) *model.JournalEntry {
	entry := &model.JournalEntry{
		PlayerID: playerID, Kind: kind, Summary: summary,
		PearlsDelta: pearlsDelta, XPDelta: xpDelta, CreatedAt: at,
	}
	if fish != nil {
		id := fish.ID
		entry.FishID = &id
		entry.FishName = fish.Name
	}
	return entry
}

// GrantKeeperXP adds keeper XP and records a level-up.
func (w *World) GrantKeeperXP(amount int) {
	if amount <= 0 {
		return
	}
	before, _, _ := game.KeeperLevel(w.Player.XP)
	w.Player.XP += amount
	after, _, _ := game.KeeperLevel(w.Player.XP)
	w.Player.Level = after
	w.out.keeperXP += amount
	if after > before {
		w.out.levelUp = true
		w.Log("level_up", fmt.Sprintf("You reached keeper level %d.", after), nil, 0, 0)
	}
}

// GrantFishXP adds fish XP and records a level-up.
func (w *World) GrantFishXP(fish *model.Fish, amount int) {
	if amount <= 0 {
		return
	}
	fish.XP += amount
	w.out.fishXP += amount
	if level := sim.LevelForXP(fish.XP); level > fish.Level {
		fish.Level = level
		w.out.levelUp = true
		w.Log("level_up", fmt.Sprintf("%s reached level %d.", fish.Name, level), fish, 0, 0)
	}
}

// Spend takes pearls, or fails with INSUFFICIENT_PEARLS.
func (w *World) Spend(amount int) error {
	if amount <= 0 {
		return nil
	}
	if w.Player.Pearls < amount {
		return apperror.Withf(apperror.ErrInsufficientPearls,
			"That costs %s and you have %s. Finish daily tasks or sell a fish to earn more.",
			pearls(amount), pearls(w.Player.Pearls))
	}
	w.Player.Pearls -= amount
	w.Stats.PearlsSpent += amount
	return nil
}

// Earn adds pearls.
func (w *World) Earn(amount int) {
	if amount <= 0 {
		return
	}
	w.Player.Pearls += amount
	w.Stats.PearlsEarned += amount
}

// ---------------------------------------------------------------------------
// Fish, inventory, tasks, streak
// ---------------------------------------------------------------------------

// FishByID finds one of the keeper's fish.
func (w *World) FishByID(id uint) (*model.Fish, error) {
	for _, fish := range w.Fish {
		if fish.ID == id {
			return fish, nil
		}
	}
	return nil, apperror.With(apperror.ErrNotFound, "That fish does not exist, or it is not yours.")
}

// removeFish drops a fish that changed owner from the loaded world.
func (w *World) removeFish(id uint) {
	for i, fish := range w.Fish {
		if fish.ID == id {
			w.Fish = append(w.Fish[:i], w.Fish[i+1:]...)
			return
		}
	}
}

// Population is the number of fish in the display tank.
func (w *World) Population() int { return gamestate.Population(w.Fish) }

// Capacity is how many fish the display tank holds.
func (w *World) Capacity() int { return game.TierByCode(w.Tank.Tier).Capacity }

// TankHasRoom reports whether one more fish fits in the display tank.
func (w *World) TankHasRoom() bool { return w.Population() < w.Capacity() }

// WaterScore is the score of the display tank's water.
func (w *World) WaterScore() float64 { return gamestate.WaterScore(w.Tank) }

func (w *World) fishOptions() dto.FishOptions {
	return dto.FishOptions{Now: w.Now, TankWaterScore: w.WaterScore(), DefaultChainID: w.svc.settings.Chain.ChainID}
}

// Quantity is how many units of an item the keeper holds.
func (w *World) Quantity(code string) int {
	if item := w.inventory[code]; item != nil {
		return item.Quantity
	}
	return 0
}

// AddItem puts units of an item into the inventory.
func (w *World) AddItem(code string, units int) {
	item := w.inventory[code]
	if item == nil {
		item = &model.InventoryItem{PlayerID: w.Player.ID, ItemCode: code}
		w.inventory[code] = item
	}
	item.Quantity += units
	w.inventoryDirty[code] = true
}

// TakeItem removes units of an item; it reports false when there are too few.
func (w *World) TakeItem(code string, units int) bool {
	item := w.inventory[code]
	if item == nil || item.Quantity < units {
		return false
	}
	item.Quantity -= units
	w.inventoryDirty[code] = true
	return true
}

// ProgressTask advances one of today's tasks.
func (w *World) ProgressTask(code string, amount int) {
	for _, task := range w.Tasks {
		if task.Code != code || task.Completed {
			continue
		}
		task.Progress = min(task.Target, task.Progress+amount)
		task.Completed = task.Progress >= task.Target
		w.tasksDirty[task] = true
	}
}

// claimableTasks are the finished tasks the keeper has not collected.
func (w *World) claimableTasks() []*model.DailyTask {
	tasks := append([]*model.DailyTask{}, w.earlierTasks...)
	for _, task := range w.Tasks {
		if task.Completed && !task.Claimed {
			tasks = append(tasks, task)
		}
	}
	return tasks
}

// MarkCare counts today as a care day for the streak.
func (w *World) MarkCare() {
	today := dayOf(w.Now)
	if w.Player.LastCareDate != nil {
		last := dayOf(*w.Player.LastCareDate)
		if last.Equal(today) {
			return
		}
		if last.Equal(today.AddDate(0, 0, -1)) {
			w.Player.StreakDays++
		} else {
			w.Player.StreakDays = 1
		}
	} else {
		w.Player.StreakDays = 1
	}
	w.Player.LastCareDate = &today
	w.Player.BestStreakDays = max(w.Player.BestStreakDays, w.Player.StreakDays)
}

// resetBrokenStreak zeroes the streak once a whole day passed without care.
func (w *World) resetBrokenStreak() {
	if w.Player.LastCareDate == nil || w.Player.StreakDays == 0 {
		return
	}
	if dayOf(*w.Player.LastCareDate).Before(dayOf(w.Now).AddDate(0, 0, -1)) {
		w.Player.StreakDays = 0
		w.dirty = true
	}
}

// RequireWallet fails with WALLET_REQUIRED for guest keepers. Blockchain
// features call it first.
func (w *World) RequireWallet() error {
	if !w.Player.HasWallet() {
		return apperror.ErrWalletRequired
	}
	return nil
}

// dayOf is midnight UTC of the day t falls on.
func dayOf(t time.Time) time.Time {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// pearls formats an amount of pearls for a sentence.
func pearls(amount int) string {
	if amount == 1 || amount == -1 {
		return fmt.Sprintf("%d pearl", amount)
	}
	return fmt.Sprintf("%d pearls", amount)
}

// plural picks the singular or plural word for a count.
func plural(count int, singular, pluralForm string) string {
	if count == 1 {
		return fmt.Sprintf("%d %s", count, singular)
	}
	return fmt.Sprintf("%d %s", count, pluralForm)
}
