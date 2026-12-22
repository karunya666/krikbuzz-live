import { computeMatchState, scorePrediction } from './cricket.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';
import type { AppConfig, BallRecord } from './types.js';
import type { KrikbuzzDB } from './db.js';
import type { PubSubAdapter } from './pubsub.js';

const TEAM_PLAYERS: Record<string, { batters: string[]; bowlers: string[] }> = {
  MS: {
    batters: ['R. Sharma', 'I. Kishan', 'S. Yadav', 'T. Varma', 'H. Pandya', 'T. David'],
    bowlers: ['J. Bumrah', 'T. Boult', 'P. Chawla', 'A. Madhwal'],
  },
  BR: {
    batters: ['V. Kohli', 'F. du Plessis', 'R. Patidar', 'G. Maxwell', 'D. Karthik', 'M. Lomror'],
    bowlers: ['M. Siraj', 'J. Hazlewood', 'Y. Dayal', 'W. Hasaranga'],
  },
  IND: {
    batters: ['R. Sharma', 'S. Gill', 'V. Kohli', 'S. Iyer', 'KL Rahul', 'H. Pandya'],
    bowlers: ['J. Bumrah', 'M. Shami', 'K. Yadav', 'R. Jadeja'],
  },
  AUS: {
    batters: ['T. Head', 'M. Marsh', 'S. Smith', 'M. Labuschagne', 'G. Maxwell', 'A. Carey'],
    bowlers: ['P. Cummins', 'M. Starc', 'J. Hazlewood', 'A. Zampa'],
  },
  ENG: {
    batters: ['P. Salt', 'J. Buttler', 'W. Jacks', 'H. Brook', 'L. Livingstone', 'M. Ali'],
    bowlers: ['J. Archer', 'M. Wood', 'A. Rashid', 'S. Curran'],
  },
  SA: {
    batters: ['Q. de Kock', 'R. Hendricks', 'A. Markram', 'H. Klaasen', 'D. Miller', 'T. Stubbs'],
    bowlers: ['K. Rabada', 'A. Nortje', 'M. Jansen', 'K. Maharaj'],
  },
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'caught behind'];

interface BallOutcome {
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType?: string;
}

function pickRandomOutcome(): BallOutcome {
  const r = Math.random();
  if (r < 0.24) return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.56) return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.70) return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.82) return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.90) return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.94) return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false };
  if (r < 0.96) return { runsOffBat: 1, extras: 1, extraType: 'noball', isLegal: false, isWicket: false };
  return {
    runsOffBat: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    isWicket: true,
    wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
  };
}

function parseForcedOutcome(outcome?: string | null): BallOutcome | null {
  if (!outcome) return null;
  const key = String(outcome).toUpperCase().trim();
  switch (key) {
    case '0':
    case 'DOT':
      return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case '1':
      return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case '2':
      return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case '3':
      return { runsOffBat: 3, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case '4':
    case 'FOUR':
      return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case '6':
    case 'SIX':
      return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, isWicket: false };
    case 'W':
    case 'WICKET':
      return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: true, wicketType: 'caught' };
    case 'WD':
    case 'WIDE':
      return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false };
    case 'NB':
    case 'NOBALL':
      return { runsOffBat: 1, extras: 1, extraType: 'noball', isLegal: false, isWicket: false };
    default:
      return null;
  }
}

export interface SimulateOptions {
  outcome?: string | null;
  autoLoop?: boolean;
  awaitAI?: boolean;
}

export function createMatchEngine({
  db,
  pubsub,
  config,
}: {
  db: KrikbuzzDB;
  pubsub: PubSubAdapter;
  config: AppConfig;
}) {
  let demoTimer: NodeJS.Timeout | null = null;
  let resetCooldownTicks = 0;

  async function scoreCompletedOver(
    matchId: string,
    innings: number,
    overNum: number,
    allBalls: BallRecord[]
  ): Promise<boolean> {
    const overBalls = allBalls.filter((b) => b.innings === innings && b.over === overNum);
    const legalCount = overBalls.filter((b) => b.isLegal).length;
    if (legalCount < 6) return false;

    const unscored = db.getUnscoredPredictionsForOver(matchId, innings, overNum);
    if (unscored.length === 0) return false;

    const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    for (const pred of unscored) {
      const { points, actualBucket } = scorePrediction(pred.bucket, actualRuns);
      db.markPredictionScored(pred.id, { points, actualRuns, actualBucket });
    }

    const leaderboard = db.getLeaderboard(matchId);
    await pubsub.publish(`match:${matchId}`, {
      type: 'leaderboard',
      matchId,
      innings,
      over: overNum,
      actualRuns,
      leaderboard,
    });
    return true;
  }

  async function generateNextBall(matchId: string, options: SimulateOptions = {}) {
    const match = db.getMatch(matchId);
    if (!match) {
      throw new Error(`Match not found: ${matchId}`);
    }

    const existingBalls = db.getAllBalls(matchId);
    const prevState = computeMatchState(match, existingBalls);

    if (prevState.status === 'completed') {
      if (options.autoLoop) {
        resetCooldownTicks += 1;
        if (resetCooldownTicks < 2) {
          return { skipped: true, reason: 'cooldown', state: prevState };
        }
        resetCooldownTicks = 0;
        db.resetMatchData(matchId);
        const freshState = computeMatchState(match, []);
        await pubsub.publish(`match:${matchId}`, {
          type: 'match_reset',
          matchId,
          state: freshState,
        });
        return { reset: true, state: freshState };
      }
      db.resetMatchData(matchId);
    }

    const ballsBefore = db.getAllBalls(matchId);
    const stateBefore = computeMatchState(match, ballsBefore);

    const innings = stateBefore.currentInnings as 1 | 2;
    const activeInn = stateBefore.innings[innings];
    const overNum = Math.min(match.overs_limit, Math.floor(activeInn.legalBalls / 6) + 1);
    const outcome = parseForcedOutcome(options.outcome) || pickRandomOutcome();
    const ballInOver = (activeInn.legalBalls % 6) + (outcome.isLegal ? 1 : 0);

    const battingRoster = TEAM_PLAYERS[activeInn.battingTeam]?.batters || ['Batter A', 'Batter B'];
    const bowlingRoster = TEAM_PLAYERS[activeInn.bowlingTeam]?.bowlers || ['Bowler A', 'Bowler B'];
    const batter = battingRoster[activeInn.wickets % battingRoster.length];
    const bowler = bowlingRoster[(overNum - 1) % bowlingRoster.length];

    const savedBall = db.insertBall({
      match_id: matchId,
      innings,
      over_num: overNum,
      ball_in_over: ballInOver,
      is_legal: outcome.isLegal,
      runs_off_bat: outcome.runsOffBat,
      extras: outcome.extras,
      extra_type: outcome.extraType,
      is_wicket: outcome.isWicket,
      wicket_type: outcome.wicketType || null,
      batter,
      bowler,
      commentary: null,
      commentary_source: 'pending',
    });

    const ballsAfter = [...ballsBefore, savedBall];
    const stateAfter = computeMatchState(match, ballsAfter);

    await pubsub.publish(`match:${matchId}`, {
      ...savedBall,
      type: 'ball',
      score: stateAfter.score,
      status: stateAfter.status,
      target: stateAfter.target,
      runsNeeded: stateAfter.runsNeeded,
      ballsRemaining: stateAfter.ballsRemaining,
      requiredRunRate: stateAfter.requiredRunRate,
      resultText: stateAfter.resultText,
      currentInnings: stateAfter.currentInnings,
      currentOver: stateAfter.currentOver,
      nextPredictableOver: stateAfter.nextPredictableOver,
    });

    if (outcome.isLegal && ballInOver === 6) {
      await scoreCompletedOver(matchId, innings, overNum, ballsAfter);
    }

    const patchPromise = generateBallCommentary(config, savedBall)
      .then(async ({ commentary, source }) => {
        const updated = db.updateBallCommentary(matchId, savedBall.seq, commentary, source);
        if (updated) {
          await pubsub.publish(`match:${matchId}`, {
            type: 'commentary_patch',
            matchId,
            seq: updated.seq,
            commentary: updated.commentary || commentary,
            commentarySource: updated.commentarySource,
          });
        }
      })
      .catch(() => {});

    if (options.awaitAI) {
      await patchPromise;
    }

    const prevInnDone = stateBefore.innings[innings].isComplete;
    const nowInnDone = stateAfter.innings[innings].isComplete;
    if (!prevInnDone && nowInnDone) {
      const summaryPromise = generateInningsSummary(config, match, stateAfter.innings[innings])
        .then(async ({ summary, highlights, source }) => {
          const savedSummary = db.saveInningsSummary({
            matchId,
            innings,
            summary,
            highlights,
            source,
          });
          await pubsub.publish(`match:${matchId}`, {
            type: 'innings_summary',
            matchId,
            summary: savedSummary,
          });
        })
        .catch(() => {});
      if (options.awaitAI) {
        await summaryPromise;
      }
    }

    return { ball: savedBall, state: stateAfter };
  }

  function startDemoSimulator() {
    if (!config.simulatorEnabled || demoTimer) return;
    const intervalMs = Math.max(500, config.simulatorIntervalMs || 2500);
    demoTimer = setInterval(() => {
      generateNextBall('demo', { autoLoop: true }).catch((err: any) => {
        console.error('[simulator] tick failed:', err?.message);
      });
    }, intervalMs);
  }

  function stopDemoSimulator() {
    if (demoTimer) {
      clearInterval(demoTimer);
      demoTimer = null;
    }
  }

  return {
    generateNextBall,
    startDemoSimulator,
    stopDemoSimulator,
    scoreCompletedOver,
  };
}

export type MatchEngine = ReturnType<typeof createMatchEngine>;
