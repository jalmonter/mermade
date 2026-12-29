/**
 * Keeps the version the same everywhere it is written.
 *   node scripts/version.mjs 0.2.0           sets it
 *   node scripts/version.mjs --check v0.2.0  fails unless a tag matches it
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const FIELD = /^( {2}"version": ")([^"]*)(")/gm;
const FILES = {
  'package.json': FIELD,
  'src/vscode/static/package.json': FIELD,
  'src/extension/static/manifest.json': FIELD,
  // The badge's label and its image.
  'README.md': /(\[Version |badge\/version-)(\d+\.\d+\.\d+)(\]|-)/g,
};

const args = process.argv.slice(2);
const isCheck = args[0] === '--check';
const version = isCheck ? args[1]?.replace(/^v/, '') : args[0];
// Chrome only accepts plain numbers.
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail(`"${version ?? ''}" isn't a version such as 0.2.0.`);

for (const [file, pattern] of Object.entries(FILES)) {
  const path = join(ROOT, file);
  const text = readFileSync(path, 'utf8');
  const found = [...text.matchAll(pattern)].map((match) => match[2]);
  if (!found.length) fail(`${file} has no version.`);
  const wrong = found.find((other) => other !== version);
  if (isCheck && wrong) fail(`${file} has version ${wrong}, not ${version}. Run \`pnpm set-version ${version}\`.`);
  if (!isCheck) writeFileSync(path, text.replace(pattern, `$1${version}$3`));
}
console.log(isCheck ? `Every file has version ${version}.` : `Set version ${version} in ${Object.keys(FILES).join(', ')}.`);

function fail(message) {
  console.error(message);
  process.exit(1);
}
