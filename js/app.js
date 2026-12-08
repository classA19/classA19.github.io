// Portal wiring: printer panel, composer, queue UI, agent intake.

import { RealPrinter, SimPrinter } from './printer.js?v=3';
import { PrintQueue, RemoteIntake, jobToItems, jobFullyPrinted } from './queue.js';
import { expandSequence } from './expand.js';
import { renderLabel } from './render.js';

const $ = (id) => document.getElementById(id);

let printer = new RealPrinter(onPrinterUpdate, (t) => msg('printerMsg', t));
const queue = new PrintQueue(renderQueue);
let intake = null;

function msg(id, text, isErr) {
  const el = $(id);
  el.textContent = text || '';
  el.className = 'msg' + (isErr ? ' err' : '');
}

function onPrinterUpdate(snap) {
  const s = snap || printer.snapshot();
  $('connDot').className = 'dot' + (s.connected ? ' on' : '');
  $('connText').textContent = s.connected ? (s.name || 'Printer') + ' connected' : 'Not connected';
  $('psModel').textContent = s.model || '—';
  $('psBattery').textContent = s.battery != null ? s.battery + '%' : '—';
  $('psSupply').textContent = s.supplyName || '—';
  $('psRemaining').textContent = s.supplyRemaining != null ? s.supplyRemaining + '%' : '—';
  if (s.widthIn) $('selWidth').value = String(s.widthIn);
}

function renderOpts() {
  return {
    dpi: 203,
    widthIn: parseFloat($('selWidth').value),
    lengthIn: parseFloat($('numLength').value) || 1.5,
  };
}

function itemLabel(item) {
  const body = item.lines ? item.lines.join(' / ') : (item.text || '');
  return `${item.type.toUpperCase()} · ${body}${item.copies > 1 ? ' ×' + item.copies : ''}`;
}

function renderQueue() {
  const ul = $('queueList');
  ul.innerHTML = '';
  for (const item of queue.items) {
    const li = document.createElement('li');
    const left = document.createElement('span');
    left.textContent = itemLabel(item) + (item.error ? ' — ' + item.error : '');
    const right = document.createElement('span');
    right.className = 'st ' + item.status;
    right.textContent = item.status;
    li.append(left, right);
    ul.appendChild(li);
  }
  drawPreview();
  checkAgentJobsDone();
}

function drawPreview() {
  const type = $('selType').value;
  const lines = $('txtLines').value.split('\n').map((s) => s.trim()).filter(Boolean);
  const sample = type === 'panel' || type === 'tag'
    ? { type, lines: lines.length ? lines : ['LABEL'] }
    : { type, text: lines[0] || 'LABEL', lengthIn: renderOpts().lengthIn };
  const src = renderLabel(sample, renderOpts());
  const pv = $('preview');
  pv.width = src.width;
  pv.height = src.height;
  pv.getContext('2d').drawImage(src, 0, 0);
}

async function runQueue() {
  msg('queueMsg', '');
  try {
    await queue.run(printer, renderOpts(), parseInt($('selCut').value, 10));
    const failed = queue.items.find((i) => i.status === 'failed');
    if (failed) msg('queueMsg', 'Stopped: ' + (failed.error || 'a label failed to print.'), true);
  } catch (err) {
    msg('queueMsg', err.message, true);
  }
}

// ---- Agent intake -------------------------------------------------------

function startIntake() {
  if (intake) intake.stop();
  intake = new RemoteIntake($('txtQueueUrl').value.trim() || './queue.json', (job) => {
    const items = jobToItems(job);
    const added = queue.add(items, job.id);
    if (added.length === 0 && jobFullyPrinted(job)) {
      intake.markJobDone(job.id);
      return;
    }
    msg('agentMsg', `Job received: ${job.note || job.id} (${added.length} labels)`);
    if ($('chkAgent').checked && printer.connected && !queue.running) runQueue();
  });
  if ($('chkAgent').checked) intake.start(5000);
}

function checkAgentJobsDone() {
  if (!intake) return;
  const byJob = new Map();
  for (const item of queue.items) {
    if (!item.jobId) continue;
    if (!byJob.has(item.jobId)) byJob.set(item.jobId, []);
    byJob.get(item.jobId).push(item);
  }
  for (const [jobId, items] of byJob) {
    if (items.every((i) => i.status === 'done')) {
      intake.markJobDone(jobId);
      msg('agentMsg', `Job finished: ${jobId}`);
    }
  }
}

// ---- Events -------------------------------------------------------------

$('btnConnect').onclick = async () => {
  msg('printerMsg', 'Connecting…');
  try {
    const ok = await printer.connect();
    if (ok) {
      msg('printerMsg', 'Connected.');
      if ($('chkAgent').checked && queue.items.some((i) => i.status === 'queued')) runQueue();
    } else {
      const s = printer.snapshot();
      msg('printerMsg', 'Not connected. Printer said: ' + (s.status || 'no status') +
        (s.message ? ' — ' + s.message : '') +
        ' Try Reset printer link below, then connect again.', true);
    }
  } catch (err) {
    msg('printerMsg', err.message || 'Connection failed.', true);
  }
};
$('btnResetLink').onclick = async () => {
  await printer.resetLink().catch(() => {});
  msg('printerMsg', 'Printer link reset. Tap Connect printer and pair fresh.');
};
$('btnDisconnect').onclick = () => printer.disconnect();
$('btnFeed').onclick = async () => { if (!await printer.feed()) msg('printerMsg', 'Feed failed.', true); };
$('btnCut').onclick = async () => { if (!await printer.cut()) msg('printerMsg', 'Cut failed.', true); };

$('chkSim').onchange = async () => {
  await printer.disconnect().catch(() => {});
  printer = $('chkSim').checked ? new SimPrinter(onPrinterUpdate) : new RealPrinter(onPrinterUpdate, (t) => msg('printerMsg', t));
  onPrinterUpdate(printer.snapshot());
  msg('printerMsg', $('chkSim').checked ? 'Simulation mode. Connect to use the fake printer.' : 'Simulation off.');
};

$('btnAdd').onclick = () => {
  const type = $('selType').value;
  const lines = $('txtLines').value.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.length) { msg('queueMsg', 'Type at least one line of text.', true); return; }
  const copies = parseInt($('numCopies').value, 10) || 1;
  const lengthIn = renderOpts().lengthIn;
  if (type === 'tag' || type === 'panel') {
    queue.add([{ type, lines, copies, lengthIn }]);
  } else {
    queue.add(lines.map((text) => ({ type, text, copies, lengthIn })));
  }
  msg('queueMsg', '');
};

$('btnExpand').onclick = () => {
  const expr = $('txtSeq').value.trim();
  if (!expr) { msg('queueMsg', 'Type a sequence first.', true); return; }
  try {
    const type = $('selType').value === 'panel' || $('selType').value === 'tag' ? 'wrap' : $('selType').value;
    const copies = parseInt($('numCopies').value, 10) || 1;
    const texts = expandSequence(expr);
    queue.add(texts.map((text) => ({ type, text, copies, lengthIn: renderOpts().lengthIn })));
    msg('queueMsg', `${texts.length} labels added.`);
  } catch (err) {
    msg('queueMsg', err.message, true);
  }
};

$('btnRun').onclick = runQueue;
$('btnStop').onclick = () => queue.stop();
$('btnClearDone').onclick = () => queue.clearDone();
$('btnClearAll').onclick = () => queue.clearAll();
$('selType').onchange = drawPreview;
$('txtLines').oninput = drawPreview;
$('selWidth').onchange = drawPreview;
$('numLength').oninput = drawPreview;
$('chkAgent').onchange = () => { if ($('chkAgent').checked) startIntake(); else if (intake) intake.stop(); };
$('txtQueueUrl').onchange = startIntake;

if (!printer.supported()) {
  msg('printerMsg', 'This browser does not support Web Bluetooth. Use Chrome on Android, or turn on simulation mode.', true);
}
onPrinterUpdate(printer.snapshot());
renderQueue();
startIntake();
