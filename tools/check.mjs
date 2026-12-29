import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MAX_SOURCE_LINES = 500;
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RATCHET_PATH = path.join(ROOT_DIR, 'tools', 'line-count-ratchet.json');

function collectFiles(dir, { exts, includeTests = false }) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      out.push(...collectFiles(full, { exts, includeTests }));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      if (!includeTests && entry.name.endsWith('.test.mjs')) continue;
      out.push(full);
    }
  }
  return out.sort();
}

export function checkLineRatchet(counts, baseline, maxLines = MAX_SOURCE_LINES) {
  const errors = [];
  for (const [rel, lines] of Object.entries(counts)) {
    if (lines > maxLines) {
      errors.push(`${rel}: ${lines} lines exceeds ${maxLines}-line ceiling`);
    }
    const limit = baseline?.[rel];
    if (typeof limit === 'number' && lines > limit) {
      errors.push(`${rel}: grew from ${limit} to ${lines} lines (one-way ratchet)`);
    }
  }
  return errors;
}

export function checkLocalAssetLinks(rootDir) {
  const errors = [];
  const htmlFiles = ['index.html', 'privacy.html', 'terms.html', 'bingo-caller/index.html'];
  for (const relHtml of htmlFiles) {
    const fullHtml = path.join(rootDir, relHtml);
    if (!fs.existsSync(fullHtml)) {
      errors.push(`Missing HTML file: ${relHtml}`);
      continue;
    }
    const html = fs.readFileSync(fullHtml, 'utf8');
    const htmlDir = path.dirname(fullHtml);
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const raw = match[1];
      if (!raw || raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('mailto:') || raw.startsWith('#')) {
        continue;
      }
      const clean = raw.split('?')[0].split('#')[0];
      if (!clean) continue;
      const target = path.resolve(htmlDir, clean);
      if (!fs.existsSync(target)) {
        errors.push(`${relHtml}: broken local reference "${raw}"`);
      }
    }
  }
  return errors;
}

function gatherSourceCounts(rootDir) {
  const files = [
    ...collectFiles(path.join(rootDir, 'bingo-caller'), { exts: ['.js', '.mjs', '.html', '.css'], includeTests: false }),
    ...collectFiles(path.join(rootDir, 'tools'), { exts: ['.js', '.mjs'], includeTests: false }),
    path.join(rootDir, 'index.html'),
    path.join(rootDir, 'styles.css'),
  ].filter((f) => fs.existsSync(f));

  const counts = {};
  for (const file of files) {
    const rel = path.relative(rootDir, file).replaceAll('\\', '/');
    const lines = fs.readFileSync(file, 'utf8').split('\n').length - 1;
    counts[rel] = lines;
  }
  return counts;
}

function main() {
  const updateRatchet = process.argv.includes('--update-ratchet');
  const jsFiles = [
    ...collectFiles(path.join(ROOT_DIR, 'bingo-caller'), { exts: ['.js', '.mjs'], includeTests: true }),
    ...collectFiles(path.join(ROOT_DIR, 'tools'), { exts: ['.js', '.mjs'], includeTests: true }),
  ];

  for (const file of jsFiles) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }

  const counts = gatherSourceCounts(ROOT_DIR);
  if (updateRatchet) {
    fs.writeFileSync(RATCHET_PATH, `${JSON.stringify(counts, null, 2)}\n`, 'utf8');
    console.log(`Updated ${path.relative(ROOT_DIR, RATCHET_PATH)} (${Object.keys(counts).length} files).`);
    return;
  }

  const baseline = fs.existsSync(RATCHET_PATH) ? JSON.parse(fs.readFileSync(RATCHET_PATH, 'utf8')) : {};
  const errors = [
    ...checkLineRatchet(counts, baseline),
    ...checkLocalAssetLinks(ROOT_DIR),
  ];

  if (errors.length > 0) {
    console.error('Check failed:\n' + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log(`OK: syntax (${jsFiles.length} JS/MJS files), line ratchet (${Object.keys(counts).length} files <= ${MAX_SOURCE_LINES}), and local asset links passed.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
