#!/usr/bin/env node
// Validates backlog.csv. Usage: node scripts/check-backlog.mjs [path/to/backlog.csv]
// No dependencies. Exits 1 and lists every problem if the backlog is invalid.

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const HEADER = [
  'id',
  'title',
  'status',
  'priority',
  'owner',
  'spec',
  'est_tokens',
  'actual_tokens',
  'notes',
];
const TOKENS_PATTERN = /^\d+$/; // whole thousands of tokens, e.g. 120 = ~120k
const STATUSES = ['idea', 'refined', 'ready', 'in-progress', 'review', 'done', 'blocked'];
const NEEDS_SPEC = ['refined', 'ready', 'in-progress', 'review', 'done'];
const PRIORITIES = ['P1', 'P2', 'P3'];
const ID_PATTERN = /^VC-\d{3,}$/;

// Parses one CSV line, supporting "quoted, fields" and "" escapes.
function parseLine(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      cells.push(cell);
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (quoted) return null; // unterminated quote: multi-line cells aren't allowed
  cells.push(cell);
  return cells;
}

const file = resolve(process.argv[2] ?? 'backlog.csv');
if (!existsSync(file)) {
  console.error(`Backlog not found: ${file}`);
  process.exit(1);
}
const root = dirname(file);
// Every done item needs a lessons-learnt entry: a "### VC-008" heading in docs/lessons.md.
const lessonsFile = resolve(root, 'docs/lessons.md');
const lessonIds = new Set(
  existsSync(lessonsFile)
    ? [...readFileSync(lessonsFile, 'utf8').matchAll(/^###\s+(VC-\d{3,})\b/gm)].map((m) => m[1])
    : [],
);
const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
const errors = [];

const header = parseLine(lines[0] ?? '');
if (!header || header.join(',') !== HEADER.join(',')) {
  errors.push(`line 1: header must be "${HEADER.join(',')}"`);
}

const seen = new Map();
let count = 0;
lines.slice(1).forEach((line, i) => {
  const n = i + 2;
  if (line.trim() === '') return;
  const cells = parseLine(line);
  if (!cells) return errors.push(`line ${n}: unterminated quote (keep each item on one line)`);
  if (cells.length !== HEADER.length) {
    return errors.push(`line ${n}: expected ${HEADER.length} columns, found ${cells.length}`);
  }
  count++;
  const row = Object.fromEntries(HEADER.map((h, j) => [h, cells[j].trim()]));

  if (!ID_PATTERN.test(row.id)) errors.push(`line ${n}: id "${row.id}" must look like VC-001`);
  else if (seen.has(row.id))
    errors.push(`line ${n}: duplicate id ${row.id} (first on line ${seen.get(row.id)})`);
  else seen.set(row.id, n);

  if (!row.title) errors.push(`line ${n}: ${row.id} has no title`);
  if (!STATUSES.includes(row.status)) {
    errors.push(
      `line ${n}: ${row.id} status "${row.status}" must be one of ${STATUSES.join(', ')}`,
    );
  }
  if (!PRIORITIES.includes(row.priority)) {
    errors.push(
      `line ${n}: ${row.id} priority "${row.priority}" must be one of ${PRIORITIES.join(', ')}`,
    );
  }
  if (NEEDS_SPEC.includes(row.status)) {
    if (!row.spec) errors.push(`line ${n}: ${row.id} is ${row.status} but has no spec`);
    else if (!existsSync(resolve(root, row.spec))) {
      errors.push(`line ${n}: ${row.id} spec file not found: ${row.spec}`);
    }
  }
  for (const col of ['est_tokens', 'actual_tokens']) {
    const v = row[col];
    if (v && (!TOKENS_PATTERN.test(v) || Number(v) === 0)) {
      errors.push(
        `line ${n}: ${row.id} ${col} "${v}" must be a positive whole number of thousands (e.g. 120)`,
      );
    }
  }
  if (NEEDS_SPEC.includes(row.status) && !row.est_tokens) {
    errors.push(`line ${n}: ${row.id} is ${row.status} but has no est_tokens`);
  }
  if (row.status === 'done' && !row.actual_tokens) {
    errors.push(`line ${n}: ${row.id} is done but has no actual_tokens`);
  }
  if (row.status === 'done' && !lessonIds.has(row.id)) {
    errors.push(
      `line ${n}: ${row.id} is done but docs/lessons.md has no "### ${row.id}" entry (run /backlog retro ${row.id})`,
    );
  }
  if (row.status === 'blocked' && !row.notes) {
    errors.push(`line ${n}: ${row.id} is blocked but notes don't say why`);
  }
});

if (errors.length) {
  console.error(`backlog.csv has ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`backlog.csv OK (${count} items)`);
