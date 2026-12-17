import { openPdf, sha256Hex } from './pdf.js';
const MAX_INSPECT = 24 * 1024 * 1024, MAX_SUBMIT = 32 * 1024 * 1024, MAX_PAGES = 32, PER_PAGE = 1250;
const MIME = /application\/pdf$/;
async function readBuf(file) {
    return file.arrayBuffer();
}
async function openPdfSafe(buf) {
    try {
        return await openPdf(buf);
    } catch (e) {
        throw new Error('encrypted or unreadable PDF');
    }
}
async function inspectPaper(file) {
    if (file.size > MAX_INSPECT) throw new Error('File exceeds 24 MiB limit');
    if (!MIME.test(file.type) && !/\.pdf$/i.test(file.name)) throw new Error('Unsupported file type');
    const buf = await readBuf(file);
    const doc = await openPdfSafe(buf);
    try {
        const hash = await sha256Hex(buf);
        const pageCount = doc.pages;
        const count = Math.min(MAX_PAGES, pageCount);
        const chosen = Array.from({
            length: count
        }, (_, index)=>count === 1 ? 1 : 1 + Math.round(index * (pageCount - 1) / (count - 1)));
        const pages = [];
        for (const i of chosen){
            let t = '';
            try {
                t = await doc.text(i) || '';
            } catch  {}
            t = t.replace(/\s+/g, ' ').trim().slice(0, PER_PAGE);
            if (t) pages.push({
                page: i,
                text: t
            });
        }
        const omitted = pageCount - chosen.length;
        return {
            id: hash,
            title: file.name.slice(0, 180),
            file,
            pages,
            pageCount,
            mode: 'excerpts',
            omitted
        };
    } finally{
        if (doc.close) try {
            await doc.close();
        } catch  {}
    }
}
function toBase64(buf) {
    const u = new Uint8Array(buf);
    const chunk = 0x8000;
    let s = '';
    for(let i = 0; i < u.length; i += chunk)s += String.fromCharCode(...u.subarray(i, i + chunk));
    return btoa(s);
}
async function submission(papers, question) {
    if (!Array.isArray(papers) || papers.length < 1 || papers.length > 10) throw new Error('Provide 1 to 10 papers');
    const ids = new Set(papers.map((p)=>p.id));
    if (ids.size !== papers.length) throw new Error('Duplicate paper ids');
    let total = 0;
    const out = [];
    for (const p of papers){
        if (![
            'full',
            'excerpts'
        ].includes(p.mode)) throw new Error('Unknown transfer mode');
        if (p.mode === 'full') total += p.file.size;
        if (total > MAX_SUBMIT) throw new Error('Total PDF size exceeds 32 MiB limit');
        if (p.mode === 'full') {
            const buf = await readBuf(p.file);
            out.push({
                id: p.id,
                title: p.title,
                mode: 'full',
                pdfBase64: toBase64(buf)
            });
        } else {
            if (!p.pages || p.pages.length === 0) throw new Error(`"${p.title}" has no extractable text; please switch to full-document mode before submitting.`);
            out.push({
                id: p.id,
                title: p.title,
                mode: 'excerpts',
                pages: p.pages
            });
        }
    }
    return {
        question,
        papers: out
    };
}
function newReceipt() {
    const a = new Uint8Array(32);
    crypto.getRandomValues(a);
    return [
        ...a
    ].map((b)=>b.toString(16).padStart(2, '0')).join('');
}
async function api(path, { method = 'GET', receipt, body, signal } = {}) {
    const url = new URL(path, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) throw new Error('Invalid API path');
    const hdrs = method === 'GET' ? {} : {
        'X-Living-Paper': 'draft'
    };
    if (body !== undefined) hdrs['Content-Type'] = 'application/json';
    if (receipt) hdrs['Authorization'] = 'Bearer ' + receipt;
    const opts = {
        method,
        credentials: 'same-origin',
        redirect: 'error',
        headers: hdrs,
        signal
    };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    if (!res.ok) {
        let msg;
        try {
            const j = await res.json();
            msg = j && j.error ? String(j.error).slice(0, 200) : '';
        } catch  {}
        throw new Error(msg || `HTTP ${res.status}`);
    }
    return res.json();
}
async function checkOriginal(source, file) {
    const buf = await readBuf(file);
    const hash = await sha256Hex(buf);
    if (hash !== source.id) return {
        status: 'unverified',
        reason: 'File fingerprint does not match expected hash'
    };
    const doc = await openPdfSafe(buf);
    try {
        const page = source.observation && source.observation.page;
        const quote = source.observation && source.observation.quote;
        if (source.observation?.method === 'ocr') return {
            status: 'needs-review',
            reason: 'Inspect this scan against its original page.'
        };
        if (!quote) return {
            status: 'needs-review',
            reason: 'No observed quote to verify'
        };
        if (!page) return {
            status: 'needs-review',
            reason: 'No page reference in observation'
        };
        let text = '';
        try {
            text = await doc.text(page) || '';
        } catch  {}
        const norm = (s)=>s.replace(/\s+/g, ' ').trim();
        const t = norm(text), q = norm(quote);
        if (t.includes(q)) return {
            status: 'verified',
            reason: 'Quote found on referenced page'
        };
        return {
            status: 'needs-review',
            reason: 'Quote not found; OCR or formatting may affect matching'
        };
    } finally{
        if (doc.close) try {
            await doc.close();
        } catch  {}
    }
}
export { inspectPaper, submission, newReceipt, api, checkOriginal };
