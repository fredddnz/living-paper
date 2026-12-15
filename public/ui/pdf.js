// PDF access in the browser, through the pdf.js copy in /vendor/pdfjs (no network).
// A PDF is only ever read: its pages are drawn to a canvas and its text layer is searched.
// Scripts inside a PDF are not run.
import { normalizeForMatch, quoteMatchIndex } from '../core/draft.js';

let libPromise = null;
const vendor = file => new URL('../vendor/pdfjs/' + file, import.meta.url).href;
function lib() {
  libPromise ??= import(vendor('pdf.min.mjs')).then((m) => {
    m.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.mjs');
    return m;
  });
  return libPromise;
}

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function pageText(items, starts) {
  let text = '';
  for (const item of items) {
    if (starts) starts.push(text.length);
    text += item.str + (item.eol ? '\n' : ' ');
  }
  return text;
}

// Opens a PDF held in memory. Returns a small handle; pages are numbered from 1.
export async function openPdf(buffer) {
  const pdfjs = await lib();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer.slice(0)), // pdf.js takes ownership of the bytes it is given
    cMapUrl: vendor('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: vendor('standard_fonts/'),
    wasmUrl: vendor('wasm/'),
    iccUrl: vendor('iccs/'),
    enableXfa: false,
  });
  const doc = await task.promise;
  const language = await doc.getMetadata().then(({info})=>info?.Language||'').catch(()=>'');
  const layouts = new Map();
  const widthsByPage = new Map();

  // The display list carries the advance of each glyph in the embedded font. Use it to place
  // a partial-line highlight in proportion to the printed letters, even without that font installed.
  async function glyphWidths(n) {
    if (widthsByPage.has(n)) return widthsByPage.get(n);
    const page = await doc.getPage(n);
    const ops = await page.getOperatorList();
    const widths = new Map();
    const saved = [];
    let font;
    for (const [i, op] of ops.fnArray.entries()) {
      if (op === pdfjs.OPS.save) saved.push(font);
      else if (op === pdfjs.OPS.restore) font = saved.pop();
      else if (op === pdfjs.OPS.setFont) {
        font = ops.argsArray[i][0];
        if (!widths.has(font)) widths.set(font, new Map());
      } else if (op === pdfjs.OPS.showText && widths.has(font)) {
        for (const glyph of ops.argsArray[i][0]) {
          if (typeof glyph?.unicode === 'string' && glyph.width > 0) widths.get(font).set(glyph.unicode, glyph.width);
        }
      }
    }
    widthsByPage.set(n, widths);
    return widths;
  }

  // The text items of a page with their boxes, in page units (scale 1, origin at the top left).
  async function layout(n) {
    if (!layouts.has(n)) {
      layouts.set(n, (async () => {
        const page = await doc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items = [];
        for (const it of content.items) {
          if (typeof it.str !== 'string') continue;
          if (!it.str) {
            if (it.hasEOL && items.length) items.at(-1).eol = true;
            continue;
          }
          const tx = pdfjs.Util.transform(vp.transform, it.transform);
          const size = Math.hypot(tx[2], tx[3]) || it.height || 10;
          items.push({ str: it.str, font: it.fontName, x: tx[4], y: tx[5] - size * 0.82, w: it.width, h: size * 1.12, eol: !!it.hasEOL });
        }
        return { width: vp.width, height: vp.height, items };
      })());
    }
    return layouts.get(n);
  }

  return {
    pages: doc.numPages, language,
    async metadata() {
      const { info } = await doc.getMetadata();
      return { title: info?.Title || '', author: info?.Author || '' };
    },
    layout,
    async text(n) {
      return pageText((await layout(n)).items);
    },
    async quoteBoxes(n, quote, minLength) {
      return locateQuote(await layout(n), quote, await glyphWidths(n), minLength);
    },
    // Draws page n so that it is cssWidth CSS pixels wide. Returns a handle that can cancel the drawing.
    async render(n, canvas, cssWidth) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = cssWidth / base.width;
      const vp = page.getViewport({ scale });
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(vp.width * ratio);
      canvas.height = Math.floor(vp.height * ratio);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      const renderTask = page.render({
        canvas, canvasContext: canvas.getContext('2d'), viewport: vp,
        transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
      });
      return {
        done: renderTask.promise.catch((e) => { if (e?.name !== 'RenderingCancelledException') throw e; }),
        cancel: () => renderTask.cancel(),
        scale, width: vp.width, height: vp.height,
      };
    },
    close: () => task.destroy(),
  };
}

// Finds a quoted excerpt in the text layer of a page. Returns one box per line it covers, in page
// units, or null when the words are not on the page. Matching ignores spacing, case, hyphenation
// and ligatures, exactly like the quote check.
export function locateQuote(pageLayout, quote, widths = new Map(), minLength = 12) {
  const target = normalizeForMatch(quote);
  if (target.length < minLength) return null;
  const starts = [];
  const offsets = [];
  const text = pageText(pageLayout.items, starts);
  const start = quoteMatchIndex(normalizeForMatch(text, offsets), target);
  if (start < 0) return null;
  const left = offsets[start];
  const last = offsets[start + target.length - 1];
  let right = last + (text.codePointAt(last) > 0xffff ? 2 : 1);
  const punctuation = quote.trimEnd().at(-1);
  if (/[.!?]/.test(punctuation) && text[right] === punctuation) right++;
  const boxes = [];
  for (const [idx, it] of pageLayout.items.entries()) {
    if (starts[idx] >= right) break;
    if (starts[idx] + it.str.length <= left || !it.str.trim()) continue;
    const startInItem = Math.max(0, left - starts[idx]);
    const endInItem = Math.min(it.str.length, right - starts[idx]);
    const advances = widths.get(it.font);
    const measure = (str) => [...str].reduce((sum, ch) => sum + (advances?.get(ch) ?? (advances ? 500 : 1)), 0);
    const total = measure(it.str);
    const from = startInItem ? measure(it.str.slice(0, startInItem)) / total : 0;
    const to = endInItem < it.str.length ? measure(it.str.slice(0, endInItem)) / total : 1;
    const box = { x: it.x + it.w * from, y: it.y, w: it.w * (to - from), h: it.h };
    const prev = boxes[boxes.length - 1];
    if (prev && Math.abs(prev.y - box.y) < prev.h * 0.6) {
      const right = Math.max(prev.x + prev.w, box.x + box.w);
      prev.x = Math.min(prev.x, box.x);
      prev.w = right - prev.x;
      prev.h = Math.max(prev.h, box.h);
    } else boxes.push(box);
  }
  return boxes.length ? boxes : null;
}
