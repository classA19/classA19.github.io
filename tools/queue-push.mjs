#!/usr/bin/env node
// queue-push.mjs — the agent side of the label portal.
//
// Writes a job into the portal's queue file. Ranges are expanded here, with
// the same expander the portal uses, so the file holds concrete items.
//
// Usage:
//   node tools/queue-push.mjs --out queue.json --note "1013 car wash motors" \
//     "wrap:M201-M207 x2" "tag:WASH PANEL|CKT 12" "flag:FEED PUMP 1" "panel:A1|A2|B1|B2"
//
// Spec grammar:  type:body [xN]
//   wrap / flag : body is a single text, or a range (M201-M207) / list (A1,A2)
//   tag         : body is lines separated by |
//   panel       : body is entries separated by |
//   xN          : copies for every label in that spec (default 1)

import { readFile, writeFile } from 'node:fs/promises';
import { expandSequence } from '../js/expand.js';

function parseArgs(argv) {
  const args = { out: 'queue.json', note: '', source: 'watson', specs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.out = argv[++i];
    else if (a === '--note') args.note = argv[++i];
    else if (a === '--source') args.source = argv[++i];
    else args.specs.push(a);
  }
  return args;
}

function parseSpec(spec) {
  let copies = 1;
  let s = spec.trim();
  const cm = s.match(/\s+x(\d+)$/i);
  if (cm) { copies = parseInt(cm[1], 10); s = s.slice(0, cm.index).trim(); }
  const colon = s.indexOf(':');
  if (colon < 0) throw new Error(`spec "${spec}" has no type prefix (wrap:, tag:, flag:, panel:)`);
  const type = s.slice(0, colon).toLowerCase();
  const body = s.slice(colon + 1);
  if (!['wrap', 'flag', 'tag', 'panel'].includes(type)) throw new Error(`unknown label type "${type}"`);

  if (type === 'tag') return [{ type, lines: body.split('|').map((x) => x.trim()).filter(Boolean), copies }];
  if (type === 'panel') return [{ type, lines: body.split('|').map((x) => x.trim()).filter(Boolean), copies }];
  // wrap / flag: a body with a range or comma list expands to many labels.
  const texts = expandSequence(body);
  return texts.map((text) => ({ type, text, copies }));
}

function slug(text) {
  return (text || 'job').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'job';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.specs.length) {
    console.error('No label specs given. See the header of this file for usage.');
    process.exit(2);
  }
  const items = args.specs.flatMap(parseSpec);

  let data = { jobs: [] };
  try {
    data = JSON.parse(await readFile(args.out, 'utf8'));
    if (!Array.isArray(data.jobs)) data = { jobs: [] };
  } catch { /* first write: start fresh */ }

  const date = new Date().toISOString().slice(0, 10);
  const base = `${date}-${slug(args.note)}`;
  let id = base;
  let n = 1;
  const existing = new Set(data.jobs.map((j) => j.id));
  while (existing.has(id)) { n += 1; id = `${base}-${n}`; }

  const job = { id, source: args.source, note: args.note, items };
  data.jobs.push(job);
  await writeFile(args.out, JSON.stringify(data, null, 2) + '\n');
  console.log(JSON.stringify({ jobId: id, labels: items.reduce((a, i) => a + (i.copies || 1), 0), items: items.length, out: args.out }));
}

main().catch((err) => { console.error(err.message); process.exit(1); });
