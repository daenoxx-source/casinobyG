export type StageId =
  | "beginner"
  | "casual"
  | "amateur"
  | "intermediate"
  | "candidate"
  | "master"
  | "grandmaster";

export type StageDef = {
  id: StageId;
  name: string;
  description: string;
  chessLabel: string;
  checkersLabel: string;
  chessTarget: number;
  checkersTarget: number;
  depth: number;
};

export const STAGES: StageDef[] = [
  { id: "beginner", name: "Beginner / Novice", description: "Learning piece movement and basic rules; frequent blunders.", chessLabel: "400–1000", checkersLabel: "800–1200", chessTarget: 750, checkersTarget: 1000, depth: 1 },
  { id: "casual", name: "Casual / Recreational", description: "Spots simple tactics and 1-move threats; minimal opening theory.", chessLabel: "1000–1400", checkersLabel: "1200–1500", chessTarget: 1200, checkersTarget: 1350, depth: 1 },
  { id: "amateur", name: "Amateur / Club", description: "Knows common openings, basic endgames, and multi-move tactics.", chessLabel: "1400–1800", checkersLabel: "1500–1900", chessTarget: 1600, checkersTarget: 1700, depth: 2 },
  { id: "intermediate", name: "Intermediate / Strong Amateur", description: "Plans ahead, studies structure and endgame patterns consistently.", chessLabel: "1800–2199", checkersLabel: "1900–2199", chessTarget: 2000, checkersTarget: 2050, depth: 2 },
  { id: "candidate", name: "Candidate / Expert", description: "Deep calculation, prepared repertoires, sharp positional judgment.", chessLabel: "2200–2299", checkersLabel: "2200+", chessTarget: 2250, checkersTarget: 2250, depth: 3 },
  { id: "master", name: "Master", description: "High accuracy, strong theoretical memory, rare unforced errors.", chessLabel: "2300–2499", checkersLabel: "2200–2400+", chessTarget: 2400, checkersTarget: 2350, depth: 3 },
  { id: "grandmaster", name: "Grandmaster / Elite", description: "World-class preparation, calculation, and endgame mastery.", chessLabel: "2500+ (2800+ Super-GM)", checkersLabel: "Top championship tier", chessTarget: 2650, checkersTarget: 2550, depth: 4 },
];

export type ProfileStats = {
  rating: number;
  peakRating: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
  badges: string[];
  lastRefillDate: string;
};

const KEY = "casino-progression-v1";

export function defaultStats(initialRating = 1200): ProfileStats {
  return {
    rating: initialRating,
    peakRating: initialRating,
    wins: 0,
    losses: 0,
    draws: 0,
    streak: 0,
    bestStreak: 0,
    badges: [],
    lastRefillDate: "",
  };
}

export function loadStats(gameKey: string, initialRating = 1200): ProfileStats {
  try {
    const raw = localStorage.getItem(`${KEY}-${gameKey}`);
    if (!raw) return defaultStats(initialRating);
    return { ...defaultStats(initialRating), ...JSON.parse(raw) };
  } catch {
    return defaultStats(initialRating);
  }
}

export function saveStats(gameKey: string, stats: ProfileStats) {
  try { localStorage.setItem(`${KEY}-${gameKey}`, JSON.stringify(stats)); } catch {}
}

export function stageForRating(rating: number): StageDef {
  if (rating < 1000) return STAGES[0];
  if (rating < 1400) return STAGES[1];
  if (rating < 1800) return STAGES[2];
  if (rating < 2200) return STAGES[3];
  if (rating < 2300) return STAGES[4];
  if (rating < 2500) return STAGES[5];
  return STAGES[6];
}

export function applyMatchResult(
  gameKey: string,
  opponentStageId: StageId,
  result: "win" | "loss" | "draw",
  isCheckers = false
): { stats: ProfileStats; delta: number; stage: StageDef } {
  const stats = loadStats(gameKey, isCheckers ? 1200 : 1200);
  const opp = STAGES.find((s) => s.id === opponentStageId) || STAGES[1];
  const oppRating = isCheckers ? opp.checkersTarget : opp.chessTarget;
  const score = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
  const expected = 1 / (1 + Math.pow(10, (oppRating - stats.rating) / 400));
  const K = stats.rating < 2000 ? 32 : stats.rating < 2400 ? 24 : 16;
  const delta = Math.round(K * (score - expected));
  stats.rating = Math.max(400, stats.rating + delta);
  stats.peakRating = Math.max(stats.peakRating, stats.rating);
  if (result === "win") {
    stats.wins++;
    stats.streak++;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  } else if (result === "loss") {
    stats.losses++;
    stats.streak = 0;
  } else {
    stats.draws++;
  }
  const badges = new Set(stats.badges);
  if (stats.wins >= 1) badges.add("First Win");
  if (stats.bestStreak >= 3) badges.add("3-Win Streak");
  if (stats.peakRating >= 1800) badges.add("Strong Amateur");
  if (stats.peakRating >= 2200) badges.add("Expert Tier");
  stats.badges = [...badges];
  saveStats(gameKey, stats);
  return { stats, delta, stage: stageForRating(stats.rating) };
}

export function canClaimDailyRefill(stats: ProfileStats, bank: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  return bank < 100 || stats.lastRefillDate !== today;
}
