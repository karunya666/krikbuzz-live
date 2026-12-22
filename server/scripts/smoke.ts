import assert from 'node:assert/strict';
import WebSocket from 'ws';
import type { WsEvent } from '../src/types.js';

const BASE_URL = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
const WS_URL = BASE_URL.replace(/^http/, 'ws');

async function req(path: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const body: any = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  console.log(`Running Krikbuzz Live local smoke check against ${BASE_URL}...`);

  // 1. Health
  const health = await req('/api/health');
  assert.equal(health.status, 200, `Expected 200 from /api/health, got ${health.status}`);
  assert.equal(health.body.status, 'ok');
  console.log(`  [PASS] GET /api/health -> ok (pubsub: ${health.body.pubsub})`);

  // 2. Demo match exists
  const matches = await req('/api/matches');
  assert.equal(matches.status, 200);
  const demo = (matches.body.matches || []).find((m: any) => m.id === 'demo');
  assert.ok(demo, 'demo match missing');
  console.log(`  [PASS] GET /api/matches -> demo (${demo.score.battingTeam} ${demo.score.runs}/${demo.score.wickets}, ${demo.score.overs} ov)`);

  // 3. Auth & roles: unauth simulate -> 401, fan signup & simulate -> 403, admin login & simulate -> 201
  const unauthSim = await req('/api/matches/demo/simulate', { method: 'POST' });
  assert.equal(unauthSim.status, 401, `Expected 401 unauth simulate, got ${unauthSim.status}`);

  const fanEmail = `smoke-fan-${Date.now()}@example.com`;
  const fanSignup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: fanEmail, password: 'password123', name: 'Smoke Fan', role: 'admin' }),
  });
  assert.equal(fanSignup.status, 201);
  assert.equal(fanSignup.body.user.role, 'fan');
  const fanToken: string = fanSignup.body.token;

  const fanSim = await req('/api/matches/demo/simulate', { method: 'POST' }, fanToken);
  assert.equal(fanSim.status, 403, `Expected 403 fan simulate, got ${fanSim.status}`);

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.user.role, 'admin');
  const adminToken: string = adminLogin.body.token;

  const simBall = await req('/api/matches/demo/simulate', { method: 'POST', body: JSON.stringify({ outcome: '4' }) }, adminToken);
  assert.equal(simBall.status, 201);
  console.log(`  [PASS] Auth & roles -> 401 unauth, 403 fan, 201 admin simulate (seq #${simBall.body.ball?.seq ?? 'reset'})`);

  // 4. Demo balls since=<seq>
  const allBalls = await req('/api/matches/demo/balls?since=0');
  assert.equal(allBalls.status, 200);
  const ballSeqs: number[] = (allBalls.body.balls || []).map((b: any) => b.seq);
  assert.ok(ballSeqs.length >= 1, 'Expected at least 1 ball in demo match');
  for (let i = 1; i < ballSeqs.length; i += 1) {
    assert.ok(ballSeqs[i] > ballSeqs[i - 1], 'Balls must be strictly ascending by seq');
  }
  const sinceSeq = Math.max(0, ballSeqs[ballSeqs.length - 1] - Math.min(3, ballSeqs.length));
  const expectedReplay = ballSeqs.filter((s) => s > sinceSeq);
  console.log(`  [PASS] GET /api/matches/demo/balls?since=0 -> ${ballSeqs.length} balls (ascending)`);

  // 5. WebSocket /ws?matchId=demo&since=<seq> replay
  const replayed: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${sinceSeq}`);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`WS replay timeout (got ${replayed.length}/${expectedReplay.length})`));
    }, 5000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as WsEvent;
      if (msg.type === 'ball') {
        replayed.push(msg.seq);
        if (replayed.length >= expectedReplay.length) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  assert.deepEqual(replayed.slice(0, expectedReplay.length), expectedReplay);
  console.log(`  [PASS] WS /ws?matchId=demo&since=${sinceSeq} -> replayed [${replayed.slice(0, expectedReplay.length).join(', ')}] in order`);

  // 6. Chat moderation (422) & rate limit (429)
  // Check moderation on a dedicated smoke fan account (rate limit runs before moderation on server to protect AI calls)
  const modFanSignup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: `smoke-mod-${Date.now()}@example.com`, password: 'password123', name: 'Smoke Mod' }),
  });
  assert.equal(modFanSignup.status, 201);
  const modRes = await req(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'You are an idiot!' }) },
    modFanSignup.body.token
  );
  assert.equal(modRes.status, 422, `Expected 422 moderation block, got ${modRes.status}`);

  for (let i = 1; i <= 5; i += 1) {
    const ok = await req(
      '/api/matches/demo/chat',
      { method: 'POST', body: JSON.stringify({ text: `Smoke check cheer #${i}` }) },
      fanToken
    );
    assert.equal(ok.status, 201, `Expected 201 for chat #${i}, got ${ok.status}`);
  }
  const rlRes = await req(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'Too fast message #6' }) },
    fanToken
  );
  assert.equal(rlRes.status, 429, `Expected 429 rate limit, got ${rlRes.status}`);
  console.log('  [PASS] POST /api/matches/demo/chat -> 422 moderation & 429 rate limit');

  console.log('\nAll smoke checks passed!');
}

main().catch((err) => {
  console.error('\n[FAIL] Smoke check failed:', err?.message || err);
  process.exit(1);
});
