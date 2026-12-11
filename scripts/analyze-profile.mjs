/**
 * Summarise a V8 .cpuprofile by self time, so a drag profile answers
 * "which function is eating the frame" instead of guessing.
 *
 * Usage: node scripts/analyze-profile.mjs test-results/profile-drag.cpuprofile
 */
import { readFile } from 'node:fs/promises';

const file = process.argv[2] ?? 'test-results/profile-drag.cpuprofile';
const profile = JSON.parse(await readFile(file, 'utf8'));
const byId = new Map(profile.nodes.map((node) => [node.id, node]));

const self = new Map();
let total = 0;
for (let index = 0; index < profile.samples.length; index += 1) {
  const delta = profile.timeDeltas[index] ?? 0;
  const node = byId.get(profile.samples[index]);
  if (!node) continue;
  total += delta;
  self.set(node.id, (self.get(node.id) ?? 0) + delta);
}

const byFunction = new Map();
const byFile = new Map();
for (const [id, micros] of self) {
  const frame = byId.get(id).callFrame;
  const url = frame.url.replace(/\?.*$/, '').replace(/^https?:\/\/[^/]+\//, '');
  const name = frame.functionName || '(anonymous)';
  const key = `${name} @ ${url}:${frame.lineNumber + 1}`;
  byFunction.set(key, (byFunction.get(key) ?? 0) + micros);
  byFile.set(url || '(native)', (byFile.get(url || '(native)') ?? 0) + micros);
}

const ms = (micros) => (micros / 1000).toFixed(1);
const pct = (micros) => `${((micros / total) * 100).toFixed(1)}%`;

console.log(`profile: ${file}`);
console.log(`sampled: ${ms(total)}ms across ${profile.samples.length} samples\n`);

console.log('top functions by self time');
for (const [key, micros] of [...byFunction].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
  console.log(`  ${ms(micros).padStart(8)}ms ${pct(micros).padStart(6)}  ${key}`);
}

console.log('\ntop files by self time');
for (const [key, micros] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
  console.log(`  ${ms(micros).padStart(8)}ms ${pct(micros).padStart(6)}  ${key}`);
}
