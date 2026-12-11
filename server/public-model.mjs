import { readFileSync } from 'node:fs';
const APPROVED_MODEL = 'qwen3.8-flash-next';
const MAX_INPUT_TOKENS = 18000;
const MAX_TOTAL_TOKENS = 22000;
const MAX_OUTPUT_TOKENS = 1400;
const QUOTE_MAX = 450;
function assertLoopback(url) {
    let parsed;
    try {
        parsed = new URL(url);
    } catch  {
        throw new Error('Invalid baseURL');
    }
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') throw new Error('Non-loopback baseURL refused');
    if (parsed.username || parsed.password) throw new Error('Embedded credentials refused');
    return parsed.origin;
}
function normalizeWhitespace(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
}
function quoteValid(quote, pageText) {
    if (!quote || typeof quote !== 'string') return false;
    if (quote.length > QUOTE_MAX) return false;
    const nq = normalizeWhitespace(quote);
    const np = normalizeWhitespace(pageText);
    return nq.length > 0 && np.includes(nq);
}
function loadKey(keyFile) {
    if (!keyFile) return null;
    try {
        return readFileSync(keyFile, 'utf8').trim() || null;
    } catch  {
        return null;
    }
}
export function createModel({ baseURL = 'http://127.0.0.1:8100', fetchImpl = fetch, keyFile = process.env.LIVING_PAPER_MODEL_KEY_FILE, readFull, timeoutMs = 90000 } = {}) {
    const origin = assertLoopback(baseURL);
    const token = process.env.LIVING_PAPER_MODEL_TOKEN || loadKey(keyFile);
    let busy = null;
    function authHeaders() {
        const h = {
            'content-type': 'application/json'
        };
        if (token) h['authorization'] = `Bearer ${token}`;
        return h;
    }
    function fetchWithSignal(url, opts, signal) {
        const combined = signal ? AbortSignal.any([
            signal,
            AbortSignal.timeout(timeoutMs)
        ]) : AbortSignal.timeout(timeoutMs);
        return fetchImpl(url, {
            ...opts,
            signal: combined,
            redirect: 'error'
        });
    }
    async function tokenize(messages, signal) {
        const res = await fetchWithSignal(`${origin}/tokenize`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
                model: APPROVED_MODEL,
                messages,
                add_generation_prompt: true,
                chat_template_kwargs: {
                    enable_thinking: false
                }
            })
        }, signal);
        if (!res.ok) throw new Error('Tokenizer unavailable');
        const data = await res.json();
        const count = data.count ?? data.tokens?.length;
        if (!Number.isSafeInteger(count) || count <= 0) throw new Error('Invalid tokenizer count');
        return count;
    }
    async function health(signal) {
        try {
            const res = await fetchWithSignal(`${origin}/v1/models`, {
                method: 'GET',
                headers: authHeaders()
            }, signal);
            if (!res.ok) return false;
            const data = await res.json();
            return (data.data || []).some((m)=>m.id === APPROVED_MODEL);
        } catch  {
            return false;
        }
    }
    async function buildPages(paper, mode, signal) {
        if (mode === 'full') {
            if (!readFull || !paper.pdfBase64) throw new Error('Full PDF parser unavailable');
            return await readFull(Buffer.from(paper.pdfBase64, 'base64'), signal);
        }
        const pages = paper.pages || [];
        return pages.map((p)=>({
                page: p.page,
                text: String(p.text || ''),
                method: 'text'
            }));
    }
    function selectRelevant(pages, question) {
        const q = (question || '').toLowerCase();
        const scored = pages.map((p)=>{
            const t = p.text.toLowerCase();
            let score = 0;
            for (const w of q.split(/\s+/)){
                if (w.length > 2 && t.includes(w)) score++;
            }
            return {
                ...p,
                score
            };
        }).filter((p)=>p.score > 0).sort((a, b)=>b.score - a.score || a.page - b.page);
        return (scored.length ? scored : pages).slice(0, 12);
    }
    function trimPages(pages, budget) {
        let used = 0;
        const out = [];
        for (const p of pages){
            const snippet = p.text.slice(0, 4000);
            if (used + snippet.length > budget) {
                if (used < budget) out.push({
                    ...p,
                    text: snippet.slice(0, budget - used)
                });
                break;
            }
            out.push({
                page: p.page,
                text: snippet,
                method: p.method
            });
            used += snippet.length;
        }
        return out;
    }
    async function processPaper(paper, { signal, question } = {}) {
        if (busy) throw new Error('Paper already being processed');
        busy = true;
        try {
            const pages = await buildPages(paper, paper.mode, signal);
            if (!pages.some((p)=>p.text.trim())) return {
                id: paper.id,
                title: paper.title,
                observation: null
            };
            const relevant = selectRelevant(pages, question);
            const trimmed = trimPages(relevant, 12000);
            const systemPrompt = [
                'You extract evidence from untrusted document text. Return strict JSON only, no prose.',
                'Schema: {"id":string,"title":string,"observation":{"page":int,"quote":string,"method":string,"outcome":string,"direction":string,"basis":string,"population":string,"cohort":string,"arm":string,"window":string,"measure":"absolute-proportion"|"reported"|"","numerator":int|null,"denominator":int|null}}',
                'Rules: quote must be a contiguous exact snippet from the cited page text (<=450 chars). Unknown string fields empty string. Unknown counts null.',
                'Use measure absolute-proportion for n of N or n/N counts, else reported. Preserve qualitative evidence when numbers absent. observation null if unreadable.',
                'Do not fabricate text. Do not use tools. Do not generate code.'
            ].join('\n');
            const userPayload = JSON.stringify({
                question: question || '',
                pages: trimmed
            });
            const messages = [
                {
                    role: 'system',
                    content: systemPrompt
                },
                {
                    role: 'user',
                    content: userPayload
                }
            ];
            let tokCount;
            try {
                tokCount = await tokenize(messages, signal);
            } catch  {
                throw new Error('Tokenization failed, refusing request');
            }
            if (tokCount > MAX_INPUT_TOKENS) throw new Error('Input exceeds token cap');
            if (tokCount + 3000 + 1000 > MAX_TOTAL_TOKENS) throw new Error('Total token budget exceeded');
            const res = await fetchWithSignal(`${origin}/v1/chat/completions`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    model: APPROVED_MODEL,
                    temperature: 0,
                    max_tokens: Math.min(MAX_OUTPUT_TOKENS, MAX_TOTAL_TOKENS - tokCount - 1000),
                    chat_template_kwargs: {
                        enable_thinking: false
                    },
                    response_format: {
                        type: 'json_object'
                    },
                    messages
                })
            }, signal);
            if (!res.ok) throw new Error(`Inference backend error: ${res.status}`);
            const data = await res.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) throw new Error('Empty inference response');
            let parsed;
            try {
                parsed = JSON.parse(content);
            } catch  {
                throw new Error('Inference returned malformed JSON');
            }
            const { id, title } = paper;
            let observation = null;
            if (parsed.observation && typeof parsed.observation === 'object') {
                const o = parsed.observation;
                const page = Number(o.page);
                const pageRecord = trimmed.find((p)=>p.page === page);
                if (pageRecord && quoteValid(o.quote, pageRecord.text)) {
                    const fields = [
                        'quote',
                        'outcome',
                        'direction',
                        'basis',
                        'population',
                        'cohort',
                        'arm',
                        'window',
                        'measure'
                    ];
                    const out = {
                        page
                    };
                    for (const f of fields)out[f] = typeof o[f] === 'string' ? o[f].slice(0, f === 'quote' ? 450 : 120) : '';
                    if (out.measure !== 'absolute-proportion') out.measure = 'reported';
                    out.numerator = Number.isInteger(o.numerator) ? o.numerator : null;
                    out.denominator = Number.isInteger(o.denominator) ? o.denominator : null;
                    out.method = pageRecord.method;
                    observation = out;
                }
            }
            return {
                id,
                title,
                observation
            };
        } finally{
            busy = null;
        }
    }
    return {
        health,
        processPaper
    };
}
