import type { AppConfig, AskResponse, BallRecord, InningsState, MatchRow, MatchState } from './types.js';

const TOXIC_PATTERNS = [
  /\bidiot\b/i,
  /\bstupid\b/i,
  /\bmoron\b/i,
  /\btrash\b/i,
  /\bfuck\w*\b/i,
  /\bshit\w*\b/i,
  /\basshole\b/i,
  /\bbastard\b/i,
  /\bbitch\b/i,
  /\bkill\s+yourself\b/i,
  /\bkys\b/i,
  /\bhate\s+you\b/i,
  /\bdumb\b/i,
  /\bloser\b/i,
  /\bscam\w*\b/i,
];

function resolveProvider(config: AppConfig): 'groq' | 'gemini' | 'fallback' {
  if (config.aiProvider === 'groq' && config.groqApiKey) return 'groq';
  if (config.aiProvider === 'gemini' && config.geminiApiKey) return 'gemini';
  if (config.aiProvider === 'auto') {
    if (config.groqApiKey) return 'groq';
    if (config.geminiApiKey) return 'gemini';
  }
  return 'fallback';
}

async function callLLM(
  config: AppConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 160
): Promise<{ text: string; provider: 'groq' | 'gemini' } | null> {
  const provider = resolveProvider(config);
  if (provider === 'fallback') return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    if (provider === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        body: JSON.stringify({
          model: config.groqModel,
          temperature: 0.2,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      return text ? { text, provider: 'groq' } : null;
    }

    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text ? { text, provider: 'gemini' } : null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
  return null;
}

function deterministicCommentary(ball: BallRecord): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  const bowler = ball.bowler;
  const batter = ball.batter;

  if (ball.isWicket) {
    const type = ball.wicketType || 'caught';
    return `${overLabel} WICKET! ${bowler} dismisses ${batter} (${type}) — big breakthrough!`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} Wide from ${bowler} to ${batter}, ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel} No-ball by ${bowler}! ${batter} collects ${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'} on the delivery.`;
  }
  if (ball.runsOffBat === 6) {
    return `${overLabel} SIX! ${batter} launches ${bowler} cleanly over the boundary rope.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel} FOUR! Crisp stroke by ${batter} off ${bowler} races to the fence.`;
  }
  if (ball.runsOffBat === 0) {
    return `${overLabel} Dot ball — tidy delivery from ${bowler}, defended by ${batter}.`;
  }
  return `${overLabel} ${batter} nudges ${bowler} for ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'}.`;
}

export async function generateBallCommentary(
  config: AppConfig,
  ball: BallRecord
): Promise<{ commentary: string; source: string }> {
  const systemPrompt =
    'You are a crisp cricket commentator. Write EXACTLY one short sentence of ball-by-ball commentary using ONLY the provided ball data. Do not invent players, venues, speeds, or match scores.';
  const userPrompt = JSON.stringify({
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
  });

  const llm = await callLLM(config, systemPrompt, userPrompt, 80);
  if (llm?.text) {
    return {
      commentary: llm.text.replace(/\s+/g, ' ').trim(),
      source: llm.provider,
    };
  }
  return {
    commentary: deterministicCommentary(ball),
    source: 'deterministic',
  };
}

export async function moderateChatMessage(
  config: AppConfig,
  text: string
): Promise<{ allowed: boolean; reason: string | null; source: string }> {
  const normalized = String(text || '').trim();
  for (const pattern of TOXIC_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message blocked by moderation policy for abusive or disrespectful language.',
        source: 'rules',
      };
    }
  }

  const provider = resolveProvider(config);
  if (provider !== 'fallback') {
    const llm = await callLLM(
      config,
      'You are a chat moderator for a sports app. Reply ONLY with ALLOW or BLOCK:<short reason>. Block hate speech, slurs, harassment, threats, or severe profanity.',
      normalized,
      40
    );
    if (llm?.text && llm.text.toUpperCase().startsWith('BLOCK')) {
      const reason = llm.text.split(':').slice(1).join(':').trim() || 'Message violated community guidelines.';
      return { allowed: false, reason, source: llm.provider };
    }
  }

  return { allowed: true, reason: null, source: provider === 'fallback' ? 'rules' : provider };
}

export async function answerMatchQuestion(
  config: AppConfig,
  question: string,
  state: MatchState,
  balls: BallRecord[]
): Promise<AskResponse> {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return {
      answer: 'Please enter a question about the live match score, overs, run rate, wickets, boundaries, or players.',
      source: 'deterministic',
    };
  }

  const unsupportedKeywords = [
    'weather',
    'rain',
    'ticket',
    'price',
    'salary',
    'net worth',
    'world cup 2011',
    'world cup 1983',
    'politics',
    'election',
    'recipe',
    'stock',
    'bitcoin',
    'crypto',
    'who will win',
    'predict the winner',
    'betting',
    'odds',
    'injury',
    'tomorrow',
    'next year',
    'umpires',
    'umpire',
    'pitch report',
  ];
  if (unsupportedKeywords.some((kw) => q.includes(kw))) {
    return {
      answer:
        "I can only answer questions strictly from this match's stored ball-by-ball data (score, wickets, overs, run rate, boundaries, batters, bowlers, and target). I cannot answer unsupported or external questions.",
      source: 'guardrail',
    };
  }

  const activeInn = state.innings[state.currentInnings as 1 | 2];
  const inn1 = state.innings[1];
  const inn2 = state.innings[2];

  const groundedFacts = {
    match: state.title,
    venue: state.venue,
    status: state.status,
    currentInnings: state.currentInnings,
    score: state.score,
    target: state.target,
    runsNeeded: state.runsNeeded,
    ballsRemaining: state.ballsRemaining,
    requiredRunRate: state.requiredRunRate,
    resultText: state.resultText,
    innings1: {
      team: inn1.battingTeam,
      runs: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      runRate: inn1.runRate,
      fours: inn1.fours,
      sixes: inn1.sixes,
      wides: inn1.wides,
      noBalls: inn1.noBalls,
      overSummaries: inn1.overSummaries,
    },
    innings2: {
      team: inn2.battingTeam,
      runs: inn2.runs,
      wickets: inn2.wickets,
      overs: inn2.overs,
      runRate: inn2.runRate,
      fours: inn2.fours,
      sixes: inn2.sixes,
      wides: inn2.wides,
      noBalls: inn2.noBalls,
      overSummaries: inn2.overSummaries,
    },
    topBatters: Object.values(activeInn.batters)
      .sort((a, b) => b.runs - a.runs)
      .slice(0, 5),
    topBowlers: Object.values(activeInn.bowlers)
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
      .slice(0, 5),
    totalBallsRecorded: balls.length,
  };

  const provider = resolveProvider(config);
  if (provider !== 'fallback') {
    const llm = await callLLM(
      config,
      'You are Krikbuzz Match Assistant. Answer ONLY using the JSON match data provided. NEVER invent numbers or facts. If the question cannot be answered directly from the JSON, reply: "I cannot answer that from the stored match data." Keep the answer concise (1-2 sentences).',
      `Match Data:\n${JSON.stringify(groundedFacts)}\n\nQuestion: ${question}`,
      140
    );
    if (llm?.text) {
      return { answer: llm.text, source: llm.provider };
    }
  }

  if (balls.length === 0) {
    return {
      answer: `${state.title} has no balls recorded yet. Current score is 0/0 after 0.0 overs.`,
      source: 'deterministic',
    };
  }

  // Check top scorer / batter intent BEFORE generic "score" substring matching
  // (since "top scorer" and "leading run scorer" contain "score").
  const isTopScorerQuery =
    /\b(top\s*scorer|leading\s*(run\s*)?scorer|highest\s*scorer|most\s*runs|top\s*batter|top\s*batsman|leading\s*batter|who\s+scored\s+(the\s+)?most|batter|batsman)\b/i.test(
      q
    );
  if (isTopScorerQuery) {
    const scopeBalls =
      q.includes('this innings') || q.includes('current innings')
        ? balls.filter((b) => Number(b.innings) === Number(state.currentInnings))
        : balls;
    const totals = new Map<string, { name: string; runs: number; balls: number; fours: number; sixes: number }>();
    for (const ball of scopeBalls) {
      const name = ball.batter || 'Batter';
      const entry = totals.get(name) || { name, runs: 0, balls: 0, fours: 0, sixes: 0 };
      entry.runs += Number(ball.runsOffBat ?? ball.runs_off_bat ?? 0);
      const extraType = ball.extraType ?? ball.extra_type;
      if (extraType !== 'wide') entry.balls += 1;
      const offBat = Number(ball.runsOffBat ?? ball.runs_off_bat ?? 0);
      if (offBat === 4 && !ball.isWicket && !ball.is_wicket) entry.fours += 1;
      if (offBat === 6 && !ball.isWicket && !ball.is_wicket) entry.sixes += 1;
      totals.set(name, entry);
    }
    const ranked = Array.from(totals.values()).sort(
      (a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name)
    );
    const top = ranked[0];
    if (!top) {
      return { answer: 'No batter statistics are recorded yet.', source: 'deterministic' };
    }
    const scopeLabel =
      q.includes('this innings') || q.includes('current innings')
        ? `in innings ${state.currentInnings}`
        : 'in this match';
    const tied = ranked.filter((b) => b.runs === top.runs);
    if (tied.length > 1) {
      const names = tied.map((b) => `${b.name} (${b.runs} off ${b.balls})`).join(' and ');
      return {
        answer: `Joint top scorers ${scopeLabel}: ${names}.`,
        source: 'deterministic',
      };
    }
    return {
      answer: `Top scorer ${scopeLabel} is ${top.name} with ${top.runs} run${top.runs === 1 ? '' : 's'} off ${top.balls} ball${top.balls === 1 ? '' : 's'} (${top.fours}×4, ${top.sixes}×6).`,
      source: 'deterministic',
    };
  }

  if (q.includes('score') || q.includes('total') || q.includes('summary') || q.includes('status')) {
    const base = `${state.score.battingTeam} are ${state.score.runs}/${state.score.wickets} in ${state.score.overs} overs (RR ${state.score.runRate}).`;
    if (state.resultText) return { answer: `${base} Result: ${state.resultText}.`, source: 'deterministic' };
    if (state.target !== null && state.currentInnings === 2) {
      return {
        answer: `${base} Target is ${state.target}; they need ${state.runsNeeded} more run${state.runsNeeded === 1 ? '' : 's'} from ${state.ballsRemaining} ball${state.ballsRemaining === 1 ? '' : 's'} (RRR ${state.requiredRunRate ?? 0}).`,
        source: 'deterministic',
      };
    }
    return { answer: base, source: 'deterministic' };
  }

  if (q.includes('run rate') || q.includes('crr') || q.includes('rrr') || q.includes('required')) {
    if (state.currentInnings === 2 && state.target !== null) {
      return {
        answer: `Current run rate is ${state.score.runRate}. Required run rate is ${state.requiredRunRate ?? 0} to chase ${state.target} (${state.runsNeeded} needed from ${state.ballsRemaining} balls).`,
        source: 'deterministic',
      };
    }
    return {
      answer: `Current run rate for ${state.score.battingTeam} is ${state.score.runRate} (${state.score.runs} runs in ${state.score.overs} overs).`,
      source: 'deterministic',
    };
  }

  if (q.includes('wicket')) {
    return {
      answer: `${state.score.battingTeam} have lost ${state.score.wickets} wicket${state.score.wickets === 1 ? '' : 's'} in innings ${state.currentInnings} (${state.score.overs} overs). Total wickets in match: ${inn1.wickets + inn2.wickets}.`,
      source: 'deterministic',
    };
  }

  if (q.includes('six') || q.includes('four') || q.includes('boundar')) {
    return {
      answer: `Innings ${state.currentInnings} (${state.score.battingTeam}) has ${activeInn.fours} four${activeInn.fours === 1 ? '' : 's'} and ${activeInn.sixes} six${activeInn.sixes === 1 ? '' : 'es'}. Match total: ${inn1.fours + inn2.fours} fours and ${inn1.sixes + inn2.sixes} sixes.`,
      source: 'deterministic',
    };
  }

  if (q.includes('extra') || q.includes('wide') || q.includes('no ball') || q.includes('no-ball')) {
    return {
      answer: `Innings ${state.currentInnings} extras: ${activeInn.wides} wide${activeInn.wides === 1 ? '' : 's'} and ${activeInn.noBalls} no-ball${activeInn.noBalls === 1 ? '' : 's'}.`,
      source: 'deterministic',
    };
  }

  if (q.includes('target') || q.includes('need') || q.includes('chase')) {
    if (state.target === null) {
      return {
        answer: `No target is set yet because innings 1 (${inn1.battingTeam} ${inn1.runs}/${inn1.wickets} in ${inn1.overs} overs) is still in progress.`,
        source: 'deterministic',
      };
    }
    if (state.resultText) {
      return { answer: `Target was ${state.target}. ${state.resultText}.`, source: 'deterministic' };
    }
    return {
      answer: `Target is ${state.target}. ${state.score.battingTeam} need ${state.runsNeeded} run${state.runsNeeded === 1 ? '' : 's'} from ${state.ballsRemaining} ball${state.ballsRemaining === 1 ? '' : 's'} (RRR ${state.requiredRunRate ?? 0}).`,
      source: 'deterministic',
    };
  }

  if (q.includes('over')) {
    const overNumMatch = q.match(/over\s*(\d+)/);
    if (overNumMatch) {
      const requestedOver = Number(overNumMatch[1]);
      const ov = activeInn.overSummaries.find((o) => o.over === requestedOver);
      if (!ov) {
        return {
          answer: `Over ${requestedOver} has no recorded deliveries in innings ${state.currentInnings} yet.`,
          source: 'deterministic',
        };
      }
      return {
        answer: `Innings ${state.currentInnings}, over ${requestedOver}: ${ov.runs} run${ov.runs === 1 ? '' : 's'} and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} (${ov.legalBalls} legal ball${ov.legalBalls === 1 ? '' : 's'}).`,
        source: 'deterministic',
      };
    }
    return {
      answer: `${state.score.battingTeam} have bowled/faced ${state.score.overs} overs in innings ${state.currentInnings} (${state.score.runs}/${state.score.wickets}).`,
      source: 'deterministic',
    };
  }

  if (q.includes('bowler') || q.includes('bowling')) {
    const top = Object.values(activeInn.bowlers).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
    if (!top) {
      return { answer: 'No bowler statistics are recorded yet.', source: 'deterministic' };
    }
    const ovStr = `${Math.floor(top.legalBalls / 6)}.${top.legalBalls % 6}`;
    return {
      answer: `Leading bowler in innings ${state.currentInnings} is ${top.name}: ${top.wickets}/${top.runs} in ${ovStr} overs.`,
      source: 'deterministic',
    };
  }

  return {
    answer: `I cannot confirm that from the stored match data alone. Right now, ${state.score.battingTeam} are ${state.score.runs}/${state.score.wickets} in ${state.score.overs} overs (RR ${state.score.runRate}). Try asking about score, run rate, wickets, boundaries, extras, target, or top batter/bowler.`,
    source: 'guardrail',
  };
}

export async function generateInningsSummary(
  config: AppConfig,
  match: MatchRow,
  inningsData: InningsState
): Promise<{ summary: string; highlights: string[]; source: string }> {
  const topBatter = Object.values(inningsData.batters).sort((a, b) => b.runs - a.runs)[0];
  const topBowler = Object.values(inningsData.bowlers).sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0];
  const bestOver = [...inningsData.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const fallbackHighlights = [
    topBatter
      ? `${topBatter.name} led the scoring with ${topBatter.runs} (${topBatter.balls} balls, ${topBatter.fours}×4, ${topBatter.sixes}×6).`
      : `Team posted ${inningsData.runs}/${inningsData.wickets} across ${inningsData.overs} overs.`,
    topBowler
      ? `${topBowler.name} topped the bowling figures with ${topBowler.wickets}/${topBowler.runs}.`
      : `${inningsData.wickets} wicket${inningsData.wickets === 1 ? '' : 's'} fell during the innings.`,
    bestOver
      ? `Most productive over: Over ${bestOver.over} yielded ${bestOver.runs} runs (${bestOver.wickets} wkt).`
      : `Overall run rate finished at ${inningsData.runRate} with ${inningsData.fours} fours and ${inningsData.sixes} sixes.`,
  ];

  const fallbackSummary = `${inningsData.battingTeam} finished innings ${inningsData.innings} at ${inningsData.runs}/${inningsData.wickets} in ${inningsData.overs} overs (RR ${inningsData.runRate}).`;

  const provider = resolveProvider(config);
  if (provider !== 'fallback') {
    const llm = await callLLM(
      config,
      'Return valid JSON only: {"summary":"1 short sentence","highlights":["h1","h2","h3"]}. Use ONLY the provided stats. Never invent numbers.',
      JSON.stringify({ match: match.title, innings: inningsData }),
      200
    );
    if (llm?.text) {
      try {
        const cleaned = llm.text.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed.summary && Array.isArray(parsed.highlights) && parsed.highlights.length === 3) {
          return {
            summary: String(parsed.summary),
            highlights: parsed.highlights.map(String),
            source: llm.provider,
          };
        }
      } catch {
        // fall through
      }
    }
  }

  return {
    summary: fallbackSummary,
    highlights: fallbackHighlights,
    source: 'deterministic',
  };
}
