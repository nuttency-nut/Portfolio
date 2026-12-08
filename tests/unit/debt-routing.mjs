import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import debtEntry from '../../api/debt.js';

const config = JSON.parse(await readFile('vercel.json', 'utf8'));
assert.equal(config.outputDirectory, 'dist');
assert.ok(config.functions['api/contact.js'] && config.functions['api/debt.js']);
// Evaluate the ordered routing contract; HTTP/browser tests cover the generated files.
function route(host, path) {
  for (const rule of config.routes) {
    if (rule.handle) return 'filesystem';
    if (rule.has && !rule.has.every(condition => condition.type === 'host' && condition.value.eq === host)) continue;
    const expression = new RegExp(rule.src);
    if (!expression.test(path)) continue;
    return rule.status || path.replace(expression, rule.dest);
  }
}
for (const host of ['anhduy.info', 'www.anhduy.info', 'portfolio-trananhquoc.vercel.app', 'tdXanhduyXinfo']) {
  for (const path of ['/', '/Project/', '/about/', '/hobby/', '/assets/images/test.jpg', '/api/contact']) assert.equal(route(host, path), 'filesystem');
  for (const path of ['/api/debt', '/api/debt.js', '/_debt', '/_debt/index.html', '/_debt/cloud.js']) assert.equal(route(host, path), 404, `${host}${path} cannot enter debt routes`);
}
assert.equal(route('td.anhduy.info', '/'), '/_debt/index.html');
assert.equal(route('td.anhduy.info', '/api/debt'), '/api/debt');
for (const file of ['app.js', 'cloud.js', 'model.js', 'style.css', 'icon.svg', 'apple-touch-icon.png', 'robots.txt']) assert.equal(route('td.anhduy.info', '/' + file), '/_debt/' + file);
for (const file of ['tpbank.png', 'uob.svg', 'lio.svg', 'msb.svg']) assert.equal(route('td.anhduy.info', '/assets/banks/' + file), '/_debt/assets/banks/' + file);
for (const path of ['/about/', '/Project/', '/api/contact', '/src/scripts/main.js', '/.env.local', '/_debt/index.html', '/assets/banks/missing.svg']) assert.equal(route('td.anhduy.info', path), 404);

const server = createServer(debtEntry);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const host of ['anhduy.info', 'www.anhduy.info', 'portfolio-trananhquoc.vercel.app']) {
    const status = await new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port: server.address().port, path: '/api/debt?action=state', headers: { Host: host } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end();
    });
    assert.equal(status, 404, 'API handler independently rejects the public portfolio host');
  }
} finally { await new Promise(resolve => server.close(resolve)); }
console.log('PASS: one deployment routes domains separately; public portfolio stays public; debt API and internal files are isolated.');
