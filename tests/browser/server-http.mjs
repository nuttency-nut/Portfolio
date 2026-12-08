import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';

const origin = new URL(process.env.PORTFOLIO_URL || 'http://127.0.0.1:4173/').origin;
const routes = JSON.parse(await readFile('tools/routes.json', 'utf8'));
for (const route of routes) {
  const response = await fetch(origin + route.url);
  assert.equal(response.status, 200, route.url);
  assert.ok(response.headers.get('content-type').startsWith('text/html'));
  const html = await response.text();
  assert.ok(!html.includes('id="login-form"') && !html.includes('/api/debt') && !html.includes('./cloud.js'), `Portfolio route ${route.url} stays public and independent of debt authentication`);
}
const redirect = await fetch(origin + '/hobby', { redirect: 'manual' });
assert.equal(redirect.status, 302);
assert.equal(redirect.headers.get('location'), '/hobby/');
await redirect.arrayBuffer();
for (const path of ['/about/hobby/', '/.git/config', '/tools/routes.json', '/design-sources/background-icons/facebook-clean.png']) {
  const response = await fetch(origin + path);
  assert.equal(response.status, 404, path);
  await response.arrayBuffer();
}
const song = origin + '/assets/audio/background/cho-anh-chut-thoi-khong-loi.mp3';
const part = await fetch(song, { headers: { Range: 'bytes=0-99' } });
assert.equal(part.status, 206);
assert.match(part.headers.get('content-range'), /^bytes 0-99\/\d+$/);
assert.equal((await part.arrayBuffer()).byteLength, 100);
const head = await fetch(song, { method: 'HEAD', headers: { Range: 'bytes=0-99' } });
assert.equal(head.status, 206);
assert.equal(head.headers.get('content-length'), '100');
assert.equal((await head.arrayBuffer()).byteLength, 0);
assert.equal((await fetch(song, { headers: { Range: 'bytes=999999999-' } })).status, 416);
console.log('PASS: eight routes, /hobby canonical URL, old route absent, source tools private, MP3 byte ranges and HEAD requests.');

const debtHost = `td.localhost:${new URL(origin).port || '80'}`;
// Node fetch can ignore a custom Host header; use HTTP directly to test virtual hosts.
const hostFetch = (host, path) => new Promise((resolve, reject) => {
  const request = httpRequest(origin + path, { headers: { Host: host } }, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers })));
    response.on('error', reject);
  });
  request.on('error', reject);
  request.end();
});
const debtFetch = path => hostFetch(debtHost, path);
const debt = await debtFetch('/');
assert.equal(debt.status, 200);
assert.ok((await debt.text()).includes('id="settings-dialog"'), 'Debt host must return the debt app document');
assert.equal(debt.headers.get('x-robots-tag'), 'noindex, nofollow');
for (const path of ['/app.js?v=1', '/cloud.js', '/model.js', '/style.css', '/icon.svg', '/apple-touch-icon.png?v=1']) {
  const response = await debtFetch(path);
  assert.equal(response.status, 200, path);
  await response.arrayBuffer();
}
for (const path of ['/.env.local', '/.env.example', '/api/debt.js', '/supabase/migrations/001_debt_plans.sql', '/SUPABASE_SETUP.md', '/private/debt-initial.json', '/debt-food-app-spec-2027.md', '/src/scripts/shared/contact.js', '/api/contact', '/Project/']) {
  const response = await debtFetch(path);
  assert.equal(response.status, 404, `Debt subdomain blocks ${path}`);
  await response.arrayBuffer();
}
assert.equal((await fetch(origin + '/app.js')).status, 404, 'Debt app assets do not override portfolio routes');
assert.equal((await fetch(origin + '/api/debt?action=session')).status, 404, 'Debt authentication is not mounted on the portfolio host');
console.log('PASS: td.localhost routes only the debt app on the shared port, with a private-file allowlist and independent portfolio paths.');
for (const host of ['anhduy.info', 'www.anhduy.info']) {
  const response = await hostFetch(host, '/');
  assert.equal(response.status, 200);
  assert.ok(!(await response.text()).includes('id="settings-dialog"'), 'Primary domain stays public portfolio');
  for (const path of ['/api/debt?action=state', '/_debt/index.html', '/_debt/cloud.js']) assert.equal((await hostFetch(host, path)).status, 404);
}
const productionDebt = await hostFetch('td.anhduy.info', '/');
assert.equal(productionDebt.status, 200);
assert.ok((await productionDebt.text()).includes('id="settings-dialog"'));
assert.equal((await hostFetch('td.anhduy.info', '/assets/banks/uob.svg')).status, 200);
assert.equal((await hostFetch('td.anhduy.info', '/Project/')).status, 404);
assert.equal((await hostFetch('td.anhduy.info', '/api/contact')).status, 404);
console.log('PASS: one server/build handles production Host names separately without exposing debt API or internal paths on the public portfolio.');
