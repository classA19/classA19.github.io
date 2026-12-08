// Sequence expander. Pure module, no DOM. Used by the portal and by
// tools/queue-push.mjs so agents and the UI expand identically.
//
// Grammar (one expression per call):
//   M201-M207   prefix + numeric range (the end may repeat the prefix)
//   M007-M012   zero-padding preserved from the wider written form
//   1-24        plain numeric range
//   A1,A2,B1    comma list, passed through trimmed
//   SINGLE      a lone token returns itself

const RANGE_RE = /^([^\d]*)(\d+)-([^\d]*)(\d+)([^\d]*)$/;
const MAX_ITEMS = 500;

export function expandSequence(expr) {
  if (typeof expr !== 'string') throw new TypeError('expandSequence expects a string');
  const input = expr.trim();
  if (!input) return [];

  if (input.includes(',')) {
    return input.split(',').map((s) => s.trim()).filter(Boolean);
  }

  const m = input.match(RANGE_RE);
  if (!m) return [input];

  const [, preA, startStr, preB, endStr, suffix] = m;
  if (preB && preB !== preA) return [input]; // e.g. "A1-B2" is not a range we expand

  const start = parseInt(startStr, 10);
  const end = parseInt(endStr, 10);
  if (end < start) throw new RangeError(`range end ${end} is before start ${start}`);
  if (end - start + 1 > MAX_ITEMS) throw new RangeError(`range expands past ${MAX_ITEMS} labels`);

  const pad = (startStr.length > 1 && startStr.startsWith('0')) || (endStr.length > 1 && endStr.startsWith('0'))
    ? Math.max(startStr.length, endStr.length)
    : 0;

  const out = [];
  for (let n = start; n <= end; n++) {
    const num = pad ? String(n).padStart(pad, '0') : String(n);
    out.push(`${preA}${num}${suffix}`);
  }
  return out;
}
