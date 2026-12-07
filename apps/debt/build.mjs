import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
// Only this app's generated output is replaced; private seed data is never copied.
const output = join(root, 'dist');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'style.css', 'app.js', 'cloud.js', 'model.js', 'icon.svg', 'robots.txt']) await cp(join(root, file), join(output, file));
await mkdir(join(output, 'assets/banks'), { recursive: true });
for (const file of ['tpbank.png', 'uob.svg', 'lio.svg', 'msb.svg']) await cp(join(root, 'assets/banks', file), join(output, 'assets/banks', file));
console.log('Built standalone debt app in apps/debt/dist/. No personal balances included.');
