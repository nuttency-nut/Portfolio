import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import debt from '../../apps/debt/api/debt.js';
import { emptyState } from '../../apps/debt/model.js';

const names = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'DEBT_OWNER_EMAIL', 'VERCEL'];
const originalEnv = Object.fromEntries(names.map(name => [name, process.env[name]]));
const originalFetch = globalThis.fetch;
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.test' };
const session = { access_token: 'access-ok', refresh_token: 'refresh-ok', expires_in: 3600, user };
let record = null, calls = [], unavailable = false;
globalThis.fetch = async (input, options) => {
  const url = new URL(input); calls.push({ url, options });
  assert.equal(url.origin, 'https://example.supabase.co');
  assert.equal(options.headers.apikey, 'sb_publishable_test');
  if (unavailable) throw Error('PRIVATE UPSTREAM TOKEN');
  const body = options.body && JSON.parse(options.body);
  if (url.pathname === '/auth/v1/token') {
    if (url.searchParams.get('grant_type') === 'refresh_token') return body.refresh_token === 'refresh-ok' ? Response.json(session) : Response.json({}, { status: 400 });
    return body.password === 'test-password' ? Response.json(session) : Response.json({ msg: 'PRIVATE' }, { status: 400 });
  }
  if (url.pathname === '/auth/v1/user') {
    if (options.headers.Authorization === 'Bearer other-user') return Response.json({ ...user, email: 'other@example.test' });
    return options.headers.Authorization === 'Bearer access-ok' ? Response.json(user) : Response.json({}, { status: 401 });
  }
  if (url.pathname === '/auth/v1/logout') {
    assert.equal(url.searchParams.get('scope'), 'local'); return new Response(null, { status: 204 });
  }
  assert.equal(url.pathname, '/rest/v1/debt_plans');
  assert.equal(options.headers.Authorization, 'Bearer access-ok');
  if (options.method === 'GET') {
    assert.equal(url.searchParams.get('user_id'), 'eq.' + user.id);
    return Response.json(record ? [record] : []);
  }
  if (options.method === 'POST') {
    if (record) return Response.json({}, { status: 409 });
    assert.equal(body.user_id, user.id);
    record = { data: body.data, revision: 1 };
  } else {
    assert.equal(options.method, 'PATCH');
    assert.equal(url.searchParams.get('user_id'), 'eq.' + user.id);
    if (!record || url.searchParams.get('revision') !== 'eq.' + record.revision) return Response.json([]);
    record = { data: body.data, revision: record.revision + 1 };
  }
  return Response.json([{ revision: record.revision }]);
};
const server = createServer(debt);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const host = '127.0.0.1:' + server.address().port;
const cookie = 'td_access=access-ok; td_refresh=refresh-ok';
function send(action, { method = 'GET', body, headers = {} } = {}) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: server.address().port, path: '/api/debt?action=' + action, method, headers: { Host: host, Origin: 'http://' + host, 'Content-Type': 'application/json', ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(text) } : {}), ...headers } }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => { const raw = Buffer.concat(chunks).toString(); resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(raw), raw }); });
    });
    req.on('error', reject); req.end(text);
  });
}
try {
  names.forEach(name => delete process.env[name]);
  assert.deepEqual((await send('session')).body, { mode: 'local' });
  assert.equal((await send('session', { headers: { Host: 'td.anhduy.info' } })).status, 503, 'Public hosts fail closed even without the VERCEL system variable');
  process.env.VERCEL = '1';
  assert.equal((await send('session')).status, 503, 'Production never silently falls back to local mode');
  Object.assign(process.env, { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', DEBT_OWNER_EMAIL: user.email });
  assert.deepEqual((await send('session')).body, { mode: 'cloud', user: null });
  assert.equal((await send('state')).status, 401);
  assert.equal((await send('login', { method: 'POST', body: { email: user.email, password: 'wrong' } })).status, 401);
  const before = calls.length;
  assert.equal((await send('login', { method: 'POST', body: { email: 'other@example.test', password: 'test-password' } })).status, 401);
  assert.equal(calls.length, before, 'Disallowed email never reaches provider');
  const login = await send('login', { method: 'POST', body: { email: user.email, password: 'test-password' } });
  assert.equal(login.status, 200);
  assert.ok(!login.raw.includes('access-ok') && !login.raw.includes('refresh-ok'));
  assert.ok(login.headers['set-cookie'].every(value => value.includes('HttpOnly') && value.includes('SameSite=Strict') && value.includes('Secure') && value.includes('Path=/api/debt')));
  assert.match(login.headers['cache-control'], /no-store/);
  const refreshed = await send('session', { headers: { Cookie: 'td_access=expired; td_refresh=refresh-ok' } });
  assert.equal(refreshed.body.user.email, user.email);
  assert.ok(refreshed.headers['set-cookie'].length === 2);
  assert.equal((await send('session', { headers: { Cookie: 'td_refresh=bad' } })).body.user, null);
  assert.equal((await send('state', { headers: { Cookie: 'td_access=other-user' } })).status, 403);
  const fixture = emptyState(); fixture.cards[0].balance = 10000000;
  const change = (data, revision, headers = {}) => send('state', { method: 'PUT', body: { data, revision }, headers: { Cookie: cookie, ...headers } });
  assert.equal((await change(fixture, 0, { Origin: 'https://other.test' })).status, 403);
  assert.equal((await change(fixture, 0, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await change({ invalid: true }, 0)).status, 400);
  assert.equal((await change(fixture, -1)).status, 400);
  assert.equal((await change({ ...fixture, openingAdditions: [{ month: fixture.settings.startMonth, cardId: fixture.cards[0].id, amount: 1 }] }, 0)).status, 400, 'API rejects first-period additions');
  fixture.openingAdditions = [{ month: '2027-02', cardId: fixture.cards[0].id, amount: 1000000 }];
  assert.equal((await send('state', { method: 'PUT', body: '{', headers: { Cookie: cookie } })).status, 400);
  assert.equal((await send('state', { method: 'PUT', body: 'x'.repeat(3_000_001), headers: { Cookie: cookie } })).status, 413);
  assert.equal((await change(fixture, 0)).body.revision, 1);
  assert.equal((await change(fixture, 0)).status, 409, 'Two first-time writers cannot overwrite each other');
  const loaded = await send('state', { headers: { Cookie: cookie } });
  assert.equal(loaded.body.data.cards[0].balance, 10000000);
  assert.deepEqual(loaded.body.data.openingAdditions, fixture.openingAdditions, 'Additional spending survives the database round trip');
  assert.equal(loaded.body.revision, 1);
  fixture.settings.monthlyBudget = 9000000;
  assert.equal((await change(fixture, 1)).body.revision, 2);
  assert.equal((await change(emptyState(), 1)).status, 409, 'Stale device cannot overwrite a newer save');
  assert.equal(record.data.settings.monthlyBudget, 9000000);
  assert.equal((await change(null, 2)).body.revision, 3);
  assert.equal((await send('state', { headers: { Cookie: cookie } })).body.data, null);
  assert.equal((await change(fixture, 1)).status, 409, 'Reset retains a revision tombstone to avoid stale writes');
  unavailable = true;
  const failed = await send('state', { headers: { Cookie: cookie } });
  assert.equal(failed.status, 502); assert.ok(!failed.raw.includes('PRIVATE'));
  unavailable = false;
  const logout = await send('logout', { method: 'POST', body: {}, headers: { Cookie: cookie } });
  assert.equal(logout.status, 200);
  assert.ok(logout.headers['set-cookie'].every(value => value.includes('Max-Age=0')));
  assert.equal((await send('state', { method: 'DELETE' })).status, 405);
  console.log('PASS: login/owner restriction, HttpOnly cookies, refresh/logout, CSRF, validation, private errors, version conflicts and reset tombstone.');
} finally {
  globalThis.fetch = originalFetch;
  for (const name of names) if (originalEnv[name] === undefined) delete process.env[name]; else process.env[name] = originalEnv[name];
  await new Promise(resolve => server.close(resolve));
}
