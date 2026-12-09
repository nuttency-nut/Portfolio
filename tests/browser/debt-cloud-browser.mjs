import assert from 'node:assert/strict';
import { chromium, browserExecutable, capture } from '../helpers/browser.mjs';
import { emptyState, normalizeState, actualSchedule, money, KEY } from '../../apps/debt/model.js';

const browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
const origin = process.env.DEBT_URL || 'http://127.0.0.1:4189/';
const fixture = normalizeState(emptyState());
fixture.cards.forEach((card, i) => { card.balance = [40000000, 20000000, 30000000, 10000000][i]; });
fixture.baseline.cards = structuredClone(fixture.cards);
fixture.actualOverrides = [{ month: '2027-01', cardId: 'tpbank', amount: 500000 }];
let remote = { data: null, revision: 0 }, failSave = false;
const logs = [];
async function mock(page, sessionGate = null) {
  let signedIn = false;
  const requests = { session: 0, state: 0 };
  await page.route('**/api/debt?*', async route => {
    const req = route.request(), action = new URL(req.url()).searchParams.get('action');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (action === 'login') {
      if (req.postDataJSON().password !== 'correct-test-password') return json({ message: 'Sai mật khẩu.' }, 401);
      signedIn = true; return json({ mode: 'cloud', user: { email: 'owner@example.test' } });
    }
    if (action === 'session') {
      requests.session++;
      await sessionGate;
      await new Promise(resolve => setTimeout(resolve, 120));
      return json({ mode: 'cloud', user: signedIn ? { email: 'owner@example.test' } : null });
    }
    if (action === 'logout') { signedIn = false; return json({ ok: true }); }
    if (!signedIn) return json({ message: 'Đăng nhập lại.' }, 401);
    if (req.method() === 'GET') {
      requests.state++;
      await new Promise(resolve => setTimeout(resolve, 180));
      return json(remote);
    }
    await new Promise(resolve => setTimeout(resolve, 80));
    if (failSave) return json({ message: 'Chưa lưu được lên Supabase.' }, 502);
    const body = req.postDataJSON();
    if (body.revision !== remote.revision) return json({ message: 'Dữ liệu đã thay đổi trên thiết bị khác. Tải lại trang trước khi lưu.' }, 409);
    remote = { data: body.data, revision: remote.revision + 1 };
    logs.push(structuredClone(remote));
    return json({ revision: remote.revision });
  });
  return requests;
}
async function login(page, password = 'correct-test-password') {
  await page.locator('#login-form [name=email]').fill('owner@example.test');
  await page.locator('#login-form [name=password]').fill(password);
  await page.locator('#login-form button').click();
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
  let releaseSession;
  const requests = await mock(page, new Promise(resolve => { releaseSession = resolve; }));
  await page.addInitScript(({ KEY, fixture }) => { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(fixture)); }, { KEY, fixture });
  await page.goto(origin, { waitUntil: 'commit' });
  await page.locator('.loading-ledger').waitFor();
  assert.equal(await page.locator('#view').getAttribute('aria-busy'), 'true');
  assert.equal(await page.locator('#login-form, .session-loading').count(), 0);
  assert.equal(await page.locator('tbody[data-month]').count(), 0, 'Session verification shows placeholders without local data');
  releaseSession();
  await page.locator('#login-form').waitFor();
  assert.equal(await page.locator('.debt-sheet').count(), 0, 'Local financial data stays hidden before authentication');
  assert.ok(await page.locator('.settings-trigger').isHidden());
  await login(page, 'wrong'); await page.locator('#login-error:not([hidden])').waitFor();
  assert.equal(await page.locator('#login-form [name=password]').inputValue(), 'wrong');
  if (process.env.PORTFOLIO_SCREENSHOTS === '1') {
    await capture(page, { path: 'debt-login-desktop.png' });
    await page.setViewportSize({ width: 390, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await capture(page, { path: 'debt-login-mobile.png' });
    await page.setViewportSize({ width: 1366, height: 768 });
  }
  await page.evaluate(() => {
    window.loginLoadingStates = [];
    new MutationObserver(() => window.loginLoadingStates.push({
      loginSkeleton: !!document.querySelector('.skeleton-login'),
      sessionSpinner: !!document.querySelector('.session-loading'),
      tableSkeleton: !!document.querySelector('.loading-ledger')
    })).observe(document.getElementById('view'), { childList: true, subtree: true });
  });
  await login(page);
  await page.locator('.loading-ledger').waitFor();
  assert.equal(await page.locator('#view').getAttribute('aria-busy'), 'true');
  assert.equal(await page.locator('#login-form').count(), 0);
  await page.locator('[data-migrate]').waitFor();
  assert.equal(requests.session, 1, 'Successful login reuses its verified session instead of checking again');
  assert.equal(requests.state, 1);
  const loadingStates = await page.evaluate(() => window.loginLoadingStates);
  assert.ok(loadingStates.some(state => state.tableSkeleton));
  assert.ok(loadingStates.every(state => !state.loginSkeleton && !state.sessionSpinner), 'Successful login goes directly to the table skeleton');
  assert.equal(await page.locator('#view').getAttribute('aria-busy'), null);
  assert.equal(remote.data, null, 'Legacy data does not upload automatically');
  await page.locator('[data-migrate]').click(); await page.locator('.debt-sheet').waitFor();
  assert.deepEqual(remote.data, fixture, 'Explicit migration transfers all existing plan/actual records');
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY), fixture, 'Migration preserves the old local copy');
  await page.locator('.settings-trigger').click();
  await page.locator('[name=monthlyBudget]').fill('9000000');
  await page.locator('#settings-form button[type=submit]').click();
  await page.locator('#confirm-yes').click();
  await page.waitForFunction(() => !document.getElementById('settings-dialog').open);
  assert.equal(remote.data.settings.monthlyBudget, 9000000);
  const spendingMonth = page.locator('tbody[data-month="2027-02"]');
  await spendingMonth.locator('[data-expand]').click();
  await spendingMonth.locator('.card-row').first().locator('[data-cell=opening]').click();
  await page.locator('.cell-input').fill('1500000');
  await page.locator('.cell-input').press('Enter');
  await page.waitForFunction(() => !document.querySelector('.cell-input'));
  assert.deepEqual(remote.data.openingAdditions, [{ month: '2027-02', cardId: 'tpbank', amount: 1500000 }]);
  const other = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }); await mock(other);
  await other.goto(origin); await login(other); await other.locator('.debt-sheet:not(.skeleton-table)').waitFor();
  assert.match(await other.locator('.budget').textContent(), /9\.000\.000/);
  await other.locator('button[data-mobile-metric=opening]').click();
  await other.locator('tbody[data-month="2027-02"] [data-expand]').click();
  assert.equal(await other.locator('tbody[data-month="2027-02"] .card-row').first().locator('[data-cell=opening]').textContent(), money(actualSchedule(remote.data).months[1].rows[0].opening), 'Another device loads the added spending');
  await other.locator('button[data-mobile-metric=actual]').click();
  const group = page.locator('tbody[data-month="2027-01"]');
  await group.locator('[data-expand]').click();
  await group.locator('.card-row').nth(3).locator('[data-cell=actual]').click();
  await page.locator('.cell-input').fill('2300000');
  failSave = true;
  await page.locator('h1').click();
  await page.locator('#notice[data-error=true]:not([hidden])').waitFor();
  assert.equal(await page.locator('.cell-input').inputValue(), '2.300.000', 'Remote failure retains the input');
  assert.equal(remote.data.actualOverrides.length, 1);
  failSave = false;
  await page.locator('.cell-input').press('Enter');
  await page.waitForFunction(() => !document.querySelector('.cell-input'));
  assert.equal(remote.data.actualOverrides.find(e => e.cardId === 'msb').amount, 2300000);
  await other.locator('[data-expand="2027-01"]').click();
  await other.locator('tbody[data-month="2027-01"] .card-row').nth(3).locator('[data-cell=actual]').click();
  await other.locator('.cell-input').fill('999');
  await other.locator('.cell-input').press('Enter');
  await other.locator('#notice[data-error=true]:not([hidden])').waitFor();
  assert.match(await other.locator('#notice').textContent(), /thiết bị khác/);
  assert.equal(await other.locator('.cell-input').inputValue(), '999');
  await other.locator('button[data-mobile-metric=interest]').click();
  assert.equal(await other.locator('button[data-mobile-metric=actual]').getAttribute('aria-pressed'), 'true', 'Failed save keeps the current mobile metric active');
  assert.equal(await other.locator('.cell-input').inputValue(), '999', 'Switching metrics cannot discard an unsaved input');
  assert.equal(remote.data.actualOverrides.find(e => e.cardId === 'msb').amount, 2300000);
  await other.reload();
  await other.locator('.debt-sheet:not(.skeleton-table)').waitFor();
  assert.equal(await other.locator('tbody[data-month="2027-01"] .month-row [data-total=actual]').textContent(), '2.800.000', 'New browser loads data saved by the first');
  await other.locator('[data-logout]').click(); await other.locator('#login-form').waitFor();
  assert.equal(await other.locator('.debt-sheet').count(), 0);
  await other.close();
  await page.reload(); await page.locator('.debt-sheet:not(.skeleton-table)').waitFor();
  await page.locator('.settings-trigger').click();
  await page.locator('[data-reset]').click(); await page.locator('#confirm-yes').click();
  await page.locator('[data-import]').waitFor();
  assert.equal(remote.data, null); assert.ok(remote.revision > 1);
  await page.reload();
  await page.locator('[data-import]').waitFor();
  assert.equal(await page.locator('[data-migrate]').count(), 0, 'Reset does not offer the obsolete local copy again');
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY), fixture);
  await page.close();
  const outage = await browser.newPage();
  await outage.addInitScript(({ KEY, fixture }) => localStorage.setItem(KEY, JSON.stringify(fixture)), { KEY, fixture });
  await outage.route('**/api/debt?*', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Chưa cấu hình kết nối Supabase.' }) }));
  await outage.goto(origin); await outage.locator('[data-retry]').waitFor();
  assert.equal(await outage.locator('.debt-sheet').count(), 0, 'Cloud outage cannot expose the local ledger');
  assert.ok(await outage.locator('.settings-trigger').isHidden());
  await outage.close();
  for (const status of [401, 403]) {
    const expired = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await expired.route('**/api/debt?*', route => {
      const action = new URL(route.request().url()).searchParams.get('action');
      return route.fulfill({ status: action === 'session' ? 200 : status, contentType: 'application/json', body: JSON.stringify(action === 'session' ? { mode: 'cloud', user: { email: 'owner@example.test' } } : { message: 'Session rejected' }) });
    });
    await expired.goto(origin); await expired.locator('#login-form').waitFor();
    assert.equal(await expired.locator('.loading-ledger, [data-retry]').count(), 0, 'Rejected authentication returns directly to login');
    assert.equal(await expired.locator('#view').getAttribute('aria-busy'), null);
    await expired.close();
  }
  assert.ok(logs.length >= 4);
  console.log('PASS: login, explicit local migration, remote persistence across devices, failure/retry, stale-save conflict, logout, reset and fail-closed startup.');
} finally { await browser.close(); }
