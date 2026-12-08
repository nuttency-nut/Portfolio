import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
export async function buildDebt(destination = join(root, 'dist')) {
  const output = resolve(destination);
  // These are the only generated folders this builder may replace.
  if (![join(root, 'dist'), resolve(root, '../../dist/_debt')].includes(output)) throw Error('Invalid debt output directory');
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const file of ['index.html', 'style.css', 'app.js', 'cloud.js', 'model.js', 'icon.svg', 'apple-touch-icon.png', 'robots.txt']) await cp(join(root, file), join(output, file));
  await mkdir(join(output, 'assets/banks'), { recursive: true });
  for (const file of ['tpbank.png', 'uob.svg', 'lio.svg', 'msb.svg']) await cp(join(root, 'assets/banks', file), join(output, 'assets/banks', file));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildDebt();
  console.log('Built debt app in apps/debt/dist/ for standalone checks.');
}
