/**
 * Design gate: the anti-"AI look" rules from docs/11, enforced in CI.
 * Each rule names what it bans and which files may keep an exception (with a
 * reason in docs/11). Comments are skipped; this is deliberately blunt.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = 'src';
const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (entry.endsWith('.css')) files.push(full);
  }
})(ROOT);

const RULES = [
  { id: 'gradient', pattern: /(linear|radial|conic)-gradient\(/i, allow: ['components/canvas/canvas.css'], why: 'decorative gradients read as generated UI' },
  { id: 'glass', pattern: /backdrop-filter/i, allow: [], why: 'glassmorphism reads as generated UI (and resamples per frame)' },
  { id: 'pill', pattern: /border-radius:\s*999px/i, allow: [], why: 'pill-shaped controls everywhere is a generated-UI tell' },
  { id: 'font-inter', pattern: /\bInter\b/, allow: [], why: 'default AI font stack' },
  { id: 'uppercase', pattern: /text-transform:\s*uppercase/i, allow: [], why: 'uppercase eyebrow labels are a generated-UI tell' },
  { id: 'hero-shadow', pattern: /box-shadow:[^;]*\b(1[6-9]|[2-9]\d)px\b/i, allow: [], why: 'dramatic shadows; use the elevation tokens' }
];

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));

const violations = [];
for (const file of files) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  const raw = readFileSync(file, 'utf8').split(/\r?\n/);
  const lines = stripComments(raw.join('\n')).split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.allow.includes(rel)) continue;
      // A line may opt out explicitly, e.g. a Claude-style pill chip:
      //   border-radius: 999px; /* gate-allow: pill */
      if (new RegExp(`gate-allow:\\s*${rule.id}\\b`).test(raw[index] ?? '')) continue;
      if (rule.pattern.test(line)) violations.push({ file: rel, line: index + 1, rule, text: line.trim() });
    }
  });
}

if (violations.length) {
  console.error(`Design gate failed: ${violations.length} banned pattern(s).`);
  for (const v of violations) console.error(`  ${v.file}:${v.line} [${v.rule.id}] ${v.text}\n    ${v.rule.why}`);
  process.exit(1);
}
console.log(`Design gate passed: ${files.length} stylesheets, ${RULES.length} rules.`);
