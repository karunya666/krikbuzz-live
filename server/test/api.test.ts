import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createKrikbuzzServer } from '../src/index.js';
import { scorePrediction } from '../src/cricket.js';
import type { WsEvent } from '../src/types.js';

let instance: Awaited<ReturnType<typeof createKrikbuzzServer>>;
let baseUrl = '';
let wsBaseUrl = '';
let adminToken = '';
let fanToken = '';
let fan2Token = '';

async function jsonRequest(path: string, options: RequestInit = {}, token: string | null = null) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body: any = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

before(async () => {
  instance = await createKrikbuzzServer({
    sqlitePath: ':memory:',
    simulatorEnabled: false,
    demoOversPerInnings: 2,
    groqApiKey: '',
    geminiApiKey: '',
    redisUrl: '',
    jwtSecret: 'test-secret-key',
  });
  const port = await instance.start(0);
  baseUrl = `http://127.0.0.1:${port}`;
  wsBaseUrl = `ws://127.0.0.1:${port}`;
});

after(async () => {
  if (instance) await instance.stop();
});

test('health endpoint returns ok', async () => {
  const { status, body } = await jsonRequest('/api/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
});

test('matches endpoint includes always-live demo match', async () => {
  const { status, body } = await jsonRequest('/api/matches');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.matches));
  const demo = body.matches.find((m: any) => m.id === 'demo');
  assert.ok(demo, 'demo match should exist');
});

test('M1 auth & roles: signup enforces fan, seeded admin works, simulate enforces 401/403', async () => {
  const unauth = await jsonRequest('/api/matches/demo/simulate', { method: 'POST' });
  assert.equal(unauth.status, 401);

  const s1 = await jsonRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: 'alice@example.com',
      password: 'password123',
      name: 'Alice',
      role: 'admin',
    }),
  });
  assert.equal(s1.status, 201);
  assert.equal(s1.body.user.role, 'fan');
  assert.ok(s1.body.token);
  fanToken = s1.body.token;

  const s2 = await jsonRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: 'bob@example.com',
      password: 'password123',
      name: 'Bob',
    }),
  });
  assert.equal(s2.status, 201);
  fan2Token = s2.body.token;

  const fanSim = await jsonRequest('/api/matches/demo/simulate', { method: 'POST' }, fanToken);
  assert.equal(fanSim.status, 403);

  const adminLogin = await jsonRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.user.role, 'admin');
  adminToken = adminLogin.body.token;
});

test('M4 prediction scoring helper awards 10 exact, 3 adjacent, 0 miss', () => {
  assert.deepEqual(scorePrediction('0-5', 4), { points: 10, actualBucket: '0-5' });
  assert.deepEqual(scorePrediction('6-10', 4), { points: 3, actualBucket: '0-5' });
  assert.deepEqual(scorePrediction('11+', 4), { points: 0, actualBucket: '0-5' });
  assert.deepEqual(scorePrediction('6-10', 12), { points: 3, actualBucket: '11+' });
  assert.deepEqual(scorePrediction('11+', 15), { points: 10, actualBucket: '11+' });
});

test('M4 predictions: submit before over, block duplicate, score on over end, lock after over starts', async () => {
  const p1 = await jsonRequest(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }) },
    fanToken
  );
  assert.equal(p1.status, 201);

  const dup = await jsonRequest(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }) },
    fanToken
  );
  assert.equal(dup.status, 409);

  const p2 = await jsonRequest(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }) },
    fan2Token
  );
  assert.equal(p2.status, 201);

  const outcomes = ['WD', '4', '1', '1', '1', '0', '1'];
  for (const outcome of outcomes) {
    const sim = await jsonRequest(
      '/api/matches/demo/simulate',
      { method: 'POST', body: JSON.stringify({ outcome, awaitAI: true }) },
      adminToken
    );
    assert.equal(sim.status, 201);
  }

  const late = await jsonRequest(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }) },
    adminToken
  );
  assert.equal(late.status, 409);

  const lb = await jsonRequest('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.body.leaderboard[0].name, 'Alice');
  assert.equal(lb.body.leaderboard[0].points, 10);
  assert.equal(lb.body.leaderboard[1].name, 'Bob');
  assert.equal(lb.body.leaderboard[1].points, 3);
});

test('M2 & M3: accurate legal overs, GET /balls?since, and WS replay in order with no dupes/gaps', async () => {
  const matchRes = await jsonRequest('/api/matches/demo');
  assert.equal(matchRes.status, 200);
  assert.equal(matchRes.body.match.score.runs, 9);
  assert.equal(matchRes.body.match.score.overs, '1.0');
  assert.equal(matchRes.body.match.score.runRate, 9);

  const sinceRes = await jsonRequest('/api/matches/demo/balls?since=3');
  assert.equal(sinceRes.status, 200);
  assert.deepEqual(
    sinceRes.body.balls.map((b: any) => b.seq),
    [4, 5, 6, 7]
  );

  const received: number[] = [];
  const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=3`);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS timeout')), 4000);
    ws.on('open', () => {
      setTimeout(() => {
        jsonRequest(
          '/api/matches/demo/simulate',
          { method: 'POST', body: JSON.stringify({ outcome: '6' }) },
          adminToken
        ).catch(() => {});
      }, 80);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as WsEvent;
      if (msg.type === 'ball') {
        received.push(msg.seq);
        if (received.length === 5) {
          clearTimeout(timer);
          resolve();
        }
      }
    });
    ws.on('error', reject);
  });

  ws.close();
  assert.deepEqual(received, [4, 5, 6, 7, 8]);
});

test('M6b & G2: grounded /ask answers accurately, refuses unsupported Qs, and innings summary has 3 highlights', async () => {
  const scoreQ = await jsonRequest('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the current score and run rate?' }),
  });
  assert.equal(scoreQ.status, 200);
  assert.match(scoreQ.body.answer, /15\/0/);

  const refusedQ = await jsonRequest('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What will the weather be like tomorrow?' }),
  });
  assert.equal(refusedQ.status, 200);
  assert.match(refusedQ.body.answer, /cannot answer|only answer/i);

  // Top scorer intents must NOT fall into generic scoreline branch
  for (const question of [
    'Who is the top scorer?',
    'Who is the leading run scorer?',
    'Who has the most runs?',
  ]) {
    const res = await jsonRequest('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
    assert.equal(res.status, 200);
    assert.match(res.body.answer, /top scorer|joint top scorers/i);
    assert.match(res.body.answer, /R\. Sharma/);
    assert.match(res.body.answer, /14 runs?/);
  }

  for (let i = 0; i < 5; i += 1) {
    await jsonRequest(
      '/api/matches/demo/simulate',
      { method: 'POST', body: JSON.stringify({ outcome: '1', awaitAI: true }) },
      adminToken
    );
  }
  const detail = await jsonRequest('/api/matches/demo');
  assert.equal(detail.body.match.currentInnings, 2);
  assert.equal(detail.body.summaries.length, 1);
  assert.equal(detail.body.summaries[0].highlights.length, 3);
});

test('M5 fan chat: moderation blocks abuse with 422 and rate limit returns 429', async () => {
  const blocked = await jsonRequest(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'You are such an idiot!' }) },
    fanToken
  );
  assert.equal(blocked.status, 422);

  for (let i = 1; i <= 5; i += 1) {
    const ok = await jsonRequest(
      '/api/matches/demo/chat',
      { method: 'POST', body: JSON.stringify({ text: `Great shot #${i}!` }) },
      fan2Token
    );
    assert.equal(ok.status, 201);
  }
  const limited = await jsonRequest(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'Message 6 too fast' }) },
    fan2Token
  );
  assert.equal(limited.status, 429);
});
