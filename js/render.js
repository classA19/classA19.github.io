// Label rendering. Draws a queue item to a canvas at printer resolution.
// The Brady Web SDK prints bitmaps, so what is drawn here is exactly what
// comes out of the printer: black on white, nothing else.
//
// Canvas convention: canvas width = across the tape (the loaded supply
// width), canvas height = along the tape (the label length, feed direction).
// The first physical test label confirms orientation on real hardware; if a
// model feeds the other way, flip in one place here.
//
// Item shapes:
//   {type:'tag',   lines:[...]}            plain label, 1-3 lines
//   {type:'wrap',  text:'M201', lengthIn}   text repeated along the length
//   {type:'flag',  text:'...' , lengthIn}   text block at both ends, blank fold
//   {type:'panel', lines:[...]}            two-column directory entries

const FONT = (px) => `bold ${px}px Arial, Helvetica, sans-serif`;

function fitFont(ctx, text, maxWidth, startPx, minPx = 10) {
  let px = startPx;
  while (px > minPx) {
    ctx.font = FONT(px);
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  }
  ctx.font = FONT(px);
  return px;
}

function makeCanvas(widthPx, heightPx) {
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(widthPx));
  c.height = Math.max(8, Math.round(heightPx));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  return [c, ctx];
}

// opts: {dpi, widthIn, lengthIn} — widthIn is the loaded supply width.
export function renderLabel(item, opts) {
  const dpi = opts.dpi || 203;
  const widthPx = (opts.widthIn || 0.75) * dpi;
  const pad = Math.round(0.04 * dpi);
  // Lead-in: the M211 loses the first sliver of the bitmap at the leading
  // edge (first physical test, 2026-12-10: top of the first line clipped).
  // Every label starts with this much blank so content clears the edge.
  const lead = Math.round(0.14 * dpi);
  const usable = widthPx - pad * 2;
  const type = item.type || 'tag';

  if (type === 'wrap') {
    // Text reads along the cable: each repeat is rotated 90 degrees and the
    // repeats march down the label length.
    const lengthPx = (item.lengthIn || opts.lengthIn || 1.5) * dpi + lead;
    const [c, ctx] = makeCanvas(widthPx, lengthPx);
    const text = (item.text || '').toString();
    const px = fitFont(ctx, text, lengthPx * 0.3, widthPx * 0.6);
    ctx.font = FONT(px);
    ctx.textAlign = 'center';
    const step = px * 1.6;
    const rows = Math.max(1, Math.floor((lengthPx - lead) / step));
    for (let i = 0; i < rows; i++) {
      ctx.save();
      ctx.translate(widthPx / 2, lead + (i + 0.5) * ((lengthPx - lead) / rows));
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    return c;
  }

  if (type === 'flag') {
    const lengthPx = (item.lengthIn || opts.lengthIn || 2.0) * dpi + lead;
    const [c, ctx] = makeCanvas(widthPx, lengthPx);
    const text = (item.text || '').toString();
    const px = fitFont(ctx, text, usable, widthPx * 0.44);
    ctx.font = FONT(px);
    ctx.textAlign = 'center';
    const blockH = lengthPx * 0.3;
    ctx.fillText(text, widthPx / 2, lead + blockH / 2, usable);
    ctx.fillText(text, widthPx / 2, lengthPx - blockH / 2, usable);
    return c;
  }

  if (type === 'panel') {
    const lines = (item.lines || []).map(String);
    const rows = Math.max(1, Math.ceil(lines.length / 2));
    const linePx = Math.round(widthPx * 0.3);
    const lengthPx = rows * linePx + pad * 2 + lead;
    const [c, ctx] = makeCanvas(widthPx, lengthPx);
    const colW = widthPx / 2;
    lines.forEach((line, i) => {
      const col = Math.floor(i / rows);
      const row = i % rows;
      const px = fitFont(ctx, line, colW - pad * 1.5, linePx * 0.66);
      ctx.font = FONT(px);
      ctx.textAlign = 'left';
      ctx.fillText(line, pad + col * colW, lead + pad + row * linePx + linePx / 2, colW - pad * 1.5);
    });
    return c;
  }

  // tag (default): lines stacked along the length.
  const lines = (item.lines && item.lines.length ? item.lines : [item.text || '']).map(String);
  const linePx = Math.round(widthPx * 0.36);
  const lengthPx = Math.max(Math.round(0.6 * dpi), lines.length * linePx + pad * 2) + lead;
  const [c, ctx] = makeCanvas(widthPx, lengthPx);
  ctx.textAlign = 'center';
  lines.forEach((line, i) => {
    const px = fitFont(ctx, line, usable, linePx * 0.8);
    ctx.font = FONT(px);
    ctx.fillText(line, widthPx / 2, lead + pad + i * linePx + linePx / 2, usable);
  });
  return c;
}

export function canvasToImage(canvas) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = canvas.toDataURL('image/png');
  });
}
