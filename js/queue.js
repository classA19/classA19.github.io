// Print queue and remote (agent) job intake.
//
// Queue items: {id, type, text?, lines?, copies, lengthIn?, status, jobId?}
// Statuses: queued -> printing -> done | failed. A failure stops the run
// with the failed item kept at the head; Resume retries that item first.
// Nothing is ever skipped silently and nothing prints twice: remote jobs
// track finished item ids in a localStorage ledger.

import { expandSequence } from './expand.js';
import { renderLabel, canvasToImage } from './render.js';

const DONE_ITEMS_KEY = 'blp.doneItemIds';
const DONE_JOBS_KEY = 'blp.doneJobIds';

function loadSet(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { return new Set(); }
}
function saveSet(key, set) {
  localStorage.setItem(key, JSON.stringify([...set]));
}

let counter = 0;
function itemId() {
  counter += 1;
  return `q${Date.now().toString(36)}-${counter}`;
}

export class PrintQueue {
  constructor(onChange) {
    this.items = [];
    this.onChange = onChange || (() => {});
    this.running = false;
    this.stopRequested = false;
  }

  add(rawItems, jobId) {
    const doneItems = loadSet(DONE_ITEMS_KEY);
    const inQueue = new Set(this.items.map((i) => i.id));
    const made = [];
    for (const raw of rawItems) {
      // Remote items carry a stable key (jobId:index) so a page reload
      // mid-job never reprints a finished label.
      const id = raw.key || itemId();
      if (doneItems.has(id) || inQueue.has(id)) continue;
      made.push({
        id,
        type: raw.type || 'tag',
        text: raw.text,
        lines: raw.lines,
        copies: Math.max(1, parseInt(raw.copies || 1, 10)),
        lengthIn: raw.lengthIn,
        status: 'queued',
        jobId: jobId || null,
      });
    }
    this.items.push(...made);
    this.onChange(this.items);
    return made;
  }

  clearDone() {
    this.items = this.items.filter((i) => i.status !== 'done');
    this.onChange(this.items);
  }

  clearAll() {
    if (this.running) return;
    this.items = this.items.filter((i) => i.status === 'printing');
    this.onChange(this.items);
  }

  stop() { this.stopRequested = true; }

  async run(printer, renderOpts, cutOption) {
    if (this.running) return;
    if (!printer.connected) throw new Error('Printer is not connected.');
    this.running = true;
    this.stopRequested = false;
    this.onChange(this.items);
    try {
      for (const item of this.items) {
        if (this.stopRequested) break;
        if (item.status === 'done') continue;
        item.status = 'printing';
        this.onChange(this.items);
        try {
          const snap = printer.snapshot();
          const canvas = renderLabel(item, {
            dpi: snap.dpi || renderOpts.dpi,
            widthIn: snap.widthIn || renderOpts.widthIn,
            lengthIn: renderOpts.lengthIn,
          });
          const img = await canvasToImage(canvas);
          await printer.printImage(img, item.copies, cutOption);
          item.status = 'done';
          if (item.jobId) {
            const done = loadSet(DONE_ITEMS_KEY);
            done.add(item.id);
            saveSet(DONE_ITEMS_KEY, done);
          }
        } catch (err) {
          item.status = 'failed';
          item.error = err.message || String(err);
          this.onChange(this.items);
          break; // stop the run; the failed item stays at the head
        }
        this.onChange(this.items);
      }
    } finally {
      this.running = false;
      this.onChange(this.items);
    }
  }
}

// Expand one remote job into concrete queue items, skipping items the
// ledger says already printed. Job schema: see SPEC.md.
export function jobToItems(job) {
  const items = [];
  for (const entry of job.expand || []) {
    const expr = typeof entry === 'string' ? entry : entry.expr;
    const copies = typeof entry === 'string' ? 1 : (entry.copies || 1);
    const type = typeof entry === 'string' ? 'wrap' : (entry.type || 'wrap');
    for (const text of expandSequence(expr)) items.push({ type, text, copies });
  }
  for (const item of job.items || []) items.push(item);
  items.forEach((item, i) => { item.key = `${job.id}:${i}`; });
  return items;
}

export function jobFullyPrinted(job) {
  const doneItems = loadSet(DONE_ITEMS_KEY);
  return jobToItems(job).every((item) => doneItems.has(item.key));
}

// Poll a queue file URL. New jobs (ids not in the done-jobs ledger) are
// handed to onJob. A job is marked done only when the caller confirms all
// of its items printed, via markJobDone.
export class RemoteIntake {
  constructor(url, onJob) {
    this.url = url;
    this.onJob = onJob;
    this.timer = null;
    this.seen = loadSet(DONE_JOBS_KEY);
    this.inflight = new Set();
  }

  setUrl(url) { this.url = url; }

  start(intervalMs = 5000) {
    if (this.timer) return;
    const tick = () => this.poll().catch(() => {});
    tick();
    this.timer = setInterval(tick, intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async poll() {
    const res = await fetch(this.url, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    for (const job of data.jobs || []) {
      if (!job.id || this.seen.has(job.id) || this.inflight.has(job.id)) continue;
      this.inflight.add(job.id);
      this.onJob(job);
    }
  }

  markJobDone(jobId) {
    this.inflight.delete(jobId);
    this.seen.add(jobId);
    saveSet(DONE_JOBS_KEY, this.seen);
  }

  releaseJob(jobId) { this.inflight.delete(jobId); }
}
