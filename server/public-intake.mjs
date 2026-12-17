import { createHash } from 'node:crypto';

export class IntakeError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const MAX_REQUEST_BYTES = 48 * 1024 * 1024;

const HEX64 = /^[0-9a-f]{64}$/;
const ALLOWED_ROOT = new Set(['question', 'papers']);
const ALLOWED_PAPER = new Set(['id', 'title', 'mode', 'pages', 'pdfBase64']);
const ALLOWED_PAGE = new Set(['page', 'text']);
const fail = (s, m) => { throw new IntakeError(s, m); };

export function validateSubmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    fail(400, 'Expected a JSON object.');
  for (const k of Object.keys(input)) if (!ALLOWED_ROOT.has(k)) fail(400, 'Unexpected submission field.');
  let question = '';
  if ('question' in input) {
    if (typeof input.question !== 'string' || input.question.length > 400)
      fail(400, 'Question must be a string up to 400 characters.');
    question = input.question;
  }
  if (!Array.isArray(input.papers) || input.papers.length < 1 || input.papers.length > 10)
    fail(400, 'Provide 1 to 10 papers.');

  const seenIds = new Set(), papers = [];
  let globalChars = 0, totalPdfBytes = 0;

  for (const p of input.papers) {
    if (!p || typeof p !== 'object') fail(400, 'Each paper must be an object.');
    for (const k of Object.keys(p)) if (!ALLOWED_PAPER.has(k)) fail(400, 'Unexpected paper field.');
    const { id, title, mode = 'excerpts', pages, pdfBase64 } = p;
    if (typeof id!=='string' || !HEX64.test(id)) fail(400, 'Paper id must be 64 lowercase hex characters.');
    if (typeof title !== 'string' || title.length < 1 || title.length > 180)
      fail(400, 'Title must be 1 to 180 characters.');
    if (!['excerpts', 'full'].includes(mode)) fail(400, 'Mode must be "excerpts" or "full".');
    if (seenIds.has(id)) fail(400, 'Duplicate paper id.');
    seenIds.add(id);

    if (mode === 'excerpts') {
      if (Object.hasOwn(p,'pdfBase64')) fail(400, 'pdfBase64 not permitted in excerpts mode.');
      if (!Array.isArray(pages) || pages.length < 1 || pages.length > 40)
        fail(400, 'Excerpts require 1 to 40 page entries.');
      const normPages = [], pageSeen = new Set();
      for (const pg of pages) {
        if(!pg || typeof pg!=='object' || Array.isArray(pg)) fail(400,'Invalid page.');
        for (const k of Object.keys(pg)) if (!ALLOWED_PAGE.has(k)) fail(400, 'Unexpected page field.');
        const { page, text } = pg;
        if (!Number.isInteger(page) || page < 1 || page > 10000) fail(400, 'Page must be integer 1-10000.');
        if (pageSeen.has(page)) fail(400, `Repeated page number ${page}.`);
        pageSeen.add(page);
        if (typeof text !== 'string' || text.length > 12000) fail(400, 'Text must be string up to 12000 chars.');
        globalChars += text.length;
        if (globalChars > 500000) fail(413, 'Total excerpt characters exceed limit.');
        normPages.push({ page, text });
      }
      papers.push({ id, title, mode, pages: normPages });
    } else {
      if (typeof pdfBase64 !== 'string' || pdfBase64.length === 0)
        fail(400, 'Full mode requires exactly one pdfBase64 string.');
      if (Object.hasOwn(p,'pages')) fail(400,'Full mode accepts only a PDF.');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(pdfBase64)) fail(400,'Invalid base64 characters.');
      if (pdfBase64.length % 4 !== 0) fail(400, 'Invalid base64 padding.');
      const decoded = Buffer.from(pdfBase64, 'base64');
      if (decoded.toString('base64') !== pdfBase64) fail(400, 'Base64 is not canonical.');
      if (decoded.length > 24 * 1024 * 1024) fail(413, 'Single PDF exceeds 24 MiB.');
      totalPdfBytes += decoded.length;
      if (totalPdfBytes > 32 * 1024 * 1024) fail(413, 'All PDFs combined exceed 32 MiB.');
      if (decoded.subarray(0, 5).toString('latin1') !== '%PDF-')
        fail(400, 'PDF does not start with %PDF- header.');
      const digest = createHash('sha256').update(decoded).digest('hex');
      if (digest !== id) fail(400, 'Paper id does not match SHA-256 of PDF.');
      papers.push({ id, title, mode, pdfBase64 });
    }
  }
  return JSON.parse(JSON.stringify({ question, papers }));
}

export async function readJson(req) {
  const ct = req.headers['content-type'] || '';
  if (!ct.includes('application/json')) fail(415, 'Content-Type must be application/json.');
  const declared = Number(req.headers['content-length']);
  if (declared > MAX_REQUEST_BYTES) fail(413, 'Request body too large.');
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_REQUEST_BYTES) { req.destroy(); fail(413, 'Request body too large.'); }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) fail(400, 'Empty request body.');
  try { return JSON.parse(raw); }
  catch { fail(400, 'Malformed JSON in request body.'); }
}
