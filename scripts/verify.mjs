#!/usr/bin/env node
/**
 * Sanity-check the generated dataset against data/manifest.json.
 */
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');

const manifestPath = join(DATA, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error('data/manifest.json not found. Run `npm run export` first.');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

let failed = false;
const check = (label, actual, expected) => {
  const ok = actual === expected;
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (expected ${expected})`}`);
};

for (const [key, expected] of Object.entries(manifest.files)) {
  const file = key === 'jsonl_gz' ? 'krillion-answers.jsonl.gz' : 'krillion-answers.csv.gz';
  const buffer = readFileSync(join(DATA, file));
  check(`${file} bytes`, buffer.length, expected.bytes);
  check(
    `${file} sha256`,
    createHash('sha256').update(buffer).digest('hex'),
    expected.sha256,
  );
}

// Stream the JSONL so a large export does not need one giant string in memory.
// Count 0x0A bytes rather than readline lines: JSON strings may legally contain
// U+2028/U+2029, which some readers treat as line breaks.
let lineCount = 0;
let firstLine = null;
let head = Buffer.alloc(0);
const stream = createReadStream(join(DATA, 'krillion-answers.jsonl.gz')).pipe(createGunzip());
for await (const chunk of stream) {
  for (let i = 0; i < chunk.length; i += 1) {
    if (chunk[i] === 0x0a) lineCount += 1;
  }
  if (firstLine === null) {
    head = Buffer.concat([head, chunk]);
    const newline = head.indexOf(0x0a);
    if (newline !== -1) {
      firstLine = head.subarray(0, newline).toString('utf8');
      head = Buffer.alloc(0);
    }
  }
}
check('answer rows', lineCount, manifest.totals.answers);

const sample = JSON.parse(firstLine);
check('row has prompt', typeof sample.prompt === 'string' && sample.prompt.length > 0, true);
check('row has answer', typeof sample.answer === 'string' && sample.answer.length > 0, true);
if (!manifest.includes_quips) check('no quip field', 'quip' in sample, false);

const promptsCsv = readFileSync(join(DATA, 'prompts.csv'), 'utf8').trim().split('\n').length - 1;
check('prompt rows', promptsCsv, manifest.totals.prompts);

process.exit(failed ? 1 : 0);
