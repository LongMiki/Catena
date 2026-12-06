import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const expected = new Set(['index.html', 'sw.js', 'manifest.webmanifest',
  'icons/catena-192.png', 'icons/catena-512.png', '.nojekyll']);
const files = new Set();

async function scan(relative = '') {
  for (const entry of await readdir(resolve(root, relative), { withFileTypes: true })) {
    const path = relative + entry.name;
    if (entry.isDirectory() && ['assets', 'icons'].includes(path)) {
      await scan(path + '/');
    } else {
      assert(entry.isFile() && (expected.has(path) || /^assets\/[a-zA-Z0-9_-]+\.(?:js|css)$/.test(path)),
        `Unexpected file in Pages artifact: ${path}`);
      files.add(path);
    }
  }
}

await scan();
for (const item of expected) {
  if (item !== '.nojekyll') assert(files.has(item), `Missing Pages file: ${item}`);
}
assert([...files].some((path) => path.startsWith('assets/') && path.endsWith('.js')), 'Missing application JS');
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons) assert(files.has(icon.src), `Missing artifact icon: ${icon.src}`);
console.log(`Verified Pages allowlist: ${files.size} static files.`);
