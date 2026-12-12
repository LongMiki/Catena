/**
 * Pixel-diffs the iPad (WebKit) and Android (Chromium) publish screenshots.
 *
 *   node scripts/compare-publish-screenshots.mjs
 *
 * Both are captured at 834x900. The engines differ (fonts/antialiasing), so the
 * default budget is 12%; the diff image makes the residual visible.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const leftPath = process.argv[2] ?? 'test-results/publish-ipad.png';
const rightPath = process.argv[3] ?? 'test-results/publish-android.png';
for (const path of [leftPath, rightPath]) {
  if (!existsSync(path)) {
    console.error(`missing ${path}; run the publish device tests first`);
    process.exit(2);
  }
}
const left = PNG.sync.read(readFileSync(leftPath));
const right = PNG.sync.read(readFileSync(rightPath));
if (left.width !== right.width || left.height !== right.height) {
  console.error(`size mismatch: ${left.width}x${left.height} vs ${right.width}x${right.height}`);
  process.exit(2);
}
const diff = new PNG({ width: left.width, height: left.height });
const changed = pixelmatch(left.data, right.data, diff.data, left.width, left.height, { threshold: 0.15, includeAA: false });
const ratio = changed / (left.width * left.height);
writeFileSync('test-results/publish-diff.png', PNG.sync.write(diff));
console.log(`pixels=${left.width * left.height} changed=${changed} ratio=${(ratio * 100).toFixed(2)}%`);
if (ratio > 0.12) {
  console.error('publish screenshots differ beyond the 12% engine budget');
  process.exit(1);
}
