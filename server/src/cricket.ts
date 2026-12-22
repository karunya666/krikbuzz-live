import type { BallRecord, InningsState, MatchRow, MatchState, OverSummary, PredictionBucket } from './types.js';

export const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

/**
 * Map numeric over runs to a prediction bucket.
 */
export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Score a prediction against the actual over runs.
 * 10 = exact bucket, 3 = adjacent bucket, 0 = otherwise.
 */
export function scorePrediction(predictedBucket: PredictionBucket | string, actualRuns: number) {
  const actualBucket = runsToBucket(actualRuns);
  const pIdx = BUCKETS.indexOf(predictedBucket as PredictionBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return { points: 0, actualBucket };
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { points: 10, actualBucket };
  if (diff === 1) return { points: 3, actualBucket };
  return { points: 0, actualBucket };
}

/**
 * Format legal ball count as cricket overs notation (e.g. 7 legal balls -> "1.1").
 */
export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

/**
 * Compute run rate (runs per over) accurately from total runs and legal balls.
 */
export function computeRunRate(runs: number, legalBalls: number): number {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

interface InternalInnings extends InningsState {
  oversMap: Record<number, OverSummary>;
}

function emptyInnings(innings: number, battingTeam: string, bowlingTeam: string): InternalInnings {
  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    totalBalls: 0,
    fours: 0,
    sixes: 0,
    wides: 0,
    noBalls: 0,
    overs: '0.0',
    runRate: 0,
    completedOvers: 0,
    ballsInCurrentOver: 0,
    isComplete: false,
    overSummaries: [],
    oversMap: {},
    batters: {},
    bowlers: {},
  };
}

/**
 * Compute full innings & match summary strictly from stored balls.
 */
export function computeMatchState(match: MatchRow, balls: BallRecord[]): MatchState {
  const oversLimit = match.overs_limit || 5;
  const maxWickets = match.max_wickets || 10;

  const inningsStats: Record<1 | 2, InternalInnings> = {
    1: emptyInnings(1, match.team_a, match.team_b),
    2: emptyInnings(2, match.team_b, match.team_a),
  };

  let lastSeq = 0;

  for (const ball of balls) {
    if (ball.seq > lastSeq) lastSeq = ball.seq;
    const inn = inningsStats[ball.innings as 1 | 2];
    if (!inn) continue;

    const totalRuns = Number(ball.runs_off_bat || 0) + Number(ball.extras || 0);
    inn.runs += totalRuns;
    inn.totalBalls += 1;
    if (ball.is_legal) inn.legalBalls += 1;
    if (ball.is_wicket) inn.wickets += 1;

    if (ball.runs_off_bat === 4 && !ball.is_wicket) inn.fours += 1;
    if (ball.runs_off_bat === 6 && !ball.is_wicket) inn.sixes += 1;
    if (ball.extra_type === 'wide') inn.wides += Number(ball.extras || 0);
    if (ball.extra_type === 'noball') inn.noBalls += Number(ball.extras || 0);

    const overKey = ball.over_num;
    if (!inn.oversMap[overKey]) {
      inn.oversMap[overKey] = {
        over: overKey,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        balls: [],
      };
    }
    const ov = inn.oversMap[overKey];
    ov.runs += totalRuns;
    if (ball.is_wicket) ov.wickets += 1;
    if (ball.is_legal) ov.legalBalls += 1;
    ov.balls.push(ball.seq);

    const batter = ball.batter || 'Batter';
    if (!inn.batters[batter]) {
      inn.batters[batter] = { name: batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    }
    inn.batters[batter].runs += Number(ball.runs_off_bat || 0);
    if (ball.extra_type !== 'wide') inn.batters[batter].balls += 1;
    if (ball.runs_off_bat === 4) inn.batters[batter].fours += 1;
    if (ball.runs_off_bat === 6) inn.batters[batter].sixes += 1;
    if (ball.is_wicket) inn.batters[batter].out = true;

    const bowler = ball.bowler || 'Bowler';
    if (!inn.bowlers[bowler]) {
      inn.bowlers[bowler] = { name: bowler, runs: 0, legalBalls: 0, wickets: 0 };
    }
    if (ball.extra_type !== 'bye' && ball.extra_type !== 'legbye') {
      inn.bowlers[bowler].runs += totalRuns;
    }
    if (ball.is_legal) inn.bowlers[bowler].legalBalls += 1;
    if (ball.is_wicket) inn.bowlers[bowler].wickets += 1;
  }

  for (const num of [1, 2] as const) {
    const inn = inningsStats[num];
    inn.overs = formatOvers(inn.legalBalls);
    inn.runRate = computeRunRate(inn.runs, inn.legalBalls);
    inn.completedOvers = Math.floor(inn.legalBalls / 6);
    inn.ballsInCurrentOver = inn.legalBalls % 6;
    inn.isComplete = inn.legalBalls >= oversLimit * 6 || inn.wickets >= maxWickets;
    inn.overSummaries = Object.values(inn.oversMap).sort((a, b) => a.over - b.over);
    delete (inn as any).oversMap;
  }

  const target = inningsStats[1].isComplete ? inningsStats[1].runs + 1 : null;
  let currentInnings: 1 | 2 = 1;
  let matchStatus = match.status || 'live';
  let resultText: string | null = null;

  if (inningsStats[1].isComplete) {
    currentInnings = 2;
    if (target !== null && inningsStats[2].runs >= target) {
      matchStatus = 'completed';
      const wktsLeft = maxWickets - inningsStats[2].wickets;
      resultText = `${match.team_b} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (inningsStats[2].isComplete) {
      matchStatus = 'completed';
      if (inningsStats[2].runs === inningsStats[1].runs) {
        resultText = 'Match tied';
      } else {
        const margin = inningsStats[1].runs - inningsStats[2].runs;
        resultText = `${match.team_a} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const activeInn = inningsStats[currentInnings];
  const currentOver = activeInn.isComplete
    ? activeInn.completedOvers
    : Math.min(oversLimit, Math.floor(activeInn.legalBalls / 6) + 1);

  const ballsRemaining = Math.max(0, oversLimit * 6 - inningsStats[2].legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - inningsStats[2].runs) : null;
  const requiredRunRate =
    currentInnings === 2 && target !== null && runsNeeded !== null && runsNeeded > 0 && ballsRemaining > 0
      ? computeRunRate(runsNeeded, ballsRemaining)
      : null;

  const nextPredictableOver =
    activeInn.legalBalls % 6 === 0 && activeInn.ballsInCurrentOver === 0
      ? activeInn.completedOvers + 1
      : activeInn.completedOvers + 2;

  return {
    id: match.id,
    title: match.title,
    shortTitle: match.short_title,
    format: match.format,
    venue: match.venue,
    teamA: match.team_a,
    teamB: match.team_b,
    oversLimit,
    maxWickets,
    status: matchStatus,
    currentInnings,
    currentOver,
    nextPredictableOver: nextPredictableOver <= oversLimit ? nextPredictableOver : null,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    resultText,
    lastSeq,
    innings: {
      1: inningsStats[1],
      2: inningsStats[2],
    },
    score: {
      innings: currentInnings,
      battingTeam: activeInn.battingTeam,
      bowlingTeam: activeInn.bowlingTeam,
      runs: activeInn.runs,
      wickets: activeInn.wickets,
      overs: activeInn.overs,
      legalBalls: activeInn.legalBalls,
      runRate: activeInn.runRate,
    },
  };
}

/**
 * Determine whether an over has already started (used for prediction locking).
 */
export function hasOverStarted(balls: BallRecord[], innings: number, overNum: number): boolean {
  return balls.some((b) => Number(b.innings) === Number(innings) && Number(b.over_num) >= Number(overNum));
}
